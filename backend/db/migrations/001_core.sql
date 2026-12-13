-- +goose Up
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identities (
 provider text NOT NULL CHECK(provider IN ('telegram','max','dev','email')),
 provider_user_id text NOT NULL,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 PRIMARY KEY(provider,provider_user_id), UNIQUE(user_id,provider)
);
CREATE TABLE sessions (
 token_hash bytea PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 channel text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_owner ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE auth_challenges (
 id uuid PRIMARY KEY, destination text NOT NULL, digest bytea NOT NULL,
 attempts int NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL
);
CREATE INDEX auth_expiry ON auth_challenges(expires_at);
CREATE TABLE user_consents (
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 version text NOT NULL, adult boolean NOT NULL CHECK(adult),
 accepted_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id, version)
);
CREATE TABLE onboarding_drafts (
 user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 profile jsonb NOT NULL, step int NOT NULL CHECK(step BETWEEN 0 AND 5),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX draft_expiry ON onboarding_drafts(updated_at);
CREATE TABLE research_sources (
 id text PRIMARY KEY, doi text NOT NULL UNIQUE CHECK(doi=lower(doi)),
 title text NOT NULL, year int NOT NULL, summary text NOT NULL,
 limitation text NOT NULL, tags text[] NOT NULL,
 version int NOT NULL CHECK(version>0), license text NOT NULL,
 review_status text NOT NULL CHECK(review_status IN ('draft','verified','rejected')),
 verified_at date
);
CREATE INDEX topics ON research_sources USING gin(tags);
CREATE INDEX source_search ON research_sources USING gin(to_tsvector('russian',summary));
CREATE TABLE analyses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE,
 revision uuid NOT NULL UNIQUE, profile jsonb NOT NULL, result jsonb, plan jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE jobs (
 analysis_id uuid PRIMARY KEY REFERENCES analyses ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','working','failed','ready')),
 stage text NOT NULL DEFAULT 'accepted', attempts int NOT NULL DEFAULT 0,
 run_at timestamptz NOT NULL DEFAULT now(), lease_until timestamptz, locked_by uuid,
 last_error_code text
);
CREATE INDEX job_queue ON jobs(run_at) WHERE status IN ('queued','working');
-- +goose Down
DROP TABLE jobs, analyses, research_sources, onboarding_drafts, user_consents, auth_challenges, sessions, identities, users;
