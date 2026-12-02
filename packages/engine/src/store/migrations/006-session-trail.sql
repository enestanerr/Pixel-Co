-- Where each session went (docs/10 §11, the trail map): the files it read and wrote, by
-- root-relative path, and the kinds of command it ran, kept as JSON when the session ends so the
-- trail outlives a restart. Items are found on the map when the trail is read. Rows are dropped
-- with the events, after the same retention period (`ended_at`).
CREATE TABLE session_trail (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  ended_at INTEGER NOT NULL,
  trail TEXT NOT NULL
) STRICT;

CREATE INDEX session_trail_ended ON session_trail (ended_at);
