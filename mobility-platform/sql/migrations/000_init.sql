-- Initial schema for the mobility platform.
-- Defines core tables for users, drivers, rides, payments, and chat plus initial indexes.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY,
  role          TEXT NOT NULL CHECK (role IN ('RIDER','DRIVER','ADMIN')),
  name          TEXT,
  phone         TEXT UNIQUE,
  rating        REAL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS drivers (
  id            UUID PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_make  TEXT,
  vehicle_model TEXT,
  vehicle_color TEXT,
  vehicle_plate TEXT,
  rating        REAL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rides (
  id                UUID PRIMARY KEY,
  rider_id          UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  driver_id         UUID REFERENCES users(id) ON DELETE SET NULL,
  pickup            geometry(Point, 4326) NOT NULL,
  dropoff           geometry(Point, 4326) NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('REQUESTED','DISPATCHING','DRIVER_ACCEPTED','EN_ROUTE','ARRIVED','IN_RIDE','COMPLETED','CANCELED')),
  price_quote       INTEGER,
  surge_multiplier  NUMERIC(5,2),
  distance_meters   INTEGER,
  duration_sec      INTEGER,
  payment_state     TEXT NOT NULL DEFAULT 'NONE' CHECK (payment_state IN ('NONE','AUTHORIZED','CAPTURED','CANCELED','REFUNDED','REQUIRES_ACTION')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id               UUID PRIMARY KEY,
  ride_id          UUID NOT NULL UNIQUE REFERENCES rides(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL DEFAULT 'stripe',
  provider_ref     TEXT,
  amount           INTEGER NOT NULL,
  currency         TEXT NOT NULL DEFAULT 'USD',
  state            TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id           UUID PRIMARY KEY,
  ride_id      UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body         TEXT NOT NULL,
  sent_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Per user idempotency keys that allow write operations to be safely retried.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  id           UUID PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  op_name      TEXT NOT NULL,
  idem_key     TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, op_name, idem_key)
);

-- Shared trigger that keeps updated_at current on writes.
CREATE OR REPLACE FUNCTION trg_set_updated_at() RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$ LANGUAGE plpgsql;

CREATE TRIGGER set_updated_at_users BEFORE UPDATE ON users FOR EACH ROW EXECUTE PROCEDURE trg_set_updated_at();
CREATE TRIGGER set_updated_at_drivers BEFORE UPDATE ON drivers FOR EACH ROW EXECUTE PROCEDURE trg_set_updated_at();
CREATE TRIGGER set_updated_at_rides BEFORE UPDATE ON rides FOR EACH ROW EXECUTE PROCEDURE trg_set_updated_at();
CREATE TRIGGER set_updated_at_payments BEFORE UPDATE ON payments FOR EACH ROW EXECUTE PROCEDURE trg_set_updated_at();

-- Indexes for common ride lookups by rider, driver, status, time, and location.
CREATE INDEX IF NOT EXISTS rides_rider_idx ON rides (rider_id);
CREATE INDEX IF NOT EXISTS rides_driver_idx ON rides (driver_id);
CREATE INDEX IF NOT EXISTS rides_status_idx ON rides (status);
CREATE INDEX IF NOT EXISTS rides_created_idx ON rides (created_at DESC);
CREATE INDEX IF NOT EXISTS rides_pickup_gix  ON rides USING GIST (pickup);
CREATE INDEX IF NOT EXISTS rides_dropoff_gix ON rides USING GIST (dropoff);
CREATE INDEX IF NOT EXISTS rides_active_partial_idx ON rides (driver_id, rider_id)
WHERE status IN ('DISPATCHING','DRIVER_ACCEPTED','EN_ROUTE','ARRIVED','IN_RIDE');
