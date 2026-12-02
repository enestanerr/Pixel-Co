-- Forecasts kept with the moment they were made, and later what came true (docs/09 §9).
-- Durations are ms from made_at; resets_at is a limit window's reset, by when it settles.
CREATE TABLE forecast_check (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  project_id TEXT,
  made_at INTEGER NOT NULL,
  low REAL NOT NULL,
  mid REAL NOT NULL,
  high REAL,
  resets_at INTEGER,
  actual REAL,
  censored INTEGER NOT NULL DEFAULT 0,
  settled_at INTEGER
) STRICT;

CREATE INDEX forecast_check_kind ON forecast_check (kind, project_id, settled_at);
