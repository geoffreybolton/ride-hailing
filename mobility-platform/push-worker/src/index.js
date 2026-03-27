import { connect as connectNats, StringCodec } from 'nats';
import pgPromise from 'pg-promise';
import admin from 'firebase-admin';

const {
    NATS_URL = 'nats://localhost:4222',
    PG_URL = 'postgres://postgres:postgres@localhost:5432/mobility',
    FCM_SERVICE_ACCOUNT_JSON_B64,
    APP_BUNDLE_ID
} = process.env;

/**
 * Initializes Firebase Admin for FCM.
 *
 * In production, expects a base64-encoded service account JSON and falls back to default
 * credentials for local development.
 */
if (FCM_SERVICE_ACCOUNT_JSON_B64) {
    const json = JSON.parse(Buffer.from(FCM_SERVICE_ACCOUNT_JSON_B64, 'base64').toString('utf8'));
    admin.initializeApp({ credential: admin.credential.cert(json) });
} else {
    admin.initializeApp();
}

const db = pgPromise()(PG_URL);
const nats = await connectNats({ servers: NATS_URL });
const sc = StringCodec();

/**
 * Returns all active device tokens for a user.
 */
async function tokensForUser(userId) {
    return db.manyOrNone(
        'SELECT token, platform FROM device_tokens WHERE user_id=$1 AND disabled_at IS NULL',
        [userId]
    );
}

/**
 * Sends a notification to a set of device tokens via FCM.
 *
 * The payload stays small and generic, and callers pass a `data` object so clients can branch on
 * `kind` values such as OFFER or RIDE.
 */
async function sendPush(toTokens, title, body, data = {}) {
    if (!toTokens.length) return;
    const messages = toTokens.map(t => ({
        token: t.token,
        notification: { title, body },
        data,
        android: { priority: 'high' },
        apns: {
            headers: { 'apns-priority': '10' },
            payload: { aps: { sound: 'default', alert: { title, body }, 'content-available': 1 } }
        }
    }));
    await admin.messaging().sendEach(messages);
}

// Subjects are like "dispatch.offer.<driverId>" or "push.ride.<rideId>"
function parseSubjectDriverId(subject) {
    const parts = subject.split('.');
    return parts[2];
}

/**
 * Handles a new dispatch offer for a driver and notifies their devices.
 */
async function handleOffer(subject, payload) {
    const driverId = parseSubjectDriverId(subject);
    const tokens = await tokensForUser(driverId);
    const o = payload.dispatchOffers;
    const etaMin = Math.max(1, Math.round((o.driverEtaSec || 0) / 60));
    await sendPush(tokens, 'New ride offer', `Pickup in ~${etaMin} min. Tap to review.`, {
        kind: 'OFFER',
        rideId: o.ride.id,
        offerId: o.offerId
    });
}

/**
 * Handles ride lifecycle events and sends notifications to both rider and driver when available.
 */
async function handleRideEvent(payload) {
    const { rideId, toStatus, riderId, driverId } = payload;
    let title = 'Ride update', body = `Status: ${toStatus}`;
    if (toStatus === 'ARRIVED') {
        title = 'Driver arrived';
        body = 'Please meet your driver.';
    }
    if (toStatus === 'COMPLETED') {
        title = 'Ride completed';
        body = 'Thanks for riding!';
    }
    const notifyUsers = [riderId, driverId].filter(Boolean);
    for (const uid of notifyUsers) {
        const tokens = await tokensForUser(uid);
        await sendPush(tokens, title, body, { kind: 'RIDE', rideId, status: toStatus });
    }
}

console.log('[push] listening...');
const subOffer = await nats.subscribe('dispatch.offer.*');
(async () => {
    for await (const m of subOffer) {
        try {
            await handleOffer(m.subject, JSON.parse(sc.decode(m.data)));
        } catch (e) {
            console.error('[push] offer error', e);
        }
    }
})();
const subRide = await nats.subscribe('push.ride.*');
(async () => {
    for await (const m of subRide) {
        try {
            await handleRideEvent(JSON.parse(sc.decode(m.data)));
        } catch (e) {
            console.error('[push] ride error', e);
        }
    }
})();

process.on('SIGINT', async () => {
    await nats.drain();
    process.exit(0);
});
