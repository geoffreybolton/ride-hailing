import fetch from 'node-fetch';

/**
 * Computes Haversine great-circle distance in meters between two `{lat, lng}` points. Used as a
 * fallback when the routing service fails.
 */
function haversineMeters(a: any, b: any) {
    const R = 6371000;
    const toRad = (x: number) => x * Math.PI / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lng - a.lng);
    const lat1 = toRad(a.lat), lat2 = toRad(b.lat);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Minimal client for an OSRM- or Valhalla-style routing service.
 *
 * Attempts to fetch a routed distance and time between pickup and dropoff. If the service is
 * unavailable or returns no summary, falls back to a straight-line distance with a rough duration
 * estimate.
 */
export class OsrmClient {
    constructor(private base: string) {
    }

    async route(pickup: any, dropoff: any) {
        try {
            const payload = {
                locations: [{lat: pickup.lat, lon: pickup.lng}, {
                    lat: dropoff.lat,
                    lon: dropoff.lng
                }], costing: "auto"
            };
            const url = `${this.base}/route?json=${encodeURIComponent(JSON.stringify(payload))}`;
            const res = await fetch(url);
            const j = await res.json();
            const summary = j?.trip?.legs?.[0]?.summary;
            if (summary) return {
                distanceMeters: Math.round(summary.length * 1000),
                durationSec: Math.round(summary.time)
            };
        } catch {
            // Falls through to the Haversine fallback below
        }
        const d = haversineMeters(pickup, dropoff);
        // Assumes an average speed of about 40 km/h for a rough ETA
        return {distanceMeters: Math.round(d), durationSec: Math.round(d / (40_000 / 3600))};
    }
}
