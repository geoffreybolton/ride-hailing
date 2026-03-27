import type { GraphQLContext } from '../context.js';

/**
 * GraphQL query resolvers for users, rides, pricing, and mobile config.
 */
export default {
    /**
     * Returns the current authenticated user.
     *
     * If no user row exists in the DB, falls back to a stub based on the auth context.
     */
    me: async (_: any, __: any, ctx: any) => {
        if (!ctx.auth) return null;
        return ctx.userRepo.getById?.(ctx.auth.userId) ?? {
            id: ctx.auth.userId,
            role: ctx.auth.role ?? 'RIDER'
        };
    },

    // Looks up a single ride by ID
    ride: (_: any, { id }: { id: string }, ctx: any) => ctx.rideRepo.getById(id),

    /**
     * Convenience query that fetches the caller's most recent non-completed ride, taking into
     * account whether they are a rider or a driver.
     */
    myActiveRide: async (_: any, __: any, ctx: any) => {
        if (!ctx.auth) return null;
        return ctx.rideRepo.getActiveForUser(ctx.auth.userId, ctx.auth.role);
    },

    /**
     * Computes a price quote for a potential ride using the routing ETA and distance.
     */
    priceQuote: async (_: any, { pickup, dropoff }: any, ctx: any) => {
        const route = await ctx.osrm.route(pickup, dropoff);
        return ctx.rideRepo.computePrice(route, pickup, dropoff);
    },

    // Stub query for driver discovery around a pickup point
    nearbyDrivers: async (_: any, { pickup, radiusMeters, limit }: any, ctx: any) => {
        return ctx.rideRepo.nearbyDrivers(pickup, radiusMeters, limit);
    },

    /**
     * Reads mobile location sampling configuration for a given role.
     */
    mobileConfig: async (_: any, { role }: any, ctx: any) => {
        const key = role === 'DRIVER' ? 'driver_location' : 'rider_location';
        const row = await ctx.userRepo.getConfig(key);
        return { location: row };
    }
};
