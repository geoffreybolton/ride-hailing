/**
 * Field resolvers for the Ride GraphQL type.
 *
 * Normalizes snake_case DB columns into API fields and wraps pricing fields into a consistent
 * `{ amount, currency }` Money object.
 */
export default {
    riderId: (ride: any) => ride.rider_id ?? ride.riderId,
    driverId: (ride: any) => ride.driver_id ?? ride.driverId,

    // Wraps numeric DB values into a Money object or returns an existing Money value as-is
    priceQuote: (ride: any) => {
        if (ride?.priceQuote && typeof ride.priceQuote === 'object') return ride.priceQuote;
        const amt =
            ride?.price_quote ??
            (typeof ride?.priceQuote === 'number' ? ride.priceQuote : null);
        return amt != null ? { amount: Number(amt), currency: 'USD' } : null;
    },

    // Normalizes to a number in case DB string or other payloads sneak through
    surgeMultiplier: (ride: any) =>
        Number(ride?.surge_multiplier ?? ride?.surgeMultiplier ?? 1),
};
