import { connect } from 'nats';

/**
 * Creates a NATS connection from a server URL.
 *
 * Centralizes client construction so callers don't depend on `nats` directly.
 */
export async function createNats(url: string) {
    return connect({ servers: url });
}
