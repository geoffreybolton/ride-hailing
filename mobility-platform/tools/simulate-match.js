#!/usr/bin/env node
/* eslint-disable no-console */
import { program } from 'yargs';
import { latLng as LL, getDistance } from 'geolib';
import * as h3 from 'h3-js';
import Redis from 'ioredis';

/**
 * CLI tool that simulates the matching algorithm.
 *
 * Seeds a population of drivers, either in memory or in Redis, sends synthetic ride requests, and
 * reports match and no driver rates along with ETA stats.
 */
const argv = (program(process.argv.slice(2))
    .option('drivers', { type: 'number', default: 5000 })
    .option('requests', { type: 'number', default: 200 })
    .option('centerLat', { type: 'number', default: 37.7749 })
    .option('centerLng', { type: 'number', default: -122.4194 })
    .option('res', { type: 'number', default: 9 })
    .option('maxRing', { type: 'number', default: 4 })
    .option('acceptProb', { type: 'number', default: 0.6 })
    .option('waves', { type: 'number', default: 3 })
    .option('waveSize', { type: 'number', default: 5 })
    .option('redis', { type: 'string', default: '' })
    .help().argv);

const RES = argv.res;
const SPEED_MPS = 10;
const DRIVER_RADIUS_M = 12000;

// Uses Redis when configured. Otherwise, everything stays in local memory
let redis = null;
if (argv.redis) redis = new Redis(argv.redis, { enableAutoPipelining: true });

/**
 * Returns a random point within a circle of the given radius in meters around a center point.
 */
function randInCircle(lat, lng, radiusMeters) {
    const r = radiusMeters * Math.sqrt(Math.random());
    const theta = Math.random() * 2 * Math.PI;
    const dx = r * Math.cos(theta), dy = r * Math.sin(theta);
    const dLat = dy / 111320;
    const dLng = dx / (111320 * Math.cos(lat * Math.PI / 180));
    return { lat: lat + dLat, lng: lng + dLng };
}

// Maps cells to sets of driver ids when not using Redis
const mem = new Map();

// Maps driver ids to objects with { lat, lng, cell }
const driverLoc = new Map();

/**
 * Seeds a synthetic driver population around the configured center.
 */
async function seedDrivers(n) {
    for (let i = 0; i < n; i++) {
        const p = randInCircle(argv.centerLat, argv.centerLng, DRIVER_RADIUS_M);
        const cell = h3.latLngToCell(p.lat, p.lng, RES);
        const id = `d${i}`;
        driverLoc.set(id, { ...p, cell });
        if (argv.redis) {
            await redis.hset(`driver:${id}:state`, {
                state: 'online',
                ver: 1,
                updatedAt: Date.now()
            });
            await redis.hset(`driver:${id}:loc`, {
                lat: p.lat,
                lng: p.lng,
                h3: cell,
                ts: Date.now()
            });
            await redis.zadd(`h3:${RES}:${cell}:available`, Date.now(), id);
        } else {
            if (!mem.has(cell)) mem.set(cell, new Set());
            mem.get(cell).add(id);
        }
    }
}

/**
 * Estimates ETA from straight line distance using a fixed speed.
 *
 * Uses SPEED_MPS in meters per second plus a 60-second buffer to approximate driver arrival time to
 * the pickup.
 *
 * @param {{lat:number, lng:number}} a Driver location in degrees.
 * @param {{lat:number, lng:number}} b Pickup location in degrees.
 * @returns {number} ETA in **seconds**.
 */
function etaSeconds(a, b) {
    const d = getDistance(LL(a), LL(b));
    return Math.round(d / SPEED_MPS) + 60;
}

/**
 * Yields cells up to k rings around a center cell, ordered by distance.
 */
function* kRing(cell, maxK) {
    yield cell;
    for (let k = 1; k <= maxK; k++) {
        const cells = h3.gridDisk(cell, k).filter(c => h3.gridDistance(cell, c) === k);
        for (const c of cells) yield c;
    }
}

