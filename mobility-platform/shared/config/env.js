/**
 * Shared configuration for matching and location derived from environment variables.
 */
export const cfg = {
    clusterMode: process.env.CLUSTER_MODE === 'true',
    H3_RES: Number(process.env.H3_RES || 9),
    AFF_RES: Number(process.env.AFF_RES || 5),
    LOC_TTL_MS: Number(process.env.LOC_TTL_MS || 120000)
};
