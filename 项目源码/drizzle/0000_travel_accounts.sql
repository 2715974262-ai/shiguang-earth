CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  owner TEXT,
  salt TEXT NOT NULL,
  digest TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  archive_key TEXT
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts(id),
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS login_budget (
  owner TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  count INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS migration_state (
  id INTEGER PRIMARY KEY CHECK (id=1),
  account TEXT NOT NULL REFERENCES accounts(id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS archives (
  key TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts(id),
  content TEXT
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS photos (
  account TEXT NOT NULL REFERENCES accounts(id),
  ref TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data TEXT,
  PRIMARY KEY (account, ref)
);
