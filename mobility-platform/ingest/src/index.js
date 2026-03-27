import 'dotenv/config';
import express from 'express';
import Redis from 'ioredis';
import * as h3 from 'h3-js';
import { loadRedisLua } from '../../shared/redis-lua/index.js';
import {
    clusterUpdateLocation,
    mirrorDriverToClusterKeys
} from '../../shared/cluster-keys/index.js';
import { cfg } from '../../shared/config/env.js';

/**
 * Tiny HTTP ingest service for driver location updates.
 *
 * Mobile clients POST GPS samples to this service. We forward them to Redis via Lua scripts for
 * matching and, when clusterMode is enabled, we also mirror them into cluster-level keys.
 */
const app = express();
app.use(express.json());
const redis = new Redis(
    process.env.REDIS_URL || 'redis://localhost:6379', { enableAutoPipelining: true }
);
const lua = await loadRedisLua(redis, { h3Res: cfg.H3_RES, locTtlMs: cfg.LOC_TTL_MS });

// Dev-only auth helper: derive a driver ID from headers
function getDriverId(req) {
    const dev = req.header('X-Driver-Id');
    if (dev) return dev;
    const auth = req.header('Authorization') || '';
    if (auth.startsWith('Bearer dev-'))
      return auth.replace('Bearer dev-', '').trim();
    return null;
}

app.post('/ingest/location', async (req, res) => {
    const driverId = getDriverId(req);
    if (!driverId) return res.status(401).send('missing driver id');
    const {lat, lng, speed, heading} = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number')
        return res.status(400).send('lat/lng required');

    const cell = h3.latLngToCell(lat, lng, cfg.H3_RES);
    await lua.updateLocation(driverId, lat, lng, cell, Date.now());

    // In cluster mode, mirror driver state into cluster keys for sharded matchers
    if (cfg.clusterMode) {
        await mirrorDriverToClusterKeys(redis, driverId, lat, lng, cell, cfg.H3_RES, Date.now());
        await clusterUpdateLocation(
            redis,
            driverId,
            true,
            lat,
            lng,
            cell,
            cfg.H3_RES,
            Date.now(),
            cfg.LOC_TTL_MS
        );
    }
    res.sendStatus(204);
});

app.get('/healthz', (_req, res) => res.send('ok'));
const PORT = process.env.PORT || 8081;
app.listen(PORT, () => console.log(`[ingest] ready on :${PORT}`));
