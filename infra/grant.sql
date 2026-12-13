-- New tables require explicit grants. The service cannot alter goose history.
BEGIN;
GRANT SELECT ON research_sources TO alter_app;
GRANT SELECT, INSERT, UPDATE ON external_budget TO alter_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    users, identities, sessions, auth_challenges, user_consents,
    onboarding_drafts, analyses, jobs TO alter_app;
-- Allow either the initial schema or the later billing migration.
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO alter_app', tablename)
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('orders', 'entitlements', 'payment_events')
\gexec
GRANT SELECT, INSERT, UPDATE ON platega_attempts, platega_events TO alter_app;
GRANT SELECT, INSERT, DELETE ON platega_links TO alter_app;
COMMIT;