/**
 * Finds candidate drivers near a pickup point.
 *
 * Scans H3 rings around the pickup up to argv.maxRing and returns at most `limit` unique drivers
 * with their last known locations.
 *
 * @param {{lat:number, lng:number}} pickup Pickup location in degrees.
 * @param {number} limit Maximum number of drivers to return (not a distance).
 * @returns {Promise<Array<{id:string, loc:{lat:number, lng:number, cell:string}}>>}
 *     List of candidates with driver id and location plus cell.
 */
async function candidatesForPickup(pickup, limit) {
    const start = h3.latLngToCell(pickup.lat, pickup.lng, RES);
    let candidates = [];
    for (const cell of kRing(start, argv.maxRing)) {
        if (argv.redis) {
            const ids = await redis.zrevrange(`h3:${RES}:${cell}:available`, 0, limit - 1);
            candidates.push(...ids);
        } else {
            const s = mem.get(cell);
            if (s) candidates.push(...[...s].slice(0, limit));
        }
        if (candidates.length >= limit) break;
    }
    candidates = [...new Set(candidates)].slice(0, limit);
    return candidates.map(id => ({ id, loc: driverLoc.get(id) }));
}

async function run() {
    console.log('Seeding drivers ...');
    await seedDrivers(argv.drivers);
    console.log(`Seeded ${argv.drivers} drivers at res ${RES}`);
    let matched = 0, noDriver = 0;
    let p50eta = [], offerWaves = [];
    for (let r = 0; r < argv.requests; r++) {
        const pickup = randInCircle(argv.centerLat, argv.centerLng, 4000);

        // Reserved for future use
        const dropoff = randInCircle(argv.centerLat, argv.centerLng, 8000);

        const candidateList = await candidatesForPickup(pickup, argv.waves * argv.waveSize * 2);
        if (!candidateList.length) {
            noDriver++;
            continue;
        }
        const ranked = candidateList.map(c => ({
            ...c,
            eta: etaSeconds(c.loc, pickup)
        })).sort((a, b) => a.eta - b.eta);
        let assigned = null, waveCount = 0;
        for (let w = 0; w < argv.waves && !assigned; w++) {
            waveCount++;
            const wave = ranked.slice(w * argv.waveSize, (w + 1) * argv.waveSize);
            for (const d of wave) {
                if (Math.random() <= argv.acceptProb) {
                    assigned = d;
                    break;
                }
            }
        }
        if (!assigned) {
            noDriver++;
            continue;
        }
        matched++;
        p50eta.push(assigned.eta);
        offerWaves.push(waveCount);
        if (argv.redis) {
            await redis.hset(`driver:${assigned.id}:state`, {
                state: 'busy',
                updatedAt: Date.now()
            });
            await redis.zrem(`h3:${RES}:${assigned.loc.cell}:available`, assigned.id);
        } else {
            mem.get(assigned.loc.cell)?.delete(assigned.id);
        }
    }

    function percentile(arr, p) {
        if (!arr.length) return 0;
        const copy = [...arr].sort((a, b) => a - b);
        const idx = Math.floor((p / 100) * (copy.length - 1));
        return copy[idx];
    }

    console.log('\n--- Results ---');
    console.log(`Requests: ${argv.requests}`);
    console.log(`Matched: ${matched} (${(100 * matched / argv.requests).toFixed(1)}%)`);
    console.log(`No driver: ${noDriver} (${(100 * noDriver / argv.requests).toFixed(1)}%)`);
    console.log(
        `ETA to pickup (sec) p50=${percentile(p50eta, 50)}, p90=${percentile(p50eta, 90)}, ` +
        `p99=${percentile(p50eta, 99)}`
    );
    console.log(
        `Offer waves used: p50=${percentile(offerWaves, 50)}, p90=${percentile(offerWaves, 90)}`
    );
    if (redis) await redis.quit();
}

run().catch(e => {
    console.error(e);
    process.exit(1);
});
