-- name: Session :one
SELECT s.user_id,s.channel, EXISTS(SELECT 1 FROM user_consents c WHERE c.user_id=s.user_id AND c.version=$2) AS consent
FROM sessions s WHERE s.token_hash=$1 AND s.expires_at>now();

-- name: SaveDraft :exec
INSERT INTO onboarding_drafts(user_id,profile,step) VALUES ($1,$2,$3)
ON CONFLICT(user_id) DO UPDATE SET profile=excluded.profile, step=excluded.step, updated_at=now();

-- name: Draft :one
SELECT profile,step FROM onboarding_drafts WHERE user_id=$1 AND updated_at>now()-interval '30 days';

-- name: Claim :one
WITH candidate AS (
 SELECT j.analysis_id FROM jobs j
 WHERE (j.status='queued' AND j.run_at<=now()) OR (j.status='working' AND j.lease_until<now())
 ORDER BY j.run_at LIMIT 1 FOR UPDATE SKIP LOCKED
)
UPDATE jobs SET status='working', stage='profile', attempts=attempts+1,
 lease_until=now()+interval '90 seconds',locked_by=$1
FROM candidate WHERE jobs.analysis_id=candidate.analysis_id RETURNING jobs.analysis_id,jobs.attempts;

-- name: Progress :execrows
UPDATE jobs SET stage=$1 WHERE analysis_id=$2 AND locked_by=$3 AND lease_until>clock_timestamp();

-- name: Complete :execrows
UPDATE jobs SET stage='done',status='ready',lease_until=NULL,locked_by=NULL,last_error_code=NULL
 WHERE analysis_id=$1 AND locked_by=$2 AND lease_until>clock_timestamp();

-- name: Sources :many
SELECT id,doi,title,year,summary,limitation,version FROM research_sources
WHERE review_status='verified' AND verified_at IS NOT NULL AND license='metadata-summary'
 AND (tags && sqlc.arg(topics)::text[] OR to_tsvector('russian',summary) @@ plainto_tsquery('russian',sqlc.arg(goal)::text))
ORDER BY (tags && sqlc.arg(topics)::text[]) DESC,year DESC,id LIMIT 8;
