import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons, Feather } from '@expo/vector-icons';
import DriverMapScreen from '../screens/DriverMapScreen';
import OffersScreen from '../screens/OffersScreen';
import SettingsScreen from '../screens/SettingsScreen';
import type { Endpoints } from '../../../mobile-shared/apollo';

const Tab = createBottomTabNavigator();

/**
 * Root bottom tab navigator for the driver app.
 *
 * Hosts the Map, Offers, and Settings screens and passes shared props (`userId`, `endpoints`) into
 * each tab.
 */
export default function RootNav({ userId, endpoints }: { userId: string, endpoints: Endpoints }) {
    return (
        <NavigationContainer>
            {/* Bottom tabs: icon only, no header, brand colors */}
            <Tab.Navigator
                screenOptions={({ route }) => ({
                    headerShown: false,
                    tabBarShowLabel: false,
                    tabBarActiveTintColor: '#3A53BE',
                    tabBarInactiveTintColor: '#C4C4C4',
                    tabBarIcon: ({ focused, color, size }) => {
                        // Choose an icon based on route and focus state
                        if (route.name === 'Map') {
                            const name = focused ? 'compass' : 'compass-outline';
                            return <Ionicons name={name} size={size} color={color} />;
                        }

                        if (route.name === 'Offers') {
                            const name = focused ? 'person' : 'person-outline';
                            return <Ionicons name={name} size={size} color={color} />;
                        }

                        if (route.name === 'Settings') {
                            return <Feather name="settings" size={size} color={color} />;
                        }

                        return null;
                    },
                })}
            >
                <Tab.Screen name="Map">
                    {() => <DriverMapScreen userId={userId} endpoints={endpoints} />}</Tab.Screen>
                <Tab.Screen name="Offers">
                    {() => <OffersScreen userId={userId} endpoints={endpoints} />}</Tab.Screen>
                <Tab.Screen name="Settings">
                    {() => <SettingsScreen userId={userId} endpoints={endpoints} />}</Tab.Screen>
            </Tab.Navigator>
        </NavigationContainer>
    );
}
