import pgPromise from 'pg-promise';

const pgp = pgPromise();
const db = pgp(process.env.PG_URL!);

/**
 * Data access and business logic for rides.
 *
 * Handles creation, status transitions, pricing, and driver assignment using Redis and NATS for
 * dispatch.
 */
export class RideRepo {
    // In-memory guard that tracks idempotency keys used in this process
    private idem = new Set<string>();

    /**
     * Ensures that a given operation and key (and optional user) are only used once in this
     * process. Throws if the composite key has already been seen.
     */
    ensureIdempotency(op: string, key: string, userId?: string) {
        const composite = `${op}:${userId}:${key}`;
        if (this.idem.has(composite)) throw new Error('Idempotency key reused');
        this.idem.add(composite);
    }

    async getById(id: string) {
        try {
            return await db.one('select * from rides where id=$1', [id]);
        } catch {
            return null;
        }
    }

    async getActiveForUser(userId: string, role: 'RIDER' | 'DRIVER') {
        if (role === 'RIDER') {
            return db.oneOrNone(
                'select * from rides where rider_id=$1 and status not in ($2, $3, $4) ' +
                'order by created_at desc limit 1',
                [userId, 'COMPLETED', 'CANCELED', 'REQUESTED']
            );
        }
        return db.oneOrNone(
            'select * from rides where driver_id=$1 and status not in ($2, $3) ' +
            'order by created_at desc limit 1',
            [userId, 'COMPLETED', 'CANCELED']
        );
    }

    async create( { riderId, pickup, dropoff, quote }: any) {
       const id = crypto.randomUUID?.() || (await import('uuid')).v4();
       const row = await db.one(
           `insert into rides(
            id,rider_id,pickup,dropoff,status,price_quote,
            surge_multiplier,created_at,updated_at
        )
        values(
            $1,
            $2,
            ST_SetSRID(ST_MakePoint($3, $4), 4326),
            ST_SetSRID(ST_MakePoint($5, $6), 4326),
            $7,
            $8,
            $9,
            now(),
            now()
        )
        returning *`,
        [
            id,
            riderId,
            pickup.lng,
            pickup.lat,
            dropoff.lng,
            dropoff.lat,
            'DISPATCHING',
            quote.total.amount,
            quote.surgeMultiplier
        ]
    );
    return row;
  }

    /**
     * Computes a fare from route distance and time.
     *
     * Uses a flat base fare plus distance and time components and a surge multiplier, then returns
     * a fare breakdown and an expiry time.
     *
     * @param route Object with `distanceMeters` in meters and `durationSec` in seconds.
     * @param _pickup Unused pickup location, reserved for future zoned pricing.
     * @param _dropoff Unused dropoff location, reserved for future zoned pricing.
     * @param currency Three-letter ISO currency code, defaulting to "USD".
     * @returns Fare breakdown in minor units (for example, cents), including base, distance, time,
     *     `surgeMultiplier`, total, currency, and expiry timestamp.
     */
    computePrice(route: any, _pickup: any, _dropoff: any, currency = 'USD') {
        const base = 250;
        const perKm = 120;
        const perMin = 30;
        const surge = 1.0;
        const distanceKm = route.distanceMeters / 1000;
        const total =
            Math.round((base + perKm * distanceKm + perMin * (route.durationSec / 60)) * surge);
        const expiresAt = new Date(Date.now() + 120000).toISOString();
        return {
            base: { amount: base, currency },
            distance: { amount: Math.round(perKm * distanceKm), currency },
            time: { amount: Math.round(perMin * (route.durationSec / 60)), currency },
            surgeMultiplier: surge,
            total: { amount: total, currency },
            currency, expiresAt
        };
    }

    async cancel(rideId: string, userId: string, reason?: string) {
        const res = await db.result(
            `update rides
            set status=$1,
            updated_at=now()
            where id=$2 and rider_id=$3 and status in ($4, $5, $6)`,
            ['CANCELED', rideId, userId, 'REQUESTED', 'DISPATCHING', 'DRIVER_ACCEPTED']
        );
        return res.rowCount > 0;
    }

    async updateStatus(rideId: string, status: string, actorId: string) {
        const r = await db.result(
            'update rides set status=$1, updated_at=now() where id=$2',
            [status, rideId]
        );
        return r.rowCount > 0;
    }

    async complete(rideId: string, meterJSON: any) {
        await db.none(
            'update rides set status=$1, updated_at=now() where id=$2',
            ['COMPLETED', rideId]
        );
        return this.getById(rideId);
    }

    async goOnline(_driverId: string) {
        return true;
    }

    async goOffline(_driverId: string) {
        return true;
    }

    async nearbyDrivers(_pickup: any, _radiusMeters: number, _limit: number) {
        return [];
    }

    /**
     * Attempts to atomically assign a ride to a driver.
     *
     * Uses Redis and Lua (or cluster helpers) as a CAS layer to ensure the driver is still
     * available, then verifies the stored offer and updates the ride inside a DB transaction. On
     * failure, releases the driver back to the pool.
     */
    async tryAssignRide(
        rideId: string,
        driverId: string,
        offerId: string,
        redis: any,
        nats: any,
        lua: any,
        cfg: any
    ) {
        const now = Date.now();
        let okCas = false;
        if (cfg?.clusterMode) {
            const {clusterAssignAndEvict} = await import('../../shared/cluster-keys/index.js');
            okCas = await clusterAssignAndEvict(redis, lua, driverId, cfg.H3_RES, now);
        } else {
            okCas = await lua.assignAndEvict(driverId, now);
        }
        if (!okCas) return false;

        const result = await db.tx(async t => {
            const ride = await t.one('select * from rides where id=$1 for update', [rideId]);
            if (ride.status !== 'DISPATCHING') throw new Error('Ride not dispatching');
            const storedOffer = await redis.hget(`dispatch:offer:${rideId}`, driverId);
            if (!storedOffer || storedOffer !== offerId) throw new Error('Invalid offer');
            await t.none('update rides set driver_id=$1, status=$2, updated_at=now() where id=$3',
                [driverId, 'DRIVER_ACCEPTED', rideId]);
        }).catch(async () => {
            // Releases the driver back into the matching pool if anything fails
            if (cfg?.clusterMode) {
                const {clusterReleaseToCell} = await import('../../shared/cluster-keys/index.js');
                await clusterReleaseToCell(redis, lua, driverId, cfg.H3_RES, Date.now());
            } else {
                await lua.releaseToCell(driverId, Date.now());
            }
            return false;
        });

        if (result === false) return false;
        await nats.publish(`ride.updates.${rideId}`, new TextEncoder().encode(JSON.stringify({})));
        return true;
    }
}
