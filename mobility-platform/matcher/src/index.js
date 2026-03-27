import http from 'http';
import { connect as connectNats, StringCodec } from 'nats';
import Redis from 'ioredis';
import pgPromise from 'pg-promise';
import * as h3 from 'h3-js';
import { getDistance } from 'geolib';
import dayjs from 'dayjs';
import { v4 as uuidv4 } from 'uuid';
import * as prom from 'prom-client';
import { cfg } from '../../shared/config/env.js';
import { affTagFromCell, makeClusterKeys } from '../../shared/cluster-keys/index.js';
import { ValhallaClient } from '../../shared/valhalla-client/index.js';

/**
 * Matching and dispatch worker.
 *
 * Listens for `match.request` events, finds candidate drivers from Redis and H3, computes ETAs
 * using Valhalla when that service is available and a haversine heuristic when it is not, and sends
 * offers in waves while tracking match metrics in Prometheus.
 */
const {
    NATS_URL = 'nats://localhost:4222',
    REDIS_URL = 'redis://localhost:6379',
    PG_URL = 'postgres://postgres:postgres@localhost:5432/mobility',
    VALHALLA_URL = '',
    H3_RES = '9',
    OFFER_TTL_MS = '10000',
    WAVE_SIZE = '5',
    MAX_WAVES = '4',
    MAX_RING = '4',
    MAX_CANDIDATES = '60',
    MAX_DRIVER_ETA_SEC = '900',
    METRICS_PORT = '9095'
} = process.env;

const RES = parseInt(H3_RES, 10);
const OFFER_TTL = parseInt(OFFER_TTL_MS, 10);
const WSIZE = parseInt(WAVE_SIZE, 10);
const WAVES = parseInt(MAX_WAVES, 10);
const RING = parseInt(MAX_RING, 10);
const CAND_LIMIT = parseInt(MAX_CANDIDATES, 10);
const ETA_GATE = parseInt(MAX_DRIVER_ETA_SEC, 10);

const nats = await connectNats({ servers: NATS_URL });
const sc = StringCodec();
const redis = new Redis(REDIS_URL, { enableAutoPipelining: true });
const pgp = pgPromise();
const db = pgp(PG_URL);
const valhalla = VALHALLA_URL ? new ValhallaClient(VALHALLA_URL) : null;

// Prometheus metrics
const register = new prom.Registry();
prom.collectDefaultMetrics({ register });
const matchLatency = new prom.Histogram({
    name: 'match_latency_ms',
    help: 'match latency',
    labelNames: ['result'],
    buckets: [50, 100, 200, 400, 800, 1600, 3200, 6400, 10000]
});
const etaCalc = new prom.Histogram({
    name: 'eta_calc_ms',
    help: 'eta calc',
    labelNames: ['method'],
    buckets: [1, 5, 10, 20, 50, 100, 200, 400, 800]
});
const offersTotal = new prom.Counter({
    name: 'offers_total',
    help: 'offers sent',
    labelNames: ['wave']
});
const offerAcceptsTotal = new prom.Counter({
    name: 'offer_accepts_total',
    help: 'offers accepted'
});
const rideAssignmentsTotal = new prom.Counter({
    name: 'ride_assignments_total',
    help: 'assignment outcomes',
    labelNames: ['status']
});
const clusterModeGauge = new prom.Gauge({ name: 'cluster_mode', help: '1 if cluster mode' });
register.registerMetric(matchLatency);
register.registerMetric(etaCalc);
register.registerMetric(offersTotal);
register.registerMetric(offerAcceptsTotal);
register.registerMetric(rideAssignmentsTotal);
register.registerMetric(clusterModeGauge);
clusterModeGauge.set(cfg.clusterMode ? 1 : 0);

// HTTP endpoint exposing Prometheus metrics and a health check
http.createServer(async (req, res) => {
    if (req.url === '/metrics') {
        res.writeHead(200, { 'Content-Type': register.contentType });
        res.end(await register.metrics());
    } else {
        res.writeHead(200);
        res.end('ok');
    }
}).listen(Number(METRICS_PORT), () => console.log(`[matcher] metrics on :${METRICS_PORT}`));

function toPoint(row) {
    return {
        pickup: { lat: row.pickup_lat, lng: row.pickup_lng },
        dropoff: { lat: row.dropoff_lat, lng: row.dropoff_lng }
    };
}

/**
 * Fallback ETA heuristic based on straight line distance between two points.
 *
 * Uses geodesic distance and a rule of thumb: distanceMeters / 10 plus a 60-second buffer.
 *
 * @param {{lat:number, lng:number}} a Origin point in degrees.
 * @param {{lat:number, lng:number}} b Destination point in degrees.
 * @returns {number} ETA in **seconds**.
 */
