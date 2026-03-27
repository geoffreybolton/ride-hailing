import React, { useEffect, useState } from 'react';
import { View, Button, Platform, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import { Map } from '../../../mobile-shared/components/Map';
import { startBackgroundLocation, stopBackgroundLocation } from '../../../mobile-shared/background';
import type { Endpoints } from '../../../mobile-shared/apollo';
import { useQuery, useSubscription, useMutation } from '@apollo/client';
import {
  Q_MOBILE_CONFIG,
  SUB_CONFIG,
  MUT_GO_ONLINE,
  MUT_GO_OFFLINE
} from '../../../mobile-shared/graph';

/**
 * Driver map screen.
 *
 * Shows the driver's current location on the map. Toggling online/offline starts or stops
 * background location updates and notifies the backend.
 */
export default function DriverMapScreen({ userId, endpoints }: {
  userId: string,
  endpoints: Endpoints
}) {
  // Last known foreground position of the driver; used to center the map
  const [me, setMe] = useState<{lat:number;lng:number}|null>(null);
  const [online, setOnline] = useState(false);

  // Config controls how we report location (intervals, accuracy, etc.)
  const { data: cfgData } = useQuery(Q_MOBILE_CONFIG, { variables: { role: 'DRIVER' as any } });

  // If the location profile changes while we're online, restart background tracking
  useSubscription(SUB_CONFIG, {
    onData: ({data}) => {
      if (online) restart(true, data.data.mobileConfigUpdated.location);
    }
  });

  const [goOnline] = useMutation(MUT_GO_ONLINE);
  const [goOffline] = useMutation(MUT_GO_OFFLINE);

  useEffect(() => {
    // On mount: ask for foreground location and center the map on the driver
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      try {
        const loc = await Location.getCurrentPositionAsync({});
        setMe({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      } catch {
        // Ignore failures and let the map render without a "me" position
      }
    })();
  }, []);

  // Restart background tracking with the current (or overridden) location profile
  async function restart(inTrip = false, profileOverride?: any) {
    await stopBackgroundLocation();
    await startBackgroundLocation(
        userId,
        endpoints,
        inTrip,
        profileOverride ?? cfgData?.mobileConfig?.location
    );
  }

  // Toggles online status: manages permissions, backend state, and background tracking
  async function toggleOnline() {
    if (!online) {
      if (Platform.OS === 'android') {
        try { await Location.requestBackgroundPermissionsAsync(); }
        catch {
          // If this fails, we still go online and OS decides if the backend sees updates
        }
      }
      await goOnline({ variables: { idempotencyKey: `go-online-${Date.now()}` } });
      await restart(false);
    } else {
      await goOffline({ variables: { idempotencyKey: `go-offline-${Date.now()}` } });
      await stopBackgroundLocation();
    }
    setOnline(!online);
  }

  return (
      <View style={styles.root}>
        <Map me={me || undefined} />
        <View style={styles.overlay}>
          <Button
              title={online ? 'Go Offline' : 'Go Online'}
              onPress={toggleOnline}
              color="#3A53BE"
          />
        </View>
      </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: {
    position: 'absolute' as const,
    bottom: 20,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(255,255,255,0.9)',
    padding: 12,
    borderRadius: 12,
  },
  title: {
    fontWeight: '700' as const,
    marginBottom: 6,
  },
});
