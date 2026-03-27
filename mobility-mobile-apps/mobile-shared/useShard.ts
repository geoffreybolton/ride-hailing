import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { staticConfig } from './config';
import { encode as btoa } from 'base-64';

export type Endpoints = {
  graphqlHttp: string;
  graphqlWs: string;
  ingest: string;
  /** Optional ticket the backend uses to route the request to a shard. */
  shardTicket?: string;
};

/**
 * Fetches region-specific endpoints from the shard router using the given coordinates. Falls back
 * to static defaults if anything goes wrong.
 */
export async function fetchShard(lat: number, lng: number): Promise<Endpoints> {
  try {
    const url = `${staticConfig.defaultEndpoints.shardRouter}/assign?lat=${lat}&lng=${lng}`;
    const res = await fetch(url);
    const j = await res.json();
    // Encodes the assignment as a base64 ticket so the backend can rebuild routing context later
    let ticketB64: string | undefined;
    try { ticketB64 = btoa(JSON.stringify(j)); } catch {}
    return { ...j.endpoints, shardTicket: ticketB64 };
  } catch {
    return staticConfig.defaultEndpoints;
  }
}

/**
 * Hook that picks the best endpoints for this device. It uses geolocation to ask the shard router
 * which region to hit and falls back to static defaults if permissions are denied or the call
 * fails.
 */
export function useShardBootstrap() {
  const [endpoints, setEndpoints] = useState<Endpoints>(staticConfig.defaultEndpoints);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') { setLoading(false); return; }
        const loc = await Location.getCurrentPositionAsync({});
        const ep = await fetchShard(loc.coords.latitude, loc.coords.longitude);
        setEndpoints(ep);
      } finally { setLoading(false); }
    })();
  }, []);
  return { endpoints, loading };
}
