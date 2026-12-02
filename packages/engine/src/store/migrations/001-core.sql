-- Event backbone tables (docs/05 §5). Later phases add their tables in new numbered files.

CREATE TABLE project (
  id TEXT PRIMARY KEY,
  root TEXT NOT NULL,
  name TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
) STRICT;

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  agent TEXT NOT NULL,
  cwd TEXT,
  title TEXT,
  model TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  state TEXT NOT NULL,
  summary TEXT
) STRICT;

CREATE INDEX session_project ON session (project_id, started_at);

CREATE TABLE event (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL,
  agent TEXT NOT NULL,
  agent_id TEXT,
  prompt_id TEXT,
  dedupe_key TEXT UNIQUE,
  data TEXT NOT NULL
) STRICT;

CREATE INDEX event_session_ts ON event (session_id, ts);
CREATE INDEX event_kind_ts ON event (kind, ts);
CREATE INDEX event_ts ON event (ts);

CREATE TABLE usage_rollup (
  session_id TEXT NOT NULL,
  model TEXT NOT NULL,
  day TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cache_read_tokens INTEGER NOT NULL,
  cache_creation_tokens INTEGER NOT NULL,
  cost_usd REAL,
  source_channel TEXT NOT NULL,
  PRIMARY KEY (session_id, model, day)
) STRICT;

CREATE TABLE limit_sample (
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  used_pct REAL NOT NULL,
  resets_at INTEGER,
  agent TEXT NOT NULL
) STRICT;

CREATE INDEX limit_sample_kind_ts ON limit_sample (kind, ts);

CREATE TABLE setup_change (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  file TEXT NOT NULL,
  backup_path TEXT,
  summary TEXT NOT NULL,
  undone_at INTEGER
) STRICT;

CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
