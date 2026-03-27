import pgPromise from 'pg-promise';

const pgp = pgPromise();
const db = pgp(process.env.PG_URL!);

/**
 * Data access for users, mobile device tokens, and mobile config entries.
 */
export class UserRepo {
    async getById(id: string) {
        return db.oneOrNone('select * from users where id=$1', [id]);
    }

    // Placeholder for future vehicle updates (make, model, plate, etc.)
    async updateVehicle(_userId: string, _args: any) {
        return true;
    }

    /**
     * Registers or refreshes a device token for push notifications.
     *
     * If the token already exists for this user, bumps `last_seen_at`, updates the app version, and
     * clears any disabled flag.
     */
    async upsertDeviceToken(userId: string, token: string, platform: string, appVersion?: string) {
        await db.none(
            `INSERT INTO device_tokens(id, user_id, token, platform, app_version)
            VALUES (gen_random_uuid(), $1, $2, $3, $4)
            ON CONFLICT (user_id, token) DO UPDATE
            SET last_seen_at=now(), app_version=$4, disabled_at=NULL`,
            [userId, token, platform, appVersion]
        );
    }

    /**
     * Soft disables a device token so it no longer receives push notifications.
     */
    async disableDeviceToken(userId: string, token: string) {
        await db.none(`UPDATE device_tokens SET disabled_at=now() WHERE user_id=$1 AND token=$2`,
            [userId, token]
        );
    }

    /**
     * Fetches a JSON-valued mobile config entry by key.
     */
    async getConfig(key: string) {
        const row = await db.one('SELECT value_json FROM mobile_config WHERE key=$1', [key]);
        return row.value_json;
    }


    /**
     * Upserts a JSON-valued mobile config entry.
     */
    async setConfig(key: string, value: any) {
        await db.none(
            `INSERT INTO mobile_config(key, value_json) VALUES ($1, $2)
            ON CONFLICT (key) DO UPDATE SET value_json=$2, updated_at=now()`,
            [key, value]
        );
    }
}
