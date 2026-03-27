import 'dotenv/config';
import http from 'http';
import express from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express4';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { useServer } from 'graphql-ws/lib/use/ws';
import { WebSocketServer } from 'ws';
import { resolvers } from './resolvers/index.js';
import { DateTimeResolver, JSONResolver, UUIDResolver } from 'graphql-scalars';
import { GraphQLScalarType } from 'graphql';
import { buildContext } from './context.js';

// Loads the SDL schema from disk
const typeDefs = readFileSync(join(process.cwd(), 'src', 'schema.graphql'), 'utf8');

// Combines GraphQL scalars and app resolvers into a single executable schema
const schema = makeExecutableSchema({
    typeDefs,
    resolvers: {
        DateTime: DateTimeResolver as unknown as GraphQLScalarType,
        JSON: JSONResolver as unknown as GraphQLScalarType,
        UUID: UUIDResolver as unknown as GraphQLScalarType,
        ...resolvers
    }
});

const app = express();
const httpServer = http.createServer(app);

// WebSocket server for GraphQL subscriptions on the same HTTP server
const wsServer = new WebSocketServer({ server: httpServer, path: '/graphql' });

useServer({
    schema,
    context: async (ctx) => buildContext({ req: undefined, connectionParams: ctx.connectionParams })
}, wsServer);

const server = new ApolloServer({ schema });
await server.start();

// Exposes an HTTP /graphql endpoint using Apollo and Express
app.use('/graphql', express.json(), expressMiddleware(server, {
    // Keep the context shape consistent between HTTP (req) and WebSocket (connectionParams)
    context: async ({ req }) => buildContext({ req, connectionParams: null })
}));

const PORT = process.env.PORT || 8080;
httpServer.listen(PORT, () =>
    console.log(`GraphQL ready on http://localhost:${PORT}/graphql`)
);
