#!/usr/bin/env node
/* eslint-disable no-console */
import { argv } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import Redis from 'ioredis';
import * as h3 from 'h3-js';

/**
 * Parses CLI flags into a configuration object.
 *
 * Supports flags such as:
 *   --drivers 2000 --durationSec 120 --rateHz 1
 *   --centerLat 37.77 --centerLng -122.41
 */
function parseArgs() {
    const args = new Map();
    for (let i = 2; i < argv.length; i += 2) {
        const k = argv[i].replace(/^--/, '');
        const v = argv[i + 1];
        args.set(k, v ?? '1');
        if (!argv[i + 1] || argv[i + 1].startsWith('--')) i--;
    }
    return {
        drivers: parseInt(args.get('drivers') || '2000', 10),
        durationSec: parseInt(args.get('durationSec') || '120', 10),
        rateHz: parseFloat(args.get('rateHz') || '1'),
        centerLat: parseFloat(args.get('centerLat') || '37.7749'),
        centerLng: parseFloat(args.get('centerLng') || '-122.4194'),
        radiusM: parseInt(args.get('radiusM') || '8000', 10),
        ingestUrl: args.get('ingestUrl') || 'http://localhost:8081',
        redisUrl: args.get('redis') || 'redis://localhost:6379',
        res: parseInt(args.get('res') || '9', 10),
        auth: args.get('auth') || 'header',
        headerName: args.get('headerName') || 'X-Driver-Id',
        tokenTemplate: args.get('tokenTemplate') || 'dev-{id}',
        online: (args.get('online') || 'true') === 'true'
    };
}

/**
 * Returns a random point within a circle of the given radius in meters around a center point.
 *
 * @param {number} lat Center latitude in degrees.
 * @param {number} lng Center longitude in degrees.
 * @param {number} radiusM Radius in meters.
 * @returns {{lat: number, lng: number}} Random point in degrees.
 */
function randInCircle(lat, lng, radiusM) {
    const r = radiusM * Math.sqrt(Math.random());
    const theta = Math.random() * 2 * Math.PI;
    const dx = r * Math.cos(theta), dy = r * Math.sin(theta);
    const dLat = dy / 111320;
    const dLng = dx / (111320 * Math.cos(lat * Math.PI / 180));
    return { lat: lat + dLat, lng: lng + dLng };
}

/**
 * Yields an infinite path for a driver along random legs within the radius.
 *
 * @param {{lat: number, lng: number}} start Starting point in degrees.
 * @param {{lat: number, lng: number}} center Center point for new legs in degrees.
 * @param {number} radiusM Radius in meters used to pick next destinations.
 * @returns {Generator<{lat: number, lng: number}, void, unknown>}
 */
function* pathGenerator(start, center, radiusM) {
    let a = start;
    while (true) {
        const b = randInCircle(center.lat, center.lng, radiusM);
        const steps = 50 + Math.floor(Math.random() * 100);
        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            yield { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
        }
        a = b;
    }
}

/**
 * Marks a driver as online in Redis so the matcher can see them.
 *
 * @param {Redis} redis Connected Redis client.
 * @param {string} id Driver identifier used for Redis keys.
 * @returns {Promise<void>}
 */
async function setOnline(redis, id) {
    await redis.hset(`driver:${id}:state`, { state: 'online', ver: 1, updatedAt: Date.now() });
}

/**
 * Sends a single location update to the ingest service.
 *
 * @param {string} ingestUrl Base URL of the ingest service (no trailing slash).
 * @param {'header'|'bearer'} auth How to encode the driver id (header or bearer token).
 * @param {string} headerName Name of the header when auth is 'header'.
 * @param {string} tokenTemplate Template for bearer tokens with '{id}' replaced by the driver id.
 * @param {string} id Logical driver id.
 * @param {{lat: number, lng: number}} p Position in degrees.
 * @returns {Promise<void>}
 */
async function sendUpdate(ingestUrl, auth, headerName, tokenTemplate, id, p) {
    const headers = { 'content-type': 'application/json' };
    if (auth === 'header') headers[headerName] = id;
    if (auth === 'bearer') headers['authorization'] = `Bearer ${tokenTemplate.replace('{id}', id)}`;
    try {
        const res = await fetch(`${ingestUrl}/ingest/location`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ lat: p.lat, lng: p.lng, speed: 8, heading: 0, ts: Date.now() })
        });
        if (res.status >= 300) console.error(`[${id}] HTTP ${res.status}`);
    } catch (e) {
        console.error(`[${id}] http error:`, e.message);
    }
}

async function main() {
    const cfg = parseArgs();
    const redis = new Redis(cfg.redisUrl, { enableAutoPipelining: true });
    console.log(
        `[loadgen] drivers=${cfg.drivers} rateHz=${cfg.rateHz} duration=${cfg.durationSec}s`
    );

    // Initialize driver paths clustered around the given center
    const drivers = [];
    for (let i = 0; i < cfg.drivers; i++) {
        const start = randInCircle(cfg.centerLat, cfg.centerLng, cfg.radiusM);
        const id = `d${i}`;
        const cell = h3.latLngToCell(start.lat, start.lng, cfg.res);
        drivers.push({
            id,
            pos: start,
            gen: pathGenerator(start, { lat: cfg.centerLat, lng: cfg.centerLng }, cfg.radiusM),
            cell
        });
        if (cfg.online) await setOnline(redis, id);
    }

    const endAt = Date.now() + cfg.durationSec * 1000;
    const intervalMs = Math.max(1000 / cfg.rateHz, 50);
    while (Date.now() < endAt) {
        const t0 = Date.now();
        await Promise.all(drivers.map(async d => {
            const next = d.gen.next().value;
            d.pos = next;
            await sendUpdate(
                cfg.ingestUrl, cfg.auth, cfg.headerName, cfg.tokenTemplate, d.id, next
            );
        }));
        const drift = Date.now() - t0;
        const sleep = Math.max(intervalMs - drift, 0);
        await delay(sleep);
    }
    await redis.quit();
    console.log('[loadgen] done');
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
