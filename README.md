# Ride Hailing

An end-to-end ride-hailing demo:

- Backend mobility platform with a GraphQL API, dispatch and matching worker, location ingest, and push worker.
- Two Expo React Native apps: Rider and Driver.

You can run everything locally and exercise the full flow (request ride -> offer -> accept).

## Screenshots

<p align="center">
  <img src="docs/screenshots/driver.png" width="300" alt="Driver app screenshot" />
  <img src="docs/screenshots/rider.png" width="300" alt="Rider app screenshot" />
</p>

---

## Features

- Cross-platform mobile apps (Android and iOS via Expo)
- Live driver location from background updates and H3 indexing in Redis
- Dispatch and matching worker that finds nearby drivers and sends offers in waves
- GraphQL API for rides, pricing, chat, and configuration
- Shard router that picks the closest POP and issues a signed ticket
- Optional push notifications using Firebase Cloud Messaging (push worker)

---

## Project layout

```text
mobility-mobile-apps/
  rider/  Rider Expo app
  driver/  Driver Expo app
  mobile-shared/  Shared RN components, background location, GraphQL docs, shard router client

mobility-platform/
  api/  GraphQL API for riders and drivers
  ingest/  HTTP location ingestion into Redis + H3
  matcher/  Dispatch and matching worker
  push-worker/  Push notifications worker
  shard-router/  Returns nearest POP and signed ticket
  shared/  Redis Lua, Valhalla client, cluster-key helpers, env
  sql/  Postgres/PostGIS schema migrations
  grafana/, prometheus/  Example metrics and dashboards
  tools/  Simulation and loadgen scripts
```

---

## Prerequisites

### Backend

- Docker and Docker Compose installed
- Ports `8080`, `8081`, `8787` (and Valhalla and metrics ports) available

You do not need Node installed for the backend if you are running everything with Docker.

### Mobile apps

- Node.js 18+ and npm (or yarn)
- Expo tooling (managed workflow, using dev client)
  - You can use `npx expo` commands without installing anything globally
- At least one of:
  - Android Studio with an emulator, or a physical Android device (USB debugging enabled)
  - macOS and Xcode if you want the iOS Simulator

For detailed environment setup, follow the official React Native and Expo docs. The steps below assume you already have a working emulator or device.

---

## Backend: run locally with Docker

From the `mobility-platform` folder:

```bash
cd mobility-platform

# Start Postgres, Redis, NATS, Valhalla and all Node services
docker compose up -d

# Apply database migrations (run once)
docker compose exec pg psql -U postgres -d mobility -f /sql/migrations/000_init.sql
docker compose exec pg psql -U postgres -d mobility -f /sql/migrations/010_devices.sql
docker compose exec pg psql -U postgres -d mobility -f /sql/migrations/011_mobile_config.sql
```

Default ports:

- GraphQL API: `http://localhost:8080/graphql`
- Ingest service: `http://localhost:8081/ingest/location`
- Shard router: `http://localhost:8787/assign`
- Postgres: `localhost:5432`
- Redis: `localhost:6379`
- NATS: `localhost:4222`
- Valhalla (routing): `http://localhost:8002`
- Matcher metrics: `http://localhost:9095/metrics`

Config files:

- `mobility-mobile-apps/mobile-shared/config.ts` (frontend defaults)
- `mobility-platform/shard-router/shards.json` (backend POP definitions)

For more backend detail, see `mobility-platform/README.md`.

---

## Mobile apps (Expo)

Both apps are standard Expo projects and share code in `mobile-shared/`.

> On Windows 11 + WSL2 with an Android emulator on Windows, see `docs/windows-wsl.md` for `portproxy` and `adb reverse` setup.

Tip: start the backend first so the apps can connect.

### Driver app

From `mobility-mobile-apps/driver`:

```bash
cd mobility-mobile-apps/driver
npm install

# Start the Expo dev server
npx expo start --dev-client --port 8082
# or: npm run start
```

Then:

- Android
  - Ensure an emulator is running or a device is plugged in.
  - From the Expo terminal UI, press `a` to launch on Android, or open your Expo dev client and select the project.
- iOS (macOS only)
  - From the Expo terminal UI, press `i` to launch the iOS Simulator.

Tabs in the driver app:

- Map: current driver location and online/offline toggle
- Offers: incoming offers with Accept/Decline
- Settings: resolved API, WebSocket, and ingest endpoints

### Rider app

From `mobility-mobile-apps/rider`:

```bash
cd mobility-mobile-apps/rider
npm install

# Start the Expo dev server
npx expo start --dev-client --port 8083
# or: npm run start
```

Tabs in the rider app:

- Plan: map and pickup/dropoff search (OpenStreetMap Nominatim), then request a ride
- Ride: look up an active ride by ID, watch status, cancel, chat
- Settings: resolved endpoints from the shard router

### Running tests

Both apps include a small Jest suite for the shared Nominatim helpers:

```bash
# Rider tests
cd mobility-mobile-apps/rider
npm test

# Driver tests
cd mobility-mobile-apps/driver
npm test
```

---

## End-to-end flow (high level)

1. Start the backend with Docker and run the DB migrations.
2. Start the driver app, sign in with a driver ID, and go online.
3. Start the rider app, sign in with a rider ID, pick pickup/dropoff, and request a ride.
4. The matcher finds the online driver and sends an offer.
5. The driver accepts. Both apps see ride updates in real time.

---

## License

ISC. See `LICENSE`.
