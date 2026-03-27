import fetch from 'node-fetch';

/**
 * Thin client for a Valhalla routing server.
 *
 * Supports ETA matrix queries from drivers to a pickup point and single route summaries.
 */
export class ValhallaClient {
    /**
     * @param {string} base Base URL of the Valhalla server, such as "http://valhalla:8002".
     */
    constructor(base) {
        /** @type {string} */
        this.base = base;
    }

    /**
     * Computes ETAs from a list of drivers to a single pickup point.
     *
     * @param {{lat: number, lng: number}[]} drivers Driver locations in degrees.
     * @param {{lat: number, lng: number}} pickup Pickup location in degrees.
     * @returns {Promise<(number[] & { __elapsedMs?: number })>} Promise that resolves to an array
     *     of ETAs in seconds, one per driver. Drivers with no valid ETA are reported as `-1.` The
     *     array also carries an optional `__elapsedMs` property with the call duration in
     *     milliseconds.
     * @throws {Error} If Valhalla returns a non-2xx response or an invalid payload.
     */
    async matrixEtas(drivers, pickup) {
        const payload = {
            sources: drivers.map(d => ({ lat: d.lat, lon: d.lng })),
            targets: [{ lat: pickup.lat, lon: pickup.lng }],
            costing: 'auto'
        };
        const url =
            `${this.base}/sources_to_targets?json=${encodeURIComponent(JSON.stringify(payload))}`;
        const t0 = Date.now();
        const res = await fetch(url);
        if (!res.ok) throw new Error(`valhalla ${res.status}`);
        const j = await res.json();
        const mat = j?.sources_to_targets;
        const out = drivers.map((_, i) => {
            const cell = mat?.[i]?.[0];
            const sec = cell?.time !== undefined ? Math.round(cell.time) : -1;
            return sec;
        });
        out.__elapsedMs = Date.now() - t0;
        return out;
    }

    /**
     * Requests a routed path between pickup and dropoff locations.
     *
     * Returns distance in meters, duration in seconds, and the encoded polyline.
     */
    async route(pickup, dropoff) {
        const payload = {
            locations: [{ lat: pickup.lat, lon: pickup.lng }, {
                lat: dropoff.lat,
                lon: dropoff.lng
            }], costing: 'auto', directions_options: { units: 'kilometers' }
        };
        const url = `${this.base}/route?json=${encodeURIComponent(JSON.stringify(payload))}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`valhalla ${res.status}`);
        const j = await res.json();
        const leg = j?.trip?.legs?.[0]?.summary;
        if (!leg) throw new Error('valhalla route missing leg');
        return {
            distanceMeters: Math.round(leg.length * 1000),
            durationSec: Math.round(leg.time),
            polyline: j?.trip?.legs?.[0]?.shape
        };
    }
}
