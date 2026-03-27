-- Device tokens for push notifications, keyed by user and platform.
CREATE TABLE IF NOT EXISTS device_tokens (
  id            UUID PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token         TEXT NOT NULL,
  platform      TEXT NOT NULL CHECK (platform IN ('ios','android','web')),
  app_version   TEXT,
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  disabled_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

-- Index to look up active device tokens by user.
CREATE INDEX IF NOT EXISTS device_tokens_user_idx ON device_tokens(user_id) WHERE disabled_at IS NULL;
