-- Better Auth persistent rate-limit storage for Cloudflare D1.
CREATE TABLE IF NOT EXISTS rateLimit (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  lastRequest INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_last_request ON rateLimit(lastRequest);
