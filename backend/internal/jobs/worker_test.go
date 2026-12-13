//go:build integration

package jobs

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"alter/internal/analysis"
	"alter/internal/config"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestProcessConcurrentPublication(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated migrated database")
	}
	pool, err := (config.Config{DSN: dsn}).Pool(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if !strings.HasSuffix(pool.Config().ConnConfig.Database, "_test") {
		t.Fatal("requires _test database")
	}
	worker := Worker{Pool: pool, AI: analysis.Fixture{}}
	for _, tc := range []struct {
		name string
		want error
	}{
		{"account deleted", pgx.ErrNoRows},
		{"lease reassigned", errLostLease},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			uid, id, lock := uuid.New(), uuid.New(), uuid.New()
			// Start at a private, already claimed job. No claim may pick up
			// another test's queue entry when Go runs packages concurrently.
			_, err := pool.Exec(ctx, `WITH u AS (
				INSERT INTO users(id) VALUES($1) RETURNING id
			), a AS (
				INSERT INTO analyses(id,user_id,revision,profile)
				SELECT $2,u.id,gen_random_uuid(),
				'{"age":31,"occupation":"Работа","goal":"Рисовать портреты","priorities":["Творчество"]}'::jsonb
				FROM u RETURNING id
			)
			INSERT INTO jobs(analysis_id,status,attempts,lease_until,locked_by)
			SELECT id,'working',1,now()+interval '90 seconds',$3 FROM a`, uid, id, lock)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() {
				clean, stop := context.WithTimeout(context.Background(), 3*time.Second)
				defer stop()
				if _, err := pool.Exec(clean, "DELETE FROM users WHERE id=$1", uid); err != nil {
					t.Error(err)
				}
			})

			// Keep the parent locked while the worker runs generation. Wait for
			// PostgreSQL to confirm the worker is blocked at publication.
			tx, err := pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err = tx.Exec(ctx, "SELECT id FROM analyses WHERE id=$1 FOR UPDATE", id); err != nil {
				t.Fatal(err)
			}
			done := make(chan error, 1)
			go func() { done <- worker.process(ctx, id, lock) }()
			waitForBlock(t, ctx, pool, tx.Conn().PgConn().PID(), done)
			newLock := uuid.New()
			if tc.want == pgx.ErrNoRows {
				_, err = tx.Exec(ctx, "DELETE FROM users WHERE id=$1", uid)
			} else {
				_, err = tx.Exec(ctx, "UPDATE jobs SET locked_by=$2, attempts=attempts+1 WHERE analysis_id=$1", id, newLock)
			}
			if err != nil {
				t.Fatal(err)
			}
			if err = tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			if err = <-done; !errors.Is(err, tc.want) {
				t.Fatalf("publication returned %v, want %v", err, tc.want)
			}
			var clean bool
			if tc.want == pgx.ErrNoRows {
				err = pool.QueryRow(ctx, `SELECT NOT EXISTS(SELECT FROM jobs WHERE analysis_id=$1)
					AND NOT EXISTS(SELECT FROM analyses WHERE id=$1)`, id).Scan(&clean)
			} else {
				err = pool.QueryRow(ctx, `SELECT a.result IS NULL AND a.plan IS NULL AND j.status='working' AND j.locked_by=$2
					FROM analyses a JOIN jobs j ON j.analysis_id=a.id WHERE a.id=$1`, id, newLock).Scan(&clean)
			}
			if err != nil || !clean {
				t.Fatalf("stale worker changed data: %v", err)
			}
		})
	}
}

func waitForBlock(t *testing.T, ctx context.Context, pool *pgxpool.Pool, pid uint32, done <-chan error) {
	t.Helper()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case err := <-done:
			t.Fatalf("worker finished before publication barrier: %v", err)
		case <-ticker.C:
			var blocked bool
			err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT FROM pg_stat_activity
				WHERE datname=current_database() AND $1::int=ANY(pg_blocking_pids(pid)))`, pid).Scan(&blocked)
			if err != nil {
				t.Fatal(err)
			}
			if blocked {
				return
			}
		}
	}
}
