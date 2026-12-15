CREATE TABLE IF NOT EXISTS reports (
  target_pid TEXT NOT NULL, reporter_pid TEXT NOT NULL, ts INTEGER NOT NULL, reason TEXT,
  PRIMARY KEY(target_pid, reporter_pid)            -- one report per reporter per target
);
CREATE INDEX IF NOT EXISTS rep_ts ON reports(target_pid, ts);
CREATE TABLE IF NOT EXISTS strikes (pid TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bans (kind TEXT NOT NULL, k TEXT NOT NULL, until INTEGER NOT NULL, reason TEXT, PRIMARY KEY(kind, k));
CREATE TABLE IF NOT EXISTS rate (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (ts INTEGER NOT NULL, action TEXT NOT NULL, kind TEXT, k TEXT, note TEXT);   -- what an admin did, and automatic bans