function etaSecondsFallback(a, b) {
    const d = getDistance(a, b);
    return Math.round(d / 10) + 60;
}

async function getRide(rideId) {
    const sql = `select id, rider_id, driver_id, status, price_quote, surge_multiplier,
    ST_Y(pickup) as pickup_lat, ST_X(pickup) as pickup_lng,
    ST_Y(dropoff) as dropoff_lat, ST_X(dropoff) as dropoff_lng from rides where id=$1`;
    return db.oneOrNone(sql, [rideId]);
}

/**
 * Collects a flat list of cells up to k rings around a starting H3 cell
 */
async function kRingCells(cell, maxK) {
    const list = [cell];
    for (let k = 1; k <= maxK; k++) {
        const ring = h3.gridDisk(cell, k).filter(c => h3.gridDistance(cell, c) === k);
        list.push(...ring);
    }
    return list;
}

/**
 * Fetch candidate drivers near a pickup point by scanning H3 bucket keys in Redis.
 */
async function fetchCandidatesFromRedis(pickup, limit) {
    const start = h3.latLngToCell(pickup.lat, pickup.lng, RES);
    const cells = await kRingCells(start, RING);
    const ids = new Set();
    for (const cell of cells) {
        let zkey;
        if (cfg.clusterMode) {
            const aff = affTagFromCell(cell, cfg.AFF_RES);
            zkey = makeClusterKeys(aff, '0', RES, cell).zsetKey;
        } else {
            zkey = `h3:${RES}:${cell}:available`;
        }
        const arr = await redis.zrevrange(zkey, 0, Math.min(limit - ids.size - 1, 50));
        for (const id of arr) {
            ids.add(id);
            if (ids.size >= limit) break;
        }
        if (ids.size >= limit) break;
    }
    if (ids.size === 0) return [];
    const pipeline = redis.pipeline();
    for (const id of ids) pipeline.hgetall(`driver:${id}:loc`);
    const locs = await pipeline.exec();
    const drivers = [];
    let i = 0;
    for (const id of ids) {
        const kv = locs[i++][1];
        if (!kv || !kv.lat || !kv.lng) continue;
        drivers.push({ id, lat: parseFloat(kv.lat), lng: parseFloat(kv.lng), cell: kv.h3 });
    }
    return drivers;
}

async function publishOffer(driverId, payload) {
    await nats.publish(
        `dispatch.offer.${driverId}`,
        sc.encode(JSON.stringify({ dispatchOffers: payload }))
    );
}

async function publishRideUpdate(rideId) {
    await nats.publish(`ride.updates.${rideId}`, sc.encode(JSON.stringify({})));
}

/**
 * Redis lock for each ride to prevent concurrent matchers from racing.
 */
async function withRideLock(rideId, ms, fn) {
    const lockKey = `ride:${rideId}:lock`;
    const ok = await redis.set(lockKey, '1', 'PX', ms, 'NX');
    if (!ok) return false;
    try {
        await fn();
    } finally {
        await redis.del(lockKey);
    }
    return true;
}

async function getStatus(rideId) {
    return db.oneOrNone('select status, driver_id from rides where id=$1', [rideId]);
}

/**
 * Handles a single match request for the given ride.
 *
 * The matcher acquires a per-ride lock, loads the ride and candidate drivers, computes ETAs using
 * Valhalla when available or a haversine fallback otherwise, and sends offers in waves. The loop
 * waits for drivers to accept or decline or for the matching window to expire, then updates
 * Prometheus metrics and the ride status accordingly.
 */
