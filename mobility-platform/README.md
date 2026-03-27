# Mobility Platform

Backend services for the ride-hailing project: GraphQL API, location ingest, dispatch/matching, shard routing, and push.

---

## Directory overview

- `api/` GraphQL API (HTTP + subscriptions) for riders and drivers
- `matcher/` Dispatch and matching worker (NATS + Redis + H3) with Prometheus metrics
- `ingest/` Location ingestion HTTP service (updates Redis + H3 via Lua)
- `push-worker/` Push notifications worker (NATS to Firebase Admin)
- `shard-router/` Returns nearest POP endpoints and affinity tag
- `shared/` Redis Lua, Valhalla client, cluster-key helpers, env helpers
- `tools/` Load generator and scripts for Redis key migration
- `sql/migrations/` Postgres/PostGIS schema migrations
- `grafana/` Dashboard JSON for dispatch KPIs
- `prometheus/` Example scrape config

---

## Run locally (Docker)

From this folder:

```bash
docker compose up -d

docker compose exec pg psql -U postgres -d mobility -f /sql/migrations/000_init.sql
docker compose exec pg psql -U postgres -d mobility -f /sql/migrations/010_devices.sql
docker compose exec pg psql -U postgres -d mobility -f /sql/migrations/011_mobile_config.sql
```

Common endpoints:

- GraphQL API: `http://localhost:8080/graphql`
- Ingest service: `http://localhost:8081/ingest/location`
- Shard router: `http://localhost:8787/assign`
- Matcher metrics: `http://localhost:9095/metrics`

For full end-to-end setup (including mobile apps), see the root README: `../README.md`.

---

## Load generator

Simulate drivers posting GPS updates to ingest:

```bash
node tools/driver-loadgen.js --drivers 2000 --rateHz 1 --durationSec 120 --ingestUrl http://localhost:8081
```

---

## Cluster mode

Set `CLUSTER_MODE=true` to enable cluster-safe Redis keying. The system mirrors untagged keys to tagged keys using an affinity hash tag derived from a coarse H3 parent cell.

To mirror existing keys without downtime, use:

- `tools/migrate-to-cluster-keys.js`

---

## Shard router

`shard-router/` returns the nearest POP and an affinity tag so clients can steer API and ingest endpoints accordingly.

---

## Security note

Auth is intentionally minimal (dev headers, simple helpers). Replace with JWT/OIDC in production.
