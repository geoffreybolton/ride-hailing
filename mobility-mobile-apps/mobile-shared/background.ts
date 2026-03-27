import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Endpoints } from './apollo';

export const TASK = 'driver-location-task';

/**
 * Flushes queued location events for a driver to the ingest endpoint. On failure, keeps the unsent
 * tail of the batch for a later retry.
 */
async function flushQueue(driverId: string, endpoints: Endpoints) {
  const key = `q:${driverId}`;
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return;
  const batch = JSON.parse(raw) as Array<any>;
  for (const ev of batch) {
    try {
      const res = await fetch(`${endpoints.ingest}/ingest/location`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Driver-Id': driverId,
          ...(endpoints.shardTicket
              ? { 'X-Edge-Ticket': endpoints.shardTicket }
              : {})
        },
        body: JSON.stringify(ev)
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      await AsyncStorage.setItem(key, JSON.stringify(batch.slice(batch.indexOf(ev))));
      return;
    }
  }
  await AsyncStorage.removeItem(key);
}

/**
 * Appends a location event to the driver's local queue in AsyncStorage and trims the queue to a
 * bounded size by dropping the oldest entries once the limit is reached.
 *
 * @param driverId Identifier used to build the queue key (`q:<driverId>`).
 * @param ev Location event payload as produced by the background location task.
 */
async function enqueue(driverId: string, ev: any) {
  const key = `q:${driverId}`;
  const arr = JSON.parse((await AsyncStorage.getItem(key)) || '[]');
  arr.push(ev);
  if (arr.length > 200) arr.splice(0, arr.length - 200);
  await AsyncStorage.setItem(key, JSON.stringify(arr));
}

type Profile = {
  /** Target sampling rate while in a trip (Hz). */
  inTripHz: number;
  /** Target sampling rate while idle (Hz). */
  idleHz: number;
  /** Minimum distance between samples (meters). */
  minDistanceMeters: number;
  /** Whether to request high-accuracy GPS when active. */
  highAccuracy: boolean;
};

// Current driver context used by the background location task handler
let cached: {
  driverId: string;
  endpoints: Endpoints;
  profile: Profile;
  inTrip: boolean;
} | null = null;

TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error) return;
  if (!cached) return;
  const { locations } = data as Location.LocationTaskParams;
  for (const l of locations) {
    const ev = {
      lat: l.coords.latitude,
      lng: l.coords.longitude,
      speed: l.coords.speed ?? 0,
      heading: l.coords.heading ?? 0,
      ts: Date.now()
    };
    try {
      const res = await fetch(`${cached.endpoints.ingest}/ingest/location`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Driver-Id': cached.driverId,
          ...(cached.endpoints.shardTicket
              ? {'X-Edge-Ticket': cached.endpoints.shardTicket}
              : {})
        },
        body: JSON.stringify(ev)
      });
      // If ingest fails, fall back to queueing the event locally
      if (!res.ok) await enqueue(cached.driverId, ev);
    } catch {
      await enqueue(cached.driverId, ev);
    }
  }
  await flushQueue(cached.driverId, cached.endpoints);
});

/**
 * Starts background location updates for a driver.
 *
 * Chooses sampling frequency based on whether the driver is in a trip and the provided profile,
 * then configures the Expo location task.
 *
 * @param driverId Logical driver identifier used in the X-Driver-Id header.
 * @param endpoints Backend endpoints used to send location to the ingest service.
 * @param inTrip Whether the driver is currently on an active trip. This controls sampling rate and
 *     distance thresholds.
 * @param profile Optional sampling profile override. Frequencies are in Hz and `minDistanceMeters`
 *     is in meters. If omitted, a default profile is used.
 * @throws Error If background location permissions are denied.
 */
export async function startBackgroundLocation(
    driverId: string,
    endpoints: Endpoints,
    inTrip: boolean,
    profile?: Profile
) {
  const { status } = await Location.requestBackgroundPermissionsAsync();
  if (status !== 'granted') throw new Error('Location permission denied');
  const hz = inTrip ? (profile?.inTripHz ?? 1.0) : (profile?.idleHz ?? 0.2);
  const interval = Math.max(1000 / hz, 1000);
  const distanceInterval = profile?.minDistanceMeters ?? (inTrip ? 25 : 50);
  cached = {
    driverId,
    endpoints,
    profile: profile || {inTripHz: 1.0, idleHz: 0.2, minDistanceMeters: 25, highAccuracy: inTrip},
    inTrip
  };
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: (profile?.highAccuracy ?? inTrip)
        ? Location.Accuracy.High
        : Location.Accuracy.Balanced,
    timeInterval: interval,
    distanceInterval,
    showsBackgroundLocationIndicator: true,
    pausesUpdatesAutomatically: !inTrip,
    foregroundService: { notificationTitle: 'Driver mode', notificationBody: 'Sharing location' }
  });
}

/**
 * Stops background location tracking and clears the cached context.
 */
export async function stopBackgroundLocation() {
  const is = await Location.hasStartedLocationUpdatesAsync(TASK);
  if (is) await Location.stopLocationUpdatesAsync(TASK);
  cached = null;
}
