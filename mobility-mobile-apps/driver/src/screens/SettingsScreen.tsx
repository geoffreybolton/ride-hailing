import React from 'react';
import { View, Text, ViewStyle, TextStyle } from 'react-native';
import type { Endpoints } from '../../../mobile-shared/apollo';

const root: ViewStyle = { flex: 1, padding: 16 };
// Use the `gap` prop for spacing and cast to satisfy React Native's style typing
const gap8 = ({ gap: 8 } as unknown) as ViewStyle;
const heading: TextStyle = { fontSize: 18, fontWeight: '700' as const };

/**
 * Settings screen showing the current user and configured endpoints.
 */
export default function SettingsScreen({ userId, endpoints }: {
    userId: string,
    endpoints: Endpoints
}) {
    return (
        <View style={[root, gap8]}>
            <Text style={heading}>Settings</Text>
            <Text>User: {userId}</Text>
            <Text>GraphQL: {endpoints.graphqlHttp}</Text>
            <Text>WS: {endpoints.graphqlWs}</Text>
            <Text>Ingest: {endpoints.ingest}</Text>
        </View>
    );
}
