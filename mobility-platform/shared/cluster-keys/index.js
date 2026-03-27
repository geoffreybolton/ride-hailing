import * as h3 from 'h3-js';

/**
 * Default H3 resolution for affinity buckets.
 */
export const DEFAULT_AFF_RES = 5;


/**
 * Builds an affinity tag from a full H3 cell at the given affinity resolution.
 *
 * Example: "h3r5:<parentCell>"
 */
export function affTagFromCell(cell, affRes = DEFAULT_AFF_RES) {
    const parent = h3.cellToParent(cell, affRes);
    return `h3r${affRes}:${parent}`;
}

/**
 * Constructs the Redis keys used to track a driver's state and location within a given affinity
 * bucket.
 */
export function makeClusterKeys(aff, driverId, res, cell) {
    const tag = `{${aff}}`;
    return {
        aff,
        stateKey: `driver:${tag}:${driverId}:state`,
        locKey: `driver:${tag}:${driverId}:loc`,
        zsetKey: `h3:${tag}:${res}:${cell}:available`
    };
}

/**
 * Derives a driver's current cluster key set from the untagged `driver:<id>:loc` record.
 */
export async function getClusterKeysetForDriver(redis, driverId, res, affRes = DEFAULT_AFF_RES) {
    const loc = await redis.hgetall(`driver:${driverId}:loc`);
    const cell = loc?.h3;
    if (!cell) return null;
    const aff = affTagFromCell(cell, affRes);
    return makeClusterKeys(aff, driverId, res, cell);
}

/**
 * Mirrors a driver's location into cluster keys and applies a TTL.
 *
 * Keeps the untagged state as the source of truth and reflects it into location and state keys for
 * the current affinity.
 *
 * @param redis Connected Redis client.
 * @param driverId Logical driver identifier.
 * @param lat Latitude in degrees.
 * @param lng Longitude in degrees.
 * @param cell H3 cell index at resolution `res`.
 * @param res H3 resolution used for availability keys.
 * @param now Unix timestamp in milliseconds (defaults to `Date.now()`).
 * @param locTtlMs TTL for the tagged location hash in milliseconds.
 */
export async function mirrorDriverToClusterKeys(
    redis, driverId, lat, lng, cell, res, now = Date.now(), locTtlMs = 120000
) {
    const aff = affTagFromCell(cell);
    const ks = makeClusterKeys(aff, driverId, res, cell);
    const pipe = redis.pipeline();
    pipe.hset(ks.locKey, { lat: String(lat), lng: String(lng), h3: cell, ts: String(now), aff });
    pipe.pexpire(ks.locKey, locTtlMs);
    const stateHash = await redis.hgetall(`driver:${driverId}:state`);
    const state = stateHash?.state ?? 'online';
    await redis.hset(ks.stateKey, { state, ver: stateHash?.ver || '1', updatedAt: String(now) });
    return ks;
}


/**
 * Attempts to atomically assign and evict a driver using cluster-aware keys, acting as a thin
 * wrapper around the Lua helper.
 */
export async function clusterAssignAndEvict(redis, lua, driverId, res, now = Date.now()) {
    const ks = await getClusterKeysetForDriver(redis, driverId, res);
    if (!ks) return false;
    return lua.clusterAssignAndEvictKeys(ks.stateKey, ks.locKey, ks.zsetKey, now);
}

/**
 * Releases a driver back into the available pool using cluster-aware keys.
 */
export async function clusterReleaseToCell(redis, lua, driverId, res, now = Date.now()) {
    const ks = await getClusterKeysetForDriver(redis, driverId, res);
    if (!ks) return false;
    return lua.clusterReleaseToCellKeys(ks.stateKey, ks.locKey, ks.zsetKey, now);
}

/**
 * Updates a driver's cluster location by moving them between affinity buckets when their H3 cell
 * changes and refreshing TTLs, optionally adding them back to the availability zset.
 *
 * @param redis Connected Redis client.
 * @param driverId Logical driver identifier.
 * @param stateOnline Whether the driver should be considered online for matching. When false, the
 *     driver is not re-added to the availability zset.
 * @param lat Latitude in degrees.
 * @param lng Longitude in degrees.
 * @param newCell H3 cell index at resolution `res`.
 * @param res H3 resolution used to construct availability keys.
 * @param now Unix timestamp in milliseconds (defaults to `Date.now()`).
 * @param locTtlMs TTL in milliseconds for the location hash.
 * @returns {Promise<ClusterKeys>} New keyset for the driver in the current affinity bucket.
 */
export async function clusterUpdateLocation(
    redis, driverId, stateOnline, lat, lng, newCell, res, now = Date.now(), locTtlMs = 120000
) {
    const newAff = affTagFromCell(newCell);
    const ksNew = makeClusterKeys(newAff, driverId, res, newCell);

    const prevAff = (await redis.hget(ksNew.locKey, 'aff')) || null;
    if (!prevAff) {
        // If no affinity tag exists, remove any old zset entry derived from the untagged location
        const untagLoc = await redis.hgetall(`driver:${driverId}:loc`);
        const prevCell = untagLoc?.h3;
        if (prevCell && prevCell !== newCell) {
            const prevAffFromUntag = affTagFromCell(prevCell);
            const ksPrev = makeClusterKeys(prevAffFromUntag, driverId, res, prevCell);
            await redis.zrem(ksPrev.zsetKey, driverId);
        }
    }
    const p = redis.pipeline()
        .hset(ksNew.locKey, {
            lat: String(lat),
            lng: String(lng),
            h3: newCell,
            ts: String(now),
            aff: newAff
        })
        .pexpire(ksNew.locKey, locTtlMs);
    if (stateOnline) p.zadd(ksNew.zsetKey, now, driverId);
    await p.exec();
    return ksNew;
}
