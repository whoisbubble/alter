-- +goose Up
ALTER TABLE analyses DROP CONSTRAINT analyses_user_id_key, DROP CONSTRAINT analyses_revision_key;
ALTER TABLE analyses ADD COLUMN is_current boolean NOT NULL DEFAULT true;
ALTER TABLE analyses ADD CONSTRAINT analysis_revision UNIQUE(user_id,revision);
CREATE UNIQUE INDEX one_current_analysis ON analyses(user_id) WHERE is_current;
-- +goose Down
-- Reversion deliberately fails with history present. Never discard prior results.
ALTER TABLE analyses ADD UNIQUE(user_id), ADD UNIQUE(revision);
DROP INDEX one_current_analysis;
ALTER TABLE analyses DROP CONSTRAINT analysis_revision, DROP COLUMN is_current;
