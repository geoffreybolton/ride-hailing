import React, { useEffect, useRef, useState } from 'react';
import MapView, {
    Marker,
    Polyline,
    PROVIDER_GOOGLE,
    LatLng as MapsLatLng,
    Region,
} from 'react-native-maps';
import { View, StyleSheet, Platform } from 'react-native';

export type LatLng = { lat: number; lng: number };

export type MapProps = {
    me?: LatLng | null;
    pickup?: LatLng | null;
    dropoff?: LatLng | null;
    path?: LatLng[] | null;
    onPress?: (coord: LatLng) => void;
};

const DEFAULT_REGION: Region = {
    latitude: 37.7749,
    longitude: -122.4194,
    latitudeDelta: 0.05,
    longitudeDelta: 0.05,
};

// Convert our LatLng type to react-native-maps coordinates
const toMaps = ({ lat, lng }: LatLng): MapsLatLng => ({ latitude: lat, longitude: lng });


/**
 * Generic map widget for the driver app.
 *
 * Can show the driver position (`me`), pickup and dropoff markers, and an optional polyline path.
 * When a target changes, the camera recenters.
 */
export function Map({ me, pickup, dropoff, path = null, onPress }: MapProps) {
    const ref = useRef<MapView>(null);
    const [region, setRegion] = useState<Region>(DEFAULT_REGION);

    // Keeps the camera on the best-known target (me, then pickup, then dropoff)
    useEffect(() => {
        const target = me ?? pickup ?? dropoff;
        if (!target) return;

        const next: Region = {
            latitude: target.lat,
            longitude: target.lng,
            latitudeDelta: region.latitudeDelta ?? DEFAULT_REGION.latitudeDelta,
            longitudeDelta: region.longitudeDelta ?? DEFAULT_REGION.longitudeDelta,
        };

        ref.current?.animateToRegion(next, 500);
        setRegion(next);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [me?.lat, me?.lng, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

    // Prefer a full path if provided. Otherwise draw a simple line from pickup to dropoff
    let polyline: MapsLatLng[] = [];
    if (path && path.length) {
        polyline = path.map((p) => ({ latitude: p.lat, longitude: p.lng }));
    } else if (pickup && dropoff) {
        polyline = [toMaps(pickup), toMaps(dropoff)];
    }

    return (
        <View style={styles.container}>
            <MapView
                ref={ref}
                {...(Platform.OS === 'android' ? { provider: PROVIDER_GOOGLE } as const : {})}
                style={StyleSheet.absoluteFill}
                initialRegion={region}
                onPress={(e) =>
                    onPress?.({
                        lat: e.nativeEvent.coordinate.latitude,
                        lng: e.nativeEvent.coordinate.longitude,
                    })
                }
            >
                {me && (
                    <Marker coordinate={toMaps(me)} anchor={{ x: 0.5, y: 0.5 }}>
                        <View style={styles.meOuter}>
                            <View style={styles.meInner}>
                                <View style={styles.meArrow} />
                            </View>
                        </View>
                    </Marker>
                )}
                {pickup && <Marker coordinate={toMaps(pickup)} pinColor="green" title="Pickup" />}
                {dropoff && <Marker coordinate={toMaps(dropoff)} pinColor="red" title="Dropoff" />}
                {polyline.length >= 2 && (
                    <Polyline
                        coordinates={polyline}
                        strokeWidth={6}
                        strokeColor="#3A53BE"
                        lineCap="round"
                        lineJoin="round"
                    />
                )}
            </MapView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#fff' },
    meOuter: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: 'rgba(58,83,190,0.2)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    meInner: {
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: '#3A53BE',
        borderWidth: 2,
        borderColor: '#ffffff',
        justifyContent: 'center',
        alignItems: 'center',
    },
    meArrow: {
        width: 0,
        height: 0,
        borderLeftWidth: 4,
        borderRightWidth: 4,
        borderBottomWidth: 8,
        borderLeftColor: 'transparent',
        borderRightColor: 'transparent',
        borderBottomColor: '#ffffff',
        transform: [{ translateY: -1 }],
    },
});
