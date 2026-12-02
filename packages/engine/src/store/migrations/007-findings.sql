-- Findings and the scorecard's history (docs/05 section 5, docs/11 sections 2 and 4, decision 0025).
-- `finding`: what the security checks and the scorecard found in a project, with how each stands,
-- keyed by the project and the finding's id (an id is unique within its project only). The JSON
-- columns hold the evidence, the map items, the values its sentences name and its task.
-- `scorecard_history`: a point each time a scan changed the scores; the last 100 per project are kept.
CREATE TABLE finding (
  project_id TEXT NOT NULL,
  id TEXT NOT NULL,
  rule TEXT NOT NULL,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,
  confidence TEXT NOT NULL,
  title TEXT NOT NULL,
  why TEXT NOT NULL,
  params TEXT,
  evidence TEXT NOT NULL,
  nodes TEXT NOT NULL,
  fix TEXT,
  state TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_session TEXT,
  dismissed_at INTEGER,
  dismissed_reason TEXT,
  sent_at INTEGER,
  PRIMARY KEY (project_id, id)
) STRICT;

CREATE INDEX finding_id ON finding (id);

CREATE TABLE scorecard_history (
  project_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  scores TEXT NOT NULL
) STRICT;

CREATE INDEX scorecard_history_project ON scorecard_history (project_id, at);
