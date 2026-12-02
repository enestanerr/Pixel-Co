-- Limit samples remember the channel that measured them (docs/18 §3: source channel).
ALTER TABLE limit_sample ADD COLUMN channel TEXT;
