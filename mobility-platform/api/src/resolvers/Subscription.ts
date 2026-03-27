/**
 * Resolvers for GraphQL subscriptions.
 *
 * Each field returns an AsyncIterable from the pubsub helper, keyed by a topic name.
 */
export default {
    rideUpdates: {
        subscribe: (_: any, { rideId }: any, ctx: any) =>
            ctx.pubsub.asyncIterator(`ride.updates.${rideId}`)
    },
    dispatchOffers: {
        subscribe: (_: any, __: any, ctx: any) =>
            ctx.pubsub.asyncIterator(`dispatch.offer.${ctx.auth!.userId}`)
    },
    chat: {
        subscribe: (_: any, { rideId }: any, ctx: any) =>
            ctx.pubsub.asyncIterator(`chat.${rideId}`)
    },
    mobileConfigUpdated: {
        subscribe: (_: any, __: any, ctx: any) =>
            ctx.pubsub.asyncIterator('config.mobile.updated')
    }
};
