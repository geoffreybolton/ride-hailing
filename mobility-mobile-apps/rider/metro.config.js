const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, '../mobile-shared');

const config = getDefaultConfig(projectRoot);

// Let Metro watch the shared folder
config.watchFolders = [sharedRoot];

// Force module resolution to the app's node_modules
config.resolver = {
    ...config.resolver,
    nodeModulesPaths: [
        path.resolve(projectRoot, 'node_modules'),
    ],
    disableHierarchicalLookup: true,
    // Explicit deps used by mobile-shared
    extraNodeModules: {
        react: path.resolve(projectRoot, 'node_modules/react'),
        'react-native': path.resolve(projectRoot, 'node_modules/react-native'),
        'react-native-maps': path.resolve(projectRoot, 'node_modules/react-native-maps'),
        '@react-native/virtualized-lists': path.resolve(projectRoot, 'node_modules/@react-native/virtualized-lists'),
        '@apollo/client': path.resolve(projectRoot, 'node_modules/@apollo/client'),
        graphql: path.resolve(projectRoot, 'node_modules/graphql'),
        'graphql-ws': path.resolve(projectRoot, 'node_modules/graphql-ws'),
        'expo-location': path.resolve(projectRoot, 'node_modules/expo-location'),
        'expo-task-manager': path.resolve(projectRoot, 'node_modules/expo-task-manager'),
    },
};

module.exports = config;
