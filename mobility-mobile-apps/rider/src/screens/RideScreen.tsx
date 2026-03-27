import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, Button, StyleSheet } from 'react-native';
import { useSubscription, useMutation, useQuery, gql } from '@apollo/client';
import { SUB_RIDE, MUT_CANCEL, MUT_CHAT, SUB_CHAT } from '../../../mobile-shared/graph';
import type { Endpoints } from '../../../mobile-shared/apollo';

function randomKey(){ return Math.random().toString(36).slice(2); }

type Props = {
    userId: string;
    endpoints: Endpoints;
    onRideStatusChange?: (status: string | null) => void;
};

const Q_RIDE = gql`
  query Ride($id: ID!) {
    ride(id: $id) {
      id
      status
    }
  }
`;

/**
 * Rider current ride screen.
 *
 * Lets the rider look up a ride by ID, watch live status updates, cancel the ride, and send and
 * receive chat messages.
 */
export default function RideScreen({ userId, endpoints, onRideStatusChange }: Props) {
    void userId; void endpoints;

    const [rideId, setRideId] = useState<string>('');
    const [chatBody, setChatBody] = useState('');

    const { data: rideUpd } = useSubscription(SUB_RIDE, { variables: { rideId }, skip: !rideId });
    const { data: chatData } = useSubscription(SUB_CHAT, { variables: { rideId }, skip: !rideId });

    const { data: rideQuery } = useQuery(Q_RIDE, { variables: { id: rideId }, skip: !rideId });

    const [cancel] = useMutation(MUT_CANCEL);
    const [sendChat] = useMutation(MUT_CHAT);

    // Uses live subscription status when available and falls back to the initial query result
    useEffect(() => {
        if (!onRideStatusChange) return;
        const status =
            rideUpd?.rideUpdates?.status ??
            rideQuery?.ride?.status ??
            null;
        onRideStatusChange(status);
    }, [rideUpd, rideQuery, onRideStatusChange]);

    async function onCancel(){
        if (!rideId) return;
        await cancel({ variables: { rideId, idempotencyKey: randomKey() } });
    }
    async function onSend(){
        if (!rideId || !chatBody) return;
        await sendChat({ variables: { rideId, body: chatBody } });
        setChatBody('');
    }

    return (
        <View style={styles.container}>
            <Text style={styles.heading}>Ride</Text>

            <TextInput
                placeholder="Ride ID (for demonstration)"
                value={rideId}
                onChangeText={(t) => setRideId(t.trim())}
                style={[styles.input, styles.mt10]}
            />

            <Text style={styles.mt10}>
                Status: {rideUpd?.rideUpdates?.status || rideQuery?.ride?.status || '—'}
            </Text>

            <View style={styles.mt10}>
                <Button title="Cancel ride" color="#aa3333" onPress={onCancel} disabled={!rideId} />
            </View>

            <View style={[styles.row, styles.mt8]}>
                <TextInput
                    placeholder="Message..."
                    value={chatBody}
                    onChangeText={setChatBody}
                    style={[styles.input, styles.flex1]}
                />
                <View style={styles.spacer} />
                <Button title="Send" onPress={onSend} color="#3A53BE" />
            </View>

            {!!chatData?.chat?.body &&
                <Text style={styles.mt10}>Last message: {chatData.chat.body}</Text>
            }
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16 },
    heading: { fontSize: 18, fontWeight: '700' },
    input: { borderWidth: 1, borderColor: '#ccc', padding: 8, borderRadius: 6 },
    row: { flexDirection: 'row' },
    flex1: { flex: 1 },
    spacer: { width: 8 },
    mt8: { marginTop: 8 },
    mt10: { marginTop: 10 },
});
