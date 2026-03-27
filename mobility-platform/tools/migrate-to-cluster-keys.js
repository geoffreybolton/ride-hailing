#!/usr/bin/env node
/* eslint-disable no-console */
import Redis from 'ioredis';
import * as h3 from 'h3-js';

/**
 * Migration tool that moves existing `h3:<res>:<cell>:available` keys into `{aff}` cluster keys
 * used for cross node sharding.
 */
function affTagFromCell(cell, affRes) {
    const parent = h3.cellToParent(cell, affRes);
    return `h3r${affRes}:${parent}`;
}

function makeZsetKeyTagged(aff, res, cell) {
    return `h3:{${aff}}:${res}:${cell}:available`;
}

function makeLocKeyTagged(aff, driverId) {
    return `driver:{${aff}}:${driverId}:loc`;
}

function makeStateKeyTagged(aff, driverId) {
    return `driver:{${aff}}:${driverId}:state`;
}

/**
 * Parses CLI arguments into a configuration object.
 */
function args() {
    const m = new Map();
    for (let i = 2; i < process.argv.length; i++) {
        const k = process.argv[i];
        if (!k.startsWith('--')) continue;
        const v = process.argv[i + 1]?.startsWith('--') ? undefined : process.argv[i + 1];
        m.set(k.slice(2), v ?? 'true');
        if (v !== undefined) i++;
    }
    return {
        redis: m.get('redis') || 'redis://localhost:6379',
        res: parseInt(m.get('res') || '9', 10),
        affRes: parseInt(m.get('affRes') || '5', 10),
        locTtlMs: parseInt(m.get('locTtlMs') || '120000', 10),
        scanCount: parseInt(m.get('scanCount') || '200', 10),
        limit: m.get('limit') ? parseInt(m.get('limit'), 10) : null,
        dryRun: (m.get('dryRun') || 'false') === 'true'
    };
}

/**
 * Async iterator over keys matching a pattern using SCAN.
 *
 * @param {import('ioredis')} redis Connected Redis client.
 * @param {string} pattern SCAN match pattern, such as "h3:9:*:available".
 * @param {number} [count=200] Hint for how many keys to scan per batch.
 * @returns {AsyncGenerator<string, void, unknown>} Yields each matching key.
 */
async function* scanKeys(redis, pattern, count = 200) {
    let cursor = '0';
    do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', count);
        cursor = next;
        for (const k of keys) yield k;
    } while (cursor !== '0');
}

/**
 * Async iterator over all members of a sorted set using ZSCAN.
 *
 * @param {import('ioredis')} redis Connected Redis client.
 * @param {string} key Sorted set key to scan.
 * @param {number} [count=200] Hint for how many members to scan per batch.
 * @returns {AsyncGenerator<string, void, unknown>}
 *     Yields each member value; scores are ignored.
 */
async function* zscanAll(redis, key, count = 200) {
    let cursor = '0';
    do {
        const [next, arr] = await redis.zscan(key, cursor, 'COUNT', count);
        cursor = next;
        for (let i = 0; i < arr.length; i += 2) yield arr[i];
    } while (cursor !== '0');
}

async function main() {
    const cfg = args();
    const redis = new Redis(cfg.redis, { enableAutoPipelining: true });
    console.log(`[migrate] RES=${cfg.res} AFF_RES=${cfg.affRes} ` +
        `TTL=${cfg.locTtlMs} DRY=${cfg.dryRun}`
    );
    let cells = 0, drivers = 0, mirrored = 0;

    // Walk all legacy availability zsets and mirror into tagged keys
    for await (const zkey of scanKeys(redis, `h3:${cfg.res}:*:available`, cfg.scanCount)) {
        cells++;
        const cell = zkey.split(':')[2];
        const aff = affTagFromCell(cell, cfg.affRes);
        const zkeyTagged = makeZsetKeyTagged(aff, cfg.res, cell);
        const pipe = redis.pipeline();
        let batch = 0;
        for await (const driverId of zscanAll(redis, zkey, cfg.scanCount)) {
            drivers++;
            const [loc, state] = await Promise.all([
                redis.hgetall(`driver:${driverId}:loc`), redis.hgetall(`driver:${driverId}:state`)
            ]);
            if (!loc || !loc.lat || !loc.lng || !loc.h3) continue;
            const locKeyTagged = makeLocKeyTagged(aff, driverId);
            const stateKeyTagged = makeStateKeyTagged(aff, driverId);
            if (!cfg.dryRun) {
                pipe.hset(locKeyTagged, {
                    lat: loc.lat,
                    lng: loc.lng,
                    h3: loc.h3,
                    ts: loc.ts || Date.now().toString(),
                    aff
                });
                pipe.pexpire(locKeyTagged, cfg.locTtlMs);
                if (state?.state) pipe.hset(stateKeyTagged, {
                    state: state.state,
                    ver: state.ver || '1',
                    updatedAt: state.updatedAt || Date.now().toString()
                });
                const score = Number(loc.ts || Date.now());
                pipe.zadd(zkeyTagged, score, driverId);
            }
            batch++;
            mirrored++;
            if (cfg.limit && mirrored >= cfg.limit) break;
            if (batch >= 500) {
                await pipe.exec();
                batch = 0;
            }
        }
        if (batch > 0 && !cfg.dryRun) await pipe.exec();
        if (cfg.limit && mirrored >= cfg.limit) break;
    }
    console.log(
        `[migrate] scanned cells=${cells} driversSeen=${drivers} ` +
        `mirrored=${mirrored} dryRun=${cfg.dryRun}`
    );
    await redis.quit();
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
