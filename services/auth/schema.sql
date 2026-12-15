CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                -- 'guest' | 'user'
  username TEXT,
  username_lc TEXT UNIQUE,           -- NULL for guests
  pass_hash TEXT, pass_salt TEXT,
  recovery_hash TEXT,
  ip_hash TEXT,                      -- salted hash, abuse limits only; never shown
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rate (
  k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL
);
