-- What a checkpoint carries (docs/15 section 4, docs/05 section 5, decision 0031 item 12). Each is a
-- JSON copy of that moment, NULL when the checkpoint lacks it (then `missing` names it): `git` the
-- reference (clean, stash or none, with the reason), `scorecard` the eight scores, `map_summary` the
-- map counted, `usage` the project's tokens, list-price cost and sessions so far.
ALTER TABLE checkpoint ADD COLUMN git TEXT;
ALTER TABLE checkpoint ADD COLUMN scorecard TEXT;
ALTER TABLE checkpoint ADD COLUMN map_summary TEXT;
ALTER TABLE checkpoint ADD COLUMN usage TEXT;
