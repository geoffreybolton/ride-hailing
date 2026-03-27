import React, { useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import PlanScreen from '../screens/PlanScreen';
import RideScreen from '../screens/RideScreen';
import SettingsScreen from '../screens/SettingsScreen';
import type { Endpoints } from '../../../mobile-shared/apollo';

const Tab = createBottomTabNavigator();

/**
 * Root bottom tab navigator for the rider app.
 *
 * Hosts planning, active ride, and settings screens, and uses ride status to adjust the Ride tab
 * icon when a trip is in progress.
 */
export default function RootNav({ userId, endpoints }: { userId: string, endpoints: Endpoints }) {
    const [rideStatus, setRideStatus] = useState<string | null>(null);

    // Indicates whether the rider is currently in an active trip
    const inRide =
        rideStatus != null &&
        rideStatus !== 'COMPLETED' &&
        rideStatus !== 'CANCELED';

    return (
        <NavigationContainer>
            <Tab.Navigator
                screenOptions={({ route }) => ({
                    headerShown: false,
                    tabBarShowLabel: false,
                    tabBarActiveTintColor: '#3A53BE',
                    tabBarInactiveTintColor: '#C4C4C4',
                    tabBarIcon: ({ color, size }) => {
                        if (route.name === 'Plan') {
                            return <Feather name="navigation" size={size} color={color} />;
                        }

                        // Show a different icon when a ride is in progress
                        if (route.name === 'Ride') {
                            if (inRide) {
                                return (
                                    <MaterialCommunityIcons
                                        name="car-clock"
                                        size={size}
                                        color={color}
                                    />
                                );
                            }
                            return <Feather name="clock" size={size} color={color} />;
                        }

                        if (route.name === 'Settings') {
                            return <Feather name="settings" size={size} color={color} />;
                        }

                        return null;
                    },
                })}
            >
                <Tab.Screen name="Plan">
                    {() => <PlanScreen userId={userId} endpoints={endpoints} />}
                </Tab.Screen>
                <Tab.Screen name="Ride">
                    {() => (
                        <RideScreen
                            userId={userId}
                            endpoints={endpoints}
                            onRideStatusChange={setRideStatus}
                        />
                    )}
                </Tab.Screen>
                <Tab.Screen name="Settings">
                    {() => <SettingsScreen userId={userId} endpoints={endpoints} />}
                </Tab.Screen>
            </Tab.Navigator>
        </NavigationContainer>
    );
}
