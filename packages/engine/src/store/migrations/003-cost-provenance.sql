-- Usage rows remember where their cost came from: with the request, or from the price table
-- (docs/00 İ-05, docs/07 §4 rule 3). Rows written before have none and read as estimated.
ALTER TABLE usage_rollup ADD COLUMN cost_provenance TEXT;
