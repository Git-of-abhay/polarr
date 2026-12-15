CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  u1 TEXT NOT NULL, u2 TEXT NOT NULL,        -- sorted account ids, u1 < u2
  a1 TEXT, a2 TEXT,                          -- the chat alias each of them used when they met
  room TEXT UNIQUE, created_at INTEGER NOT NULL,
  UNIQUE(u1, u2)
);
CREATE INDEX IF NOT EXISTS links_u1 ON links(u1);
CREATE INDEX IF NOT EXISTS links_u2 ON links(u2);
CREATE TABLE IF NOT EXISTS claims (          -- a half-finished link: one side has claimed, the other has not yet
  room TEXT NOT NULL, uid TEXT NOT NULL, pid TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY(room, uid)
);
CREATE TABLE IF NOT EXISTS rate (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY, from_uid TEXT NOT NULL, to_uid TEXT NOT NULL, note TEXT,
  created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending'   -- pending | accepted | ignored | blocked
);
CREATE INDEX IF NOT EXISTS req_to ON requests(to_uid, status);
CREATE UNIQUE INDEX IF NOT EXISTS req_pair ON requests(from_uid, to_uid) WHERE status = 'pending';
CREATE TABLE IF NOT EXISTS blocks (uid TEXT NOT NULL, blocked TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(uid, blocked));
