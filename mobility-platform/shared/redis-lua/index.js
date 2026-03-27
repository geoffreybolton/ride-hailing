import Redis from 'ioredis';
/**
 * Helper functions that wrap the Redis Lua scripts for driver state and location.
 *
 * @typedef {Object} RedisLuaHelpers
 * @property {(driverId: string, now?: number) => Promise<boolean>} assignAndEvict
 * @property {(driverId: string, now?: number) => Promise<boolean>} releaseToCell
 * @property {(driverId: string, lat: number, lng: number, newCell: string, now?: number)
 *     => Promise<number>} updateLocation
 * @property {(driverId: string, zsetKey: string, now?: number) => Promise<boolean>}
 *     clusterAssignAndEvict
 * @property {(driverId: string, zsetKey: string, now?: number) => Promise<boolean>}
 *     clusterReleaseToCell
 * @property {(stateK: string, locK: string, zsetK: string, now?: number)
 *     => Promise<boolean>} clusterAssignAndEvictKeys
 * @property {(stateK: string, locK: string, zsetK: string, now?: number)
 *     => Promise<boolean>} clusterReleaseToCellKeys
 */

/**
 * Loads and registers Redis Lua scripts used for driver state and location.
 *
 * @param {Redis} redis Connected Redis client.
 * @param {{ h3Res?: number, locTtlMs?: number }} [opts] Options for key layout and TTL.
 *     `h3Res` is the H3 resolution used to build availability keys.
 *     `locTtlMs` is the TTL in milliseconds for location hashes.
 * @returns {Promise<RedisLuaHelpers>} Helper object that wraps the Lua scripts.
 */
