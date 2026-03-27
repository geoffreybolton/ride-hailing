import { ApolloClient, InMemoryCache, split, HttpLink } from '@apollo/client';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { createClient as createWsClient } from 'graphql-ws';
import { getMainDefinition } from '@apollo/client/utilities';

export type Endpoints = {
  graphqlHttp: string;
  graphqlWs: string;
  ingest: string;
  /** Optional ticket used by the backend to route to a specific edge or shard. */
  shardTicket?: string;
};

/**
 * Builds an Apollo client that routes queries and mutations over HTTP and subscriptions over
 * WebSocket, carrying the user ID and optional shard ticket in headers and connection params.
 */
export function makeApollo(endpoints: Endpoints, userId: string) {
  const headers: Record<string,string> = { 'x-user-id': userId };
  if (endpoints.shardTicket) headers['x-edge-ticket'] = endpoints.shardTicket;

  const httpLink = new HttpLink({ uri: endpoints.graphqlHttp, headers });

  const wsLink = new GraphQLWsLink(createWsClient({
    url: endpoints.graphqlWs,
    connectionParams: { headers },
    webSocketImpl: WebSocket
  }));

  // Split traffic so subscriptions go over WebSocket and everything else uses HTTP
  const link = split(
    ({ query }) => {
      const def = getMainDefinition(query);
      return def.kind === 'OperationDefinition' && def.operation === 'subscription';
    },
    wsLink,
    httpLink
  );

  return new ApolloClient({ link, cache: new InMemoryCache() });
}
