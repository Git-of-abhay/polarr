CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, uid TEXT NOT NULL,
  lost TEXT NOT NULL,          -- the alias of the person you're looking for
  from_alias TEXT NOT NULL,    -- the alias you had in that chat
  topic TEXT, when_txt TEXT, msg TEXT,
  platform TEXT NOT NULL, handle TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_t ON posts(created_at);
CREATE TABLE IF NOT EXISTS post_reports (post_id TEXT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY(post_id, uid));
CREATE TABLE IF NOT EXISTS rate (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
