-- The task queue and checkpoints (docs/12 section 5, docs/15 section 4, decision 0028).
-- `task_queue`: the work the person queued for the agent of a project, and how far each got:
-- queued, sent (with the route and the session), done or cancelled. `agent_text` is the text as
-- the agent gets it through the MCP tool, with the project's quotes inside data markers; a task the
-- person wrote has none and goes as written. `finding_ids` is a JSON array for a task drafted from
-- findings. `checkpoint`: a moment the agent, the person or the setting marked, with what it does
-- not carry yet (a JSON array); the newest 200 per project are kept.
CREATE TABLE task_queue (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  text TEXT NOT NULL,
  agent_text TEXT,
  origin TEXT NOT NULL,
  finding_ids TEXT,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  sent_via TEXT,
  sent_session TEXT,
  done_at INTEGER,
  cancelled_at INTEGER
) STRICT;

CREATE INDEX task_queue_project ON task_queue (project_id, created_at);

CREATE TABLE checkpoint (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  label TEXT NOT NULL,
  made_by TEXT NOT NULL,
  session_id TEXT,
  missing TEXT NOT NULL
) STRICT;

CREATE INDEX checkpoint_project ON checkpoint (project_id, ts);
