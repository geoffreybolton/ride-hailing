export type StaticConfig = {
  defaultEndpoints: {
    graphqlHttp: string;
    graphqlWs: string;
    ingest: string;
    shardRouter: string;
  };
};

/**
 * Default local development endpoints for the backend services.
 */
export const staticConfig: StaticConfig = {
  defaultEndpoints: {
    graphqlHttp: 'http://10.0.2.2:8080/graphql',
    graphqlWs: 'ws://10.0.2.2:8080/graphql',
    ingest: 'http://10.0.2.2:8081',
    shardRouter: 'http://10.0.2.2:8787'
  }
};
