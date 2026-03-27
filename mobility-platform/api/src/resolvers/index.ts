import Query from './Query.js';
import Mutation from './Mutation.js';
import Subscription from './Subscription.js';
import Ride from './Ride.js';
import Driver from './Driver.js';

// Root resolver map for the GraphQL server
export const resolvers = { Query, Mutation, Subscription, Ride, Driver };
