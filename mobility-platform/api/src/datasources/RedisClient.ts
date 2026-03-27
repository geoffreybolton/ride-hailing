import Redis from 'ioredis';

/**
 * Creates a Redis client with app-specific defaults. Enables auto pipelining and bounds retries per
 * request.
 */
export function createRedis(url: string) {
    return new Redis(url, {enableAutoPipelining: true, maxRetriesPerRequest: 3});
}
