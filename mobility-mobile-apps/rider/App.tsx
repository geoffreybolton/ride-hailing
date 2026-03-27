import 'react-native-gesture-handler';
import React, {useMemo, useState} from 'react';
import {SafeAreaView, View, Text, TextInput, Button} from 'react-native';
import {ApolloProvider} from '@apollo/client';
import {makeApollo} from '../mobile-shared/apollo';
import {useShardBootstrap} from '../mobile-shared/useShard';
import RootNav from './src/navigation/RootNav';

/**
 * Rider app root.
 *
 * Initializes shard-aware endpoints, creates an Apollo client, and shows a sign-in screen where the
 * rider picks an ID before rendering the main tab navigation.
 */
export default function App() {
    const [userId, setUserId] = useState('rider-1');
    const [signedIn, setSignedIn] = useState(false);
    const {endpoints} = useShardBootstrap();
    // Recreates the Apollo client when endpoints or userId change
    const client = useMemo(() => makeApollo(endpoints, userId), [endpoints, userId]);

    return (
        <ApolloProvider client={client}>
            <SafeAreaView style={{flex: 1}}>
                {!signedIn ? (
                    <View style={{padding: 16, gap: 12}}>
                        <Text style={{fontSize: 20, fontWeight: '700'}}>Rider Sign-in</Text>
                        <TextInput
                            value={userId}
                            onChangeText={setUserId}
                            placeholder="Rider ID"
                            style={{
                                borderWidth: 1,
                                borderColor: '#ccc',
                                padding: 8,
                                borderRadius: 6
                            }}
                        />
                        <Button title="Enter" onPress={() => setSignedIn(true)} color="#3A53BE"/>
                    </View>
                ) : (
                    <RootNav userId={userId} endpoints={endpoints}/>
                )}
            </SafeAreaView>
        </ApolloProvider>
    );
}
