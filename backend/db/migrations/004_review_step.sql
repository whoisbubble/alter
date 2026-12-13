-- +goose Up
-- Steps 0..5 collect the life model. Step 6 is the review before analysis.
ALTER TABLE onboarding_drafts
    DROP CONSTRAINT onboarding_drafts_step_check,
    ADD CONSTRAINT onboarding_drafts_step_check CHECK (step BETWEEN 0 AND 6);

-- +goose Down
-- Retain all answers when downgrading. Older clients finish on step 5.
UPDATE onboarding_drafts SET step = 5 WHERE step = 6;
ALTER TABLE onboarding_drafts
    DROP CONSTRAINT onboarding_drafts_step_check,
    ADD CONSTRAINT onboarding_drafts_step_check CHECK (step BETWEEN 0 AND 5);
