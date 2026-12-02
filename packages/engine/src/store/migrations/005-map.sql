-- The project map (docs/05 §5, docs/10 §2.4, §9): each project's last map, and what was learned
-- from each of its files so that a file that did not change is not read again.
-- `summary` holds the rest of the map (stacks, layers, run commands, subprojects, coverage);
-- `mtime` lets a file of the same size and time be skipped without reading it (decision 0021).
CREATE TABLE map_snapshot (
  project_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  nodes TEXT NOT NULL,
  edges TEXT NOT NULL,
  stats TEXT NOT NULL,
  summary TEXT NOT NULL,
  PRIMARY KEY (project_id, created_at)
) STRICT;

CREATE TABLE file_index (
  project_id TEXT NOT NULL,
  path TEXT NOT NULL,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime REAL NOT NULL,
  lang TEXT NOT NULL,
  layer TEXT NOT NULL,
  facts TEXT NOT NULL,
  PRIMARY KEY (project_id, path)
) STRICT;
