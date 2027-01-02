-- Administrator accounts are provisioned by the auth bootstrap.
-- Session role columns are added idempotently by the Pages Function bootstrap
-- so existing deployments can upgrade without a manual downtime window.
CREATE TABLE IF NOT EXISTS nova_admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('moderator','support','analyst')),
  permissions TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS nova_admins_active_idx ON nova_admins(active,role);
