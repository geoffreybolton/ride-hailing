import 'react-native-gesture-handler';
import React, { useMemo, useState } from 'react';
import { SafeAreaView, View, Text, TextInput, Button } from 'react-native';
import { ApolloProvider } from '@apollo/client';
import { makeApollo } from '../mobile-shared/apollo';
import { useShardBootstrap } from '../mobile-shared/useShard';
import RootNav from './src/navigation/RootNav';

/**
 * Driver app root.
 *
 * Initializes the shard config, creates an Apollo client for the chosen driver, and shows a
 * sign-in gate before rendering the main navigation.
 */
export default function App() {
  const [userId, setUserId] = useState('driver-1');
  const [signedIn, setSignedIn] = useState(false);
  const { endpoints } = useShardBootstrap();
  // Recreates the Apollo client when endpoints or userId change
  const client = useMemo(() => makeApollo(endpoints, userId), [endpoints, userId]);

  return (
    <ApolloProvider client={client}>
      <SafeAreaView style={{ flex:1 }}>
        {!signedIn ? (
          // Sign-in screen where the driver picks an ID
          <View style={{ padding: 16, gap: 12 }}>
            <Text style={{ fontSize: 20, fontWeight: '700' }}>Driver Sign-in</Text>
            <TextInput
                value={userId}
                onChangeText={setUserId}
                placeholder="Driver ID"
                style={{ borderWidth:1, borderColor:'#ccc', padding:8, borderRadius:6 }}
            />
            <Button title="Enter" onPress={() => setSignedIn(true)} color="#3A53BE" />
          </View>
        ) : (
          <RootNav userId={userId} endpoints={endpoints} />
        )}
      </SafeAreaView>
    </ApolloProvider>
  );
}
