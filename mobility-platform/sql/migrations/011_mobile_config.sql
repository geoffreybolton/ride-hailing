-- JSON-backed configuration store for mobile clients, such as location sampling profiles.
CREATE TABLE IF NOT EXISTS mobile_config (
  key         TEXT PRIMARY KEY,
  value_json  JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed default location profiles for drivers and riders and keep existing values if present.
INSERT INTO mobile_config(key, value_json) VALUES
('driver_location', '{"inTripHz":1.0,"idleHz":0.2,"minDistanceMeters":25,"highAccuracy":true,"ttlSec":60}'),
('rider_location',  '{"inTripHz":0.2,"idleHz":0.1,"minDistanceMeters":50,"highAccuracy":false,"ttlSec":300}')
ON CONFLICT (key) DO NOTHING;
