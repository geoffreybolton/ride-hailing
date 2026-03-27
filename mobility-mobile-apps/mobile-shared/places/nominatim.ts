export type Place = {
  /** Normalized Nominatim place identifier as a string. */
  id: string;
  /** Short label for UI, usually the first part of `display_name`. */
  name: string;
  lat: number;
  lng: number;
  /** Full display label from Nominatim. */
  display: string;
};

const BASE = 'https://nominatim.openstreetmap.org';

/**
 * Searches Nominatim for places matching a free-text query and normalizes the response into `Place`
 * objects.
 */
export async function searchPlaces(query: string, limit = 8): Promise<Place[]> {
  const url =
      `${BASE}/search?format=json&q=${encodeURIComponent(query)}&addressdetails=1&limit=${limit}`;
  const res = await fetch(url, {
    headers: {
      'accept': 'application/json',
      'User-Agent': 'MobilityRN/1.0 (demo)'
    }
  });
  const arr = await res.json();
  return (arr || []).map((x: any) => ({
    id: String(x.place_id),
    // Use the first comma-separated part as a short name, like "11" from "11, Main St, City"
    name: x.display_name?.split(',')?.[0] || x.display_name,
    lat: Number(x.lat), lng: Number(x.lon),
    display: x.display_name
  }));
}

/**
 * Reverse-geocodes coordinates via Nominatim and returns a single `Place`, or `null` if no result
 * is available.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<Place | null> {
  const url = `${BASE}/reverse?format=json&lat=${lat}&lon=${lng}`;
  const res = await fetch(url, {
    headers: {
      'accept': 'application/json',
      'User-Agent': 'MobilityRN/1.0 (demo)'
    }
  });
  const j = await res.json();
  if (!j) return null;
  return {
    id: String(j.place_id || `${lat},${lng}`),
    name: j.name || j.display_name,
    lat,
    lng,
    display: j.display_name || ''
  };
}
