package jobs

import (
	db "alter/db/generated"
	"alter/internal/analysis"
	"alter/internal/config"
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"math/rand/v2"
	"slices"
	"time"
)

type Worker struct {
	Production bool
	Pool       *pgxpool.Pool
	AI         analysis.AIProvider
	External   analysis.AIProvider
	DailyLimit int
}

var errLostLease = errors.New("lost lease")

func (w Worker) Run(ctx context.Context) {
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	cleanup := time.NewTicker(time.Hour)
	defer cleanup.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-cleanup.C:
			for _, q := range []string{"DELETE FROM sessions WHERE expires_at<now()", "DELETE FROM auth_challenges WHERE expires_at<now()", "DELETE FROM onboarding_drafts WHERE updated_at<now()-interval '30 days'"} {
				if _, err := w.Pool.Exec(ctx, q); err != nil {
					slog.Warn("retention failed")
				}
			}
		case <-ticker.C:
			if err := w.Once(ctx); err != nil && !errors.Is(err, pgx.ErrNoRows) {
				slog.Warn("job attempt failed")
			}
		}
	}
}
func (w Worker) Once(ctx context.Context) error {
	q := db.New(w.Pool)
	lock := uuid.New()
	job, err := q.Claim(ctx, lock)
	if err != nil {
		return err
	}
	timeout, cancel := context.WithTimeout(ctx, 75*time.Second)
	defer cancel()
	if job.Attempts <= 3 {
		err = w.process(timeout, job.AnalysisID, lock)
		if err == nil {
			return nil
		}
	}
	// Crashed attempts also consume the budget. A stale lease must not publish.
	status := "queued"
	if job.Attempts >= 3 || errors.Is(err, analysis.ErrOutput) {
		status = "failed"
	}
	_, releaseErr := w.Pool.Exec(ctx, `UPDATE jobs SET status=$1,stage='retry',last_error_code='generation',locked_by=NULL,lease_until=NULL,run_at=now()+$2*interval '1 second'
 WHERE analysis_id=$3 AND locked_by=$4 AND lease_until>now()`, status, float64(job.Attempts*job.Attempts)+rand.Float64(), job.AnalysisID, lock)
	return errors.Join(err, releaseErr)
}
func (w Worker) process(ctx context.Context, id, lock uuid.UUID) error {
	q := db.New(w.Pool)
	phase := func(s string) error {
		n, e := q.Progress(ctx, db.ProgressParams{Stage: s, AnalysisID: id, LockedBy: lock})
		if e != nil {
			return e
		}
		if n != 1 {
			return errLostLease
		}
		return nil
	}
	var p analysis.Profile
	var version string
	err := w.Pool.QueryRow(ctx, "SELECT profile, COALESCE(external_version,'') FROM analyses WHERE id=$1", id).Scan(&p, &version)
	if err != nil {
		return err
	}
	if !p.Valid(true) {
		return analysis.ErrOutput
	}
	if err = phase("context"); err != nil {
		return err
	}
	out := analysis.Result{Fixture: true, Safety: p.Risk(), Sources: []db.SourcesRow{}}
	var plan analysis.Plan
	if !out.Safety {
		if err = phase("goals"); err != nil {
			return err
		}
		goal, tags := p.ResearchQuery()
		if err = phase("sources"); err != nil {
			return err
		}
		src, err := q.Sources(ctx, db.SourcesParams{Topics: tags, Goal: goal})
		if err != nil {
			return err
		}
		if err = phase("scenario"); err != nil {
			return err
		}
		plan = p.Plan()
		if err = phase("recommendations"); err != nil {
			return err
		}
		if version != "" {
			if version != config.ExternalVersion || w.External == nil || w.DailyLimit <= 0 || !p.CanSendToDeepSeek() {
				return analysis.ErrOutput
			}
			if err = w.reserve(ctx, id, lock); err != nil {
				return err
			}
			out.Fixture = false
			out.Preview, err = w.External.Generate(ctx, p, plan, src)
			// Network retries and a single repair are bounded inside the adapter.
			if err != nil {
				return analysis.ErrOutput
			}
		} else {
			out.Preview, err = w.AI.Generate(ctx, p, plan, src)
			if err != nil {
				return err
			}
		}
		if err = phase("validation"); err != nil {
			return err
		}
		if err = out.Validate(src); err != nil {
			return err
		}
		for _, s := range src {
			if slices.Contains(out.SourceIDs, s.ID) {
				out.Sources = append(out.Sources, s)
			}
		}
	}
	b, err := json.Marshal(out)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, w.Pool, func(tx pgx.Tx) error {
		// Match account deletion and profile edits: lock the parent before its
		// job. Until Complete verifies the lease, the result stays uncommitted.
		tag, e := tx.Exec(ctx, "UPDATE analyses SET result=$1,plan=$2 WHERE id=$3", b, plan, id)
		if e != nil {
			return e
		}
		if tag.RowsAffected() != 1 {
			return pgx.ErrNoRows
		}
		n, e := q.WithTx(tx).Complete(ctx, db.CompleteParams{AnalysisID: id, LockedBy: lock})
		if e != nil {
			return e
		}
		if n != 1 {
			return errLostLease
		}
		return nil
	})
}

// Verify a live lease and current consent immediately before spending a reservation.
// A failed or interrupted provider call also consumes its slot.
func (w Worker) reserve(ctx context.Context, id, lock uuid.UUID) error {
	consent := "local-1"
	if w.Production {
		consent = config.PublicConsent
	}
	tag, err := w.Pool.Exec(ctx, `INSERT INTO external_budget (utc_day,reservations)
	SELECT (now() AT TIME ZONE 'UTC')::date,1 FROM analyses a JOIN jobs j ON j.analysis_id=a.id
	WHERE a.id=$1 AND a.is_current AND a.external_version=$3 AND a.external_accepted_at IS NOT NULL
	AND j.locked_by=$2 AND j.lease_until>now() AND j.status='working'
	AND EXISTS(SELECT 1 FROM user_consents c WHERE c.user_id=a.user_id AND c.adult AND c.version=$5)
	ON CONFLICT (utc_day) DO UPDATE SET reservations=external_budget.reservations+1
	WHERE external_budget.reservations<$4`, id, lock, config.ExternalVersion, w.DailyLimit, consent)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return analysis.ErrOutput
	}
	return nil
}