export async function loadRedisLua(redis, opts = { h3Res: 9, locTtlMs: 120000 }) {
    /* Assigns a driver and removes it from the availability zset in one step. */
    const ASSIGN_AND_EVICT = `
        local s = redis.call('HGET', KEYS[1], 'state')
        if s ~= ARGV[1] then return 0 end
        local cell = redis.call('HGET', KEYS[2], 'h3')
        local driverId = string.match(KEYS[1], "driver:(.*):state")
        if cell then
          local zkey = "h3:" .. ARGV[4] .. ":" .. cell .. ":available"
          redis.call('ZREM', zkey, driverId)
        end
        redis.call('HSET', KEYS[1], 'state', ARGV[2], 'updatedAt', ARGV[3])
        redis.call('HINCRBY', KEYS[1], 'ver', 1)
        return 1`;

    /* Reverses ASSIGN_AND_EVICT by adding the driver back to the cell zset. */
    const RELEASE_TO_CELL = `
        local s = redis.call('HGET', KEYS[1], 'state')
        if s ~= ARGV[1] then return 0 end
        local cell = redis.call('HGET', KEYS[2], 'h3')
        local driverId = string.match(KEYS[1], "driver:(.*):state")
        if cell then
          local zkey = "h3:" .. ARGV[4] .. ":" .. cell .. ":available"
          redis.call('ZADD', zkey, ARGV[3], driverId)
        end
        redis.call('HSET', KEYS[1], 'state', ARGV[2], 'updatedAt', ARGV[3])
        redis.call('HINCRBY', KEYS[1], 'ver', 1)
        return 1`;

    /* Updates the driver's location and keeps the availability zset in sync while online. */
    const UPDATE_LOCATION = `
        local prevCell = redis.call('HGET', KEYS[2], 'h3')
        redis.call('HSET', KEYS[2], 'lat', ARGV[1], 'lng', ARGV[2], 'h3', ARGV[3], 'ts', ARGV[4])
        if tonumber(ARGV[6]) and tonumber(ARGV[6]) > 0 then
          redis.call('PEXPIRE', KEYS[2], ARGV[6])
        end
        local status = redis.call('HGET', KEYS[1], 'state')
        local driverId = string.match(KEYS[1], "driver:(.*):state")
        if status == 'online' then
          if prevCell and prevCell ~= ARGV[3] then
            local oldZ = "h3:" .. ARGV[5] .. ":" .. prevCell .. ":available"
            redis.call('ZREM', oldZ, driverId)
          end
          local newZ = "h3:" .. ARGV[5] .. ":" .. ARGV[3] .. ":available"
          redis.call('ZADD', newZ, ARGV[4], driverId)
        end
        return 1`;

    /* Cluster assign using explicit keys instead of recomputing the zset name. */
    const CLUSTER_ASSIGN = `
        local s = redis.call('HGET', KEYS[1], 'state')
        if s ~= ARGV[1] then return 0 end
        local driverId = string.match(KEYS[1], "driver:(.*):state")
        redis.call('ZREM', KEYS[3], driverId)
        redis.call('HSET', KEYS[1], 'state', ARGV[2], 'updatedAt', ARGV[3])
        redis.call('HINCRBY', KEYS[1], 'ver', 1)
        return 1`;

    /* Cluster release using explicit keys to re-add the driver to the zset. */
    const CLUSTER_RELEASE = `
        local s = redis.call('HGET', KEYS[1], 'state')
        if s ~= ARGV[1] then return 0 end
        local driverId = string.match(KEYS[1], "driver:(.*):state")
        redis.call('ZADD', KEYS[3], ARGV[3], driverId)
        redis.call('HSET', KEYS[1], 'state', ARGV[2], 'updatedAt', ARGV[3])
        redis.call('HINCRBY', KEYS[1], 'ver', 1)
        return 1`;

    const shas = {
        assign: await redis.script('load', ASSIGN_AND_EVICT),
        release: await redis.script('load', RELEASE_TO_CELL),
        update: await redis.script('load', UPDATE_LOCATION),
        cassign: await redis.script('load', CLUSTER_ASSIGN),
        crelease: await redis.script('load', CLUSTER_RELEASE)
    };

    const RES = String(opts.h3Res);
    const TTL = String(opts.locTtlMs ?? 120000);

    function stateKey(id) {
        return `driver:${id}:state`;
    }

    function locKey(id) {
        return `driver:${id}:loc`;
    }

    return {
        assignAndEvict: async (driverId, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.assign,
                2,
                stateKey(driverId),
                locKey(driverId),
                'online',
                'busy',
                String(now),
                RES
            );
            return res === 1 || String(res) === '1'
        },
        releaseToCell: async (driverId, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.release,
                2,
                stateKey(driverId),
                locKey(driverId),
                'busy',
                'online',
                String(now),
                RES
            );
            return res === 1 || String(res) === '1'
        },
        updateLocation: async (driverId, lat, lng, newCell, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.update,
                2,
                stateKey(driverId),
                locKey(driverId),
                String(lat),
                String(lng),
                newCell,
                String(now),
                RES,
                TTL
            );
            return Number(res);
        },
        clusterAssignAndEvict: async (driverId, zsetKey, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.cassign,
                3,
                stateKey(driverId),
                locKey(driverId),
                zsetKey,
                'online',
                'busy',
                String(now)
            );
            return res === 1 || String(res) === '1'
        },
        clusterReleaseToCell: async (driverId, zsetKey, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.crelease,
                3,
                stateKey(driverId),
                locKey(driverId),
                zsetKey,
                'busy',
                'online',
                String(now)
            );
            return res === 1 || String(res) === '1'
        },
        clusterAssignAndEvictKeys: async (stateK, locK, zsetK, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.cassign, 3, stateK, locK, zsetK, 'online', 'busy', String(now)
            );
            return res === 1 || String(res) === '1'
        },
        clusterReleaseToCellKeys: async (stateK, locK, zsetK, now = Date.now()) => {
            const res = await redis.evalsha(
                shas.crelease, 3, stateK, locK, zsetK, 'busy', 'online', String(now)
            );
            return res === 1 || String(res) === '1'
        }
    };
}
