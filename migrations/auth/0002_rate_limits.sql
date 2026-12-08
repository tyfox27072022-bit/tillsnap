-- Persistent, hashed Better Auth rate limits for Cloudflare D1.
-- A composite key keeps each endpoint's configured time window independent.
CREATE TABLE IF NOT EXISTS better_auth_rate_limits (
  key_hash TEXT NOT NULL,
  window_seconds INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key_hash, window_seconds)
);
CREATE INDEX IF NOT EXISTS idx_better_auth_rate_limits_window
  ON better_auth_rate_limits(window_start);
