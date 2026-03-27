import type { Request } from 'express';
import { createRedis } from './datasources/RedisClient.js';
import { createNats } from './datasources/NatsBus.js';
import { RideRepo } from './datasources/RideRepo.js';
import { UserRepo } from './datasources/UserRepo.js';
import { PaymentRepo } from './datasources/PaymentRepo.js';
import { ChatRepo } from './datasources/ChatRepo.js';
import { OsrmClient } from './datasources/OsrmClient.js';
import { authFromRequest } from './lib/auth.js';
import { createPubSub } from './lib/pubsub-nats.js';
import { cfg } from '../../shared/config/env.js';
import { loadRedisLua } from '../../shared/redis-lua/index.js';

// Lazily initialized shared resources (Redis, NATS, repos, etc.) that are reused across requests
let shared: any;

/**
 * Builds the GraphQL context for HTTP and WebSocket operations.
 *
 * Shared infrastructure is created once and cached in `shared`, while auth is derived per request
 * or connection and merged into that object.
 */
export async function buildContext({ req, connectionParams }: {
    req?: Request,
    connectionParams: any
}) {
    if (!shared) {
        const redis = createRedis(process.env.REDIS_URL!);
        const nats = await createNats(process.env.NATS_URL!);
        const pubsub = createPubSub(nats);
        const lua = await loadRedisLua(redis, { h3Res: cfg.H3_RES, locTtlMs: cfg.LOC_TTL_MS });

        shared = {
            redis, nats, pubsub, lua, cfg,
            rideRepo: new RideRepo(),
            userRepo: new UserRepo(),
            paymentRepo: new PaymentRepo(),
            chatRepo: new ChatRepo(),
            osrm: new OsrmClient(process.env.ROUTER_URL || 'http://localhost:8002')
        };
    }
    const auth = authFromRequest(req, connectionParams);
    return { ...shared, auth };
}
