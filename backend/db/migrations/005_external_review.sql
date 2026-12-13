-- +goose Up
-- Null on every existing revision. Consent is never inherited from a profile.
ALTER TABLE analyses
  ADD COLUMN external_version text,
  ADD COLUMN external_accepted_at timestamptz,
  ADD CONSTRAINT external_consent_pair CHECK (
    (external_version IS NULL AND external_accepted_at IS NULL) OR
    (external_version IS NOT NULL AND external_version='deepseek-v1' AND external_accepted_at IS NOT NULL)
  );
-- A global, anonymous limit survives deletion, restarts and concurrent workers.
CREATE TABLE external_budget (
  utc_day date PRIMARY KEY,
  reservations integer NOT NULL CHECK (reservations > 0)
);

-- +goose Down
DROP TABLE external_budget;
ALTER TABLE analyses DROP CONSTRAINT external_consent_pair,
  DROP COLUMN external_accepted_at, DROP COLUMN external_version;
