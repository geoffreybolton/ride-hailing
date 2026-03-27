import React, { useState } from 'react';
import { View, Text, Button, StyleSheet } from 'react-native';
import { Map } from '../../../mobile-shared/components/Map';
import { SearchAutocomplete } from '../../../mobile-shared/ui/SearchAutocomplete';
import { useMutation, useQuery } from '@apollo/client';
import { Q_PRICE, MUT_REQUEST } from '../../../mobile-shared/graph';
import type { Endpoints } from '../../../mobile-shared/apollo';

function randomKey(){ return Math.random().toString(36).slice(2); }

/**
 * Rider planning screen.
 *
 * Lets the rider choose pickup and dropoff via autocomplete and send a ride request once both
 * points are set.
 */
export default function PlanScreen({ userId, endpoints }: {
    userId: string,
    endpoints: Endpoints
}) {
    void userId; void endpoints;

    const [pickup, setPickup] = useState<{lat:number;lng:number}|null>(null);
    const [dropoff, setDropoff] = useState<{lat:number;lng:number}|null>(null);

    // const { data: price } = useQuery(Q_PRICE, {
    //     variables: { pickup, dropoff },
    //     skip: !(pickup && dropoff)
    // });
    const [requestRide] = useMutation(MUT_REQUEST);

    // Sends a ride request once both endpoints are selected
    async function onRequest() {
        if (!pickup || !dropoff) return;
        await requestRide({
            variables: {
                input: {
                    pickup,
                    dropoff,
                    idempotencyKey: randomKey(),
                    maxWaitSec: 600,
                    currency: 'USD'
                }
            }
        });
    }

    return (
        <View style={styles.container}>
            <Map pickup={pickup || undefined} dropoff={dropoff || undefined} />

            <View style={styles.topOverlay}>
                <View style={styles.inputSpacing}>
                    <SearchAutocomplete
                        placeholder="Pickup address"
                        onPick={(p)=> setPickup({ lat: p.lat, lng: p.lng })}
                    />
                </View>
                <View>
                    <SearchAutocomplete
                        placeholder="Dropoff address"
                        onPick={(p)=> setDropoff({ lat: p.lat, lng: p.lng })}
                    />
                </View>
            </View>

            <View style={styles.bottomOverlay}>
                {/*
                <Text style={styles.title}>Plan your ride</Text>
                <Text>
                    {price?.priceQuote?.amount != null
                        ? `Estimate: $${(price.priceQuote.amount / 100).toFixed(2)} ${
                            price.priceQuote.currency ?? ''
                          }`
                        : 'Estimate: -'}
                </Text>
                */}
                <Button title="Request Ride"
                        onPress={onRequest}
                        color="#3A53BE"
                        disabled={!(pickup && dropoff)}
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    topOverlay: {
        position: 'absolute',
        top: 20,
        left: 20,
        right: 20,
    },
    inputSpacing: { marginBottom: 8 },
    bottomOverlay: {
        position: 'absolute',
        bottom: 20,
        left: 20,
        right: 20,
        backgroundColor: 'rgba(255,255,255,0.95)',
        padding: 12,
        borderRadius: 12,
    },
    title: { fontWeight: '700', marginBottom: 6 },
});
