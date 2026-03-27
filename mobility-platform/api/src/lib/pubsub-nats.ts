import { StringCodec, type NatsConnection, type Subscription } from 'nats';

/**
 * Creates a NATS-backed PubSub helper for GraphQL subscriptions.
 * Each message is expected to be JSON and is yielded as the parsed payload, such as
 * `{ rideUpdates: { id, status } }`
 */
export function createPubSub(nc: NatsConnection) {
    const sc = StringCodec();

    return {
        publish: async (topic: string, payload: any) => {
            await nc.publish(topic, sc.encode(JSON.stringify(payload)));
        },

        asyncIterator(topic: string): AsyncIterable<any> {
            const sub: Subscription = nc.subscribe(topic);

            // Async generator that yields messages as they arrive
            const iter = (async function* () {
                try {
                    for await (const m of sub) {
                        const msg = JSON.parse(sc.decode(m.data));
                        yield msg;
                    }
                } finally {
                    // Performs best-effort cleanup if the client unsubscribes or the iterable is closed
                    try {
                        await sub.drain();
                    } catch {
                        // Ignores drain errors because connection teardown will clean up eventually
                    }
                }
            })();

            return iter;
        },
    };
}
