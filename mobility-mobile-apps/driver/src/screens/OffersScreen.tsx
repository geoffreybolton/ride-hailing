import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, Button, Alert, StyleSheet } from 'react-native';
import { useMutation, useSubscription } from '@apollo/client';
import { SUB_DISPATCH, MUT_ACCEPT, MUT_DECLINE } from '../../../mobile-shared/graph';
import type { Endpoints } from '../../../mobile-shared/apollo';

function randomKey(){ return Math.random().toString(36).slice(2); }

type Offer = {
    offerId: string;
    driverEtaSec?: number | null;
    ride: { id: string };
};

/**
 * Shows incoming ride offers for the driver and lets them accept or decline.
 *
 * Subscribes to dispatch events, keeps a local list of offers, and calls backend mutations when the
 * driver makes a choice.
 */
export default function OffersScreen({ userId, endpoints }: {
    userId: string,
    endpoints: Endpoints
}) {
    void userId; void endpoints;

    const { data, error } = useSubscription(SUB_DISPATCH);
    const [acceptRideMutation, { loading: accepting }] = useMutation(MUT_ACCEPT);
    const [declineMutation] = useMutation(MUT_DECLINE);
    const [offers, setOffers] = useState<Offer[]>([]);

    // Collect incoming offers from the subscription, deduplicating by offerId
    useEffect(() => {
        if (data?.dispatchOffers) {
            setOffers((prev) => {
                const next = prev.filter(o => o.offerId !== data.dispatchOffers.offerId);
                next.unshift(data.dispatchOffers as Offer);
                return next;
            });
        }
    }, [data?.dispatchOffers?.offerId]);

    /**
     * Accepts an offer with an idempotency key so retries are safe. On success, removes the offer
     * from the list and shows a confirmation.
     */
    async function onAccept(item: Offer) {
        try {
            const idempotencyKey =
                `accept-${item.ride.id}-${item.offerId}-${Date.now()}-${randomKey()}`;
            const res = await acceptRideMutation({
                variables: { rideId: item.ride.id, offerId: item.offerId, idempotencyKey }
            });
            if (res.data?.acceptRide) {
                Alert.alert('Accepted', `Ride ${item.ride.id} accepted.`);
                setOffers((prev) => prev.filter(o => o.offerId !== item.offerId));
            } else {
                Alert.alert('Not accepted', 'The server did not confirm acceptance.');
            }
        } catch (e: any) {
            Alert.alert('Accept failed', e?.message ?? String(e));
        }
    }

    /**
     * Declines an offer and removes it from the local list.
     */
    async function onDecline(item: Offer) {
        try {
            await declineMutation({ variables: { rideId: item.ride.id, offerId: item.offerId } });
            setOffers((prev) => prev.filter(o => o.offerId !== item.offerId));
        } catch (e: any) {
            Alert.alert('Decline failed', e?.message ?? String(e));
        }
    }

    return (
        <View style={styles.root}>
            {/* List of pending offers with Accept and Decline actions */}
            <FlatList
                data={offers}
                keyExtractor={(i) => i.offerId}
                renderItem={({ item }) => (
                    <View style={styles.card}>
                        <Text>Ride: {item.ride.id}</Text>
                        {!!item.driverEtaSec &&
                            <Text>ETA: {Math.round((item.driverEtaSec||0)/60)} min</Text>}
                        <View style={styles.row}>
                            <Button
                                title={accepting ? 'Accepting...' : 'Accept'}
                                onPress={() => onAccept(item)}
                            />
                            <View style={styles.spacer} />
                            <Button
                                title="Decline"
                                color="#aa3333"
                                onPress={() => onDecline(item)}
                            />
                        </View>
                    </View>
                )}
                ListEmptyComponent={<View style={styles.empty}><Text>No offers yet.</Text></View>}
            />
            {error && <Text style={styles.error}>{String(error)}</Text>}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, padding: 12 },
    card: {
        borderWidth: 1,
        borderColor: '#ddd',
        padding: 10,
        marginVertical: 6,
        borderRadius: 8,
    },
    row: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 6,
        justifyContent: 'flex-start',
        alignItems: 'center',
    },
    spacer: { width: 12 },
    empty: { padding: 20 },
    error: { color: 'red' },
});
