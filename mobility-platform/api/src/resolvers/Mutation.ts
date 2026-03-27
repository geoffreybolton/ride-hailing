import { v4 as uuidv4 } from 'uuid';

/**
 * Resolvers for GraphQL mutations covering rides, driver presence, chat, and mobile config.
 *
 * Most write operations call `rideRepo.ensureIdempotency` so clients can safely retry with an
 * idempotency key without double-applying side effects.
 */
export default {
    /**
     * Handles a rider ride request.
     * Computes a price quote for pickup and dropoff, creates the ride in DISPATCHING, enqueues a
     * match request, and emits an initial ride update.
     */
    requestRide: async (_: any, { input }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('requestRide', input.idempotencyKey, ctx.auth?.userId);
        const route = await ctx.osrm.route(input.pickup, input.dropoff);
        const quote =
            await ctx.rideRepo.computePrice(route, input.pickup, input.dropoff, input.currency);
        const ride = await ctx.rideRepo.create({
            riderId: ctx.auth!.userId,
            pickup: input.pickup,
            dropoff: input.dropoff,
            quote
        });
        await ctx.nats.publish(
            `match.request`,
            new TextEncoder().encode(JSON.stringify({
                rideId: ride.id
            }))
        );
        await ctx.pubsub.publish(`ride.updates.${ride.id}`, { rideUpdates: ride });
        return ride;
    },

    /**
     * Rider-initiated cancellation.
     * If the cancellation succeeds, publishes a NATS event for downstream consumers.
     */
    cancelRide: async (_: any, { rideId, reason, idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('cancelRide', idempotencyKey, ctx.auth?.userId);
        const ok = await ctx.rideRepo.cancel(rideId, ctx.auth!.userId, reason);
        if (ok) await ctx.nats.publish(
            `ride.canceled.${rideId}`,
            new TextEncoder().encode(JSON.stringify({ rideId })));
        return ok;
    },

    // Driver presence toggles used by the matching and dispatch logic
    goOnline: async (_: any, { idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('goOnline', idempotencyKey, ctx.auth?.userId);
        return ctx.rideRepo.goOnline(ctx.auth!.userId);
    },

    goOffline: async (_: any, { idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('goOffline', idempotencyKey, ctx.auth?.userId);
        return ctx.rideRepo.goOffline(ctx.auth!.userId);
    },

    /**
     * Handles a driver accepting an offer.
     * Uses Redis and Lua (and optionally cluster helpers) to atomically claim the driver,
     * verifies the stored offer, and updates the ride and emits a ride update if successful.
     */
    acceptRide: async (_: any, { rideId, offerId, idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('acceptRide', idempotencyKey, ctx.auth?.userId);
        const ok = await ctx.rideRepo.tryAssignRide(
            rideId, ctx.auth!.userId, offerId, ctx.redis, ctx.nats, ctx.lua, ctx.cfg
        );
        if (ok) await ctx.pubsub.publish(
            `ride.updates.${rideId}`,
            { rideUpdates: await ctx.rideRepo.getById(rideId) }
        );
        return ok;
    },

    // Driver declines a dispatch offer, and the dispatcher listens on this topic
    declineOffer: async (_: any, { rideId, offerId }: any, ctx: any) => {
        await ctx.nats.publish(
            `dispatch.decline.${rideId}`,
            new TextEncoder().encode(JSON.stringify({
                rideId,
                driverId: ctx.auth!.userId,
                offerId
            })));
        return true;
    },

    /**
     * Driver marks arrival at pickup, updates ride state, and pushes a notification.
     */
    arriveAtPickup: async (_: any, { rideId, idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('arriveAtPickup', idempotencyKey, ctx.auth?.userId);
        const ok = await ctx.rideRepo.updateStatus(rideId, 'ARRIVED', ctx.auth!.userId);
        if (ok) await ctx.pubsub.publish(
            `ride.updates.${rideId}`,
            { rideUpdates: await ctx.rideRepo.getById(rideId) }
        );
        await ctx.nats.publish(`push.ride.${rideId}`, new TextEncoder().encode(JSON.stringify({
            rideId,
            toStatus: 'ARRIVED'
        })));
        return ok;
    },

    /**
     * Driver starts the ride, transitions to IN_RIDE, and emits a ride update.
     */
    startRide: async (_: any, { rideId, idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('startRide', idempotencyKey, ctx.auth?.userId);
        const ok = await ctx.rideRepo.updateStatus(rideId, 'IN_RIDE', ctx.auth!.userId);
        if (ok) await ctx.pubsub.publish(
            `ride.updates.${rideId}`,
            { rideUpdates: await ctx.rideRepo.getById(rideId) }
        );
        return ok;
    },

    /**
     * Completes the ride.
     * Marks the ride completed, captures payment, and pushes a final ride update and notification.
     */
    completeRide: async (_: any, { rideId, meterJSON, idempotencyKey }: any, ctx: any) => {
        ctx.rideRepo.ensureIdempotency('completeRide', idempotencyKey, ctx.auth?.userId);
        const ride = await ctx.rideRepo.complete(rideId, meterJSON);
        await ctx.paymentRepo.capture(ride);
        await ctx.pubsub.publish(`ride.updates.${rideId}`, { rideUpdates: ride });
        await ctx.nats.publish(`push.ride.${rideId}`, new TextEncoder().encode(JSON.stringify({
            rideId,
            toStatus: 'COMPLETED'
        })));
        return true;
    },

    // Pass-through for updating driver vehicle details
    updateVehicle: (_: any, args: any, ctx: any) => ctx.userRepo.updateVehicle?.(ctx.auth!.userId, args),

    /**
     * Sends a chat message in the context of a ride and publishes it via pubsub.
     */
    sendChat: async (_: any, { rideId, body }: any, ctx: any) => {
        const msg = await ctx.chatRepo.create({ rideId, fromUserId: ctx.auth!.userId, body });
        await ctx.pubsub.publish(`chat.${rideId}`, { chat: msg });
        return msg;
    },

    // Device token registration for push notifications
    registerDeviceToken: async (_: any, { token, platform, appVersion }: any, ctx: any) => {
        if (!ctx.auth?.userId) throw new Error('unauthenticated');
        await ctx.userRepo.upsertDeviceToken(ctx.auth.userId, token, platform, appVersion);
        return true;
    },

    disableDeviceToken: async (_: any, { token }: any, ctx: any) => {
        if (!ctx.auth?.userId) throw new Error('unauthenticated');
        await ctx.userRepo.disableDeviceToken(ctx.auth.userId, token);
        return true;
    },

    /**
     * Admin-only mutation that sets the mobile location sampling profile for drivers or riders and
     * then broadcasts an updated config snapshot over pubsub.
     */
    adminSetMobileLocationProfile: async (_: any, args: any, ctx: any) => {
        const key = args.role === 'DRIVER' ? 'driver_location' : 'rider_location';
        await ctx.userRepo.setConfig(key, {
            inTripHz: args.inTripHz,
            idleHz: args.idleHz,
            minDistanceMeters: args.minDistanceMeters,
            highAccuracy: args.highAccuracy,
            ttlSec: 60
        });
        await ctx.pubsub.publish(
            'config.mobile.updated',
            { mobileConfigUpdated: { location: await ctx.userRepo.getConfig(key) } }
        );
        return true;
    }
};