async function handleMatchRequest(rideId) {
    const tStart = Date.now();
    await withRideLock(rideId, 30000, async () => {
        const ride = await getRide(rideId);
        if (!ride || ride.status !== 'DISPATCHING') return;
        const { pickup, dropoff } = toPoint(ride);

        const tEtaStart = Date.now();
        const candidates = await fetchCandidatesFromRedis(pickup, CAND_LIMIT);
        let ranked;

        if (valhalla && candidates.length) {
            try {
                const etas = await valhalla.matrixEtas(candidates.map(c => ({
                    lat: c.lat,
                    lng: c.lng
                })), pickup);
                const elapsed = etas.__elapsedMs || (Date.now() - tEtaStart);
                etaCalc.observe({ method: 'valhalla' }, elapsed);
                ranked = candidates.map((c, i) => ({
                    ...c,
                    eta: etas[i] > 0 ? etas[i] : Number.MAX_SAFE_INTEGER
                }))
                    .filter(d => d.eta <= ETA_GATE).sort((a, b) => a.eta - b.eta);
            } catch {
                ranked = candidates.map(c => ({
                    ...c,
                    eta: etaSecondsFallback({ lat: c.lat, lng: c.lng }, pickup)
                }))
                    .filter(d => d.eta <= ETA_GATE).sort((a, b) => a.eta - b.eta);
                etaCalc.observe({ method: 'haversine' }, Date.now() - tEtaStart);
            }
        } else {
            ranked = candidates.map(c => ({
                ...c,
                eta: etaSecondsFallback({ lat: c.lat, lng: c.lng }, pickup)
            }))
                .filter(d => d.eta <= ETA_GATE).sort((a, b) => a.eta - b.eta);
            etaCalc.observe({ method: 'haversine' }, Date.now() - tEtaStart);
        }

        if (!ranked.length) {
            rideAssignmentsTotal.inc({ status: 'no_driver' });
            matchLatency.observe({ result: 'no_driver' }, Date.now() - tStart);
            return;
        }

        // Track drivers that decline offers during this match attempt
        const declineSub = await nats.subscribe(`dispatch.decline.${rideId}`);
        const declined = new Set();
        (async () => {
            for await (const m of declineSub) {
                const msg = JSON.parse(sc.decode(m.data));
                if (msg?.driverId) declined.add(msg.driverId);
            }
        })();

        let assigned = false;
        let wave = 0;
        while (!assigned && wave < WAVES) {
            const start = wave * WSIZE;
            const curr = ranked.slice(start, start + WSIZE);
            if (!curr.length) break;
            wave++;
            const expiresAt = dayjs().add(OFFER_TTL, 'ms').toISOString();
            offersTotal.inc({ wave: String(wave) }, curr.length);

            const pipe = redis.pipeline();
            for (const c of curr) {
                const offerId = uuidv4();
                pipe.hset(`dispatch:offer:${rideId}`, c.id, offerId);
                pipe.setex(`driver:${c.id}:offer:${rideId}`, Math.ceil(OFFER_TTL / 1000), offerId);

                const payload = {
                    offerId,
                    ride: {
                        id: ride.id,
                        riderId: ride.rider_id,
                        pickup,
                        dropoff,
                        status: ride.status,
                        surgeMultiplier: Number(ride.surge_multiplier ?? 1),
                        priceQuote: (ride.price_quote != null)
                            ? { amount: Number(ride.price_quote), currency: 'USD' }
                            : null
                    },
                    driverEtaSec: c.eta,
                    expiresAt
                };

                publishOffer(c.id, payload);
            }
            pipe.expire(`dispatch:offer:${rideId}`, 60);
            await pipe.exec();

            const started = Date.now();
            while (Date.now() - started < OFFER_TTL) {
                const allDeclined = curr.every(c => declined.has(c.id));
                if (allDeclined) break;
                const s = await getStatus(rideId);
                if (s?.status === 'DRIVER_ACCEPTED' && s.driver_id) {
                    offerAcceptsTotal.inc();
                    assigned = true;
                    break;
                }
                await new Promise(r => setTimeout(r, 300));
            }
        }

        await declineSub.drain();
        await publishRideUpdate(rideId);

        if (assigned) {
            rideAssignmentsTotal.inc({ status: 'success' });
            matchLatency.observe({ result: 'assigned' }, Date.now() - tStart);
        } else {
            rideAssignmentsTotal.inc({ status: 'no_driver' });
            matchLatency.observe({ result: 'no_driver' }, Date.now() - tStart);

            // Reset the ride to REQUESTED when no driver is assigned
            await db.none(
                'update rides set status=$1, updated_at=now() where id=$2 and status=$3',
                ['REQUESTED', rideId, 'DISPATCHING']
            );
            await publishRideUpdate(rideId);
        }
    });
}

// NATS subscriptions and shutdown
console.log('[matcher] listening for match.request');
const sub = await nats.subscribe('match.request');

// Consume match requests and trigger the matcher
(async () => {
    for await (const m of sub) {
        const { rideId } = JSON.parse(sc.decode(m.data));
        handleMatchRequest(rideId).catch(console.error);
    }
})();

// Subscribe to cancel events so NATS does not buffer them. The matcher checks ride status
const cancelSub = await nats.subscribe('ride.canceled.*');
(async () => {
    for await (const _ of cancelSub) {
        // No-op: ride status is checked from DB in handleMatchRequest
    }
})();

process.on('SIGINT', async () => {
    await nats.drain();
    await redis.quit();
    process.exit(0);
});
