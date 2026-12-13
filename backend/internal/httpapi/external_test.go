//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	db "alter/db/generated"
	"alter/internal/analysis"
	"alter/internal/config"
	"alter/internal/jobs"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// This provider records calls without constructing a DeepSeek client or using a key.
type externalSpy struct{ calls int }

func (s *externalSpy) Generate(ctx context.Context, p analysis.Profile, plan analysis.Plan, src []db.SourcesRow) (analysis.Preview, error) {
	s.calls++
	return (analysis.Fixture{}).Generate(ctx, p, plan, src)
}

func TestExternalConsentAndBudget(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated migrated database")
	}
	opts, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasSuffix(opts.ConnConfig.Database, "_test") {
		t.Fatal("requires a valid _test database")
	}
	// A single PostgreSQL session owns private copies of the migrated tables.
	// Other workers cannot claim our jobs, and even a failed test cannot consume
	// a shared daily reservation. Persistent data is read-only for this test.
	opts.MaxConns = 1
	opts.MinConns = 0
	opts.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `
          SET search_path = pg_temp, public;
          CREATE TEMP TABLE users (LIKE public.users INCLUDING ALL);
          CREATE TEMP TABLE identities (LIKE public.identities INCLUDING ALL);
          CREATE TEMP TABLE sessions (LIKE public.sessions INCLUDING ALL);
          CREATE TEMP TABLE user_consents (LIKE public.user_consents INCLUDING ALL);
          CREATE TEMP TABLE analyses (LIKE public.analyses INCLUDING ALL);
          CREATE TEMP TABLE jobs (LIKE public.jobs INCLUDING ALL);
          CREATE TEMP TABLE external_budget (LIKE public.external_budget INCLUDING ALL);`)
		return err
	}
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, opts)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(pool.Ping(ctx))
	cfg := config.Config{TTL: time.Hour, Origin: origin, ReportMinor: 20000, DailyLimit: 1}
	offline := requestClient{handler: New(cfg, pool)}
	cfg.External = true
	enabled := New(cfg, pool)
	spy := &externalSpy{}
	worker := jobs.Worker{Pool: pool, AI: analysis.Fixture{}, External: spy, DailyLimit: cfg.DailyLimit}
	const profile = `"profile":{"goal":"Рисовать портреты","priorities":["Творчество"],"minutes":90}`
	const local = `{` + profile + `}`
	const optIn = `{` + profile + `,"externalVersion":"` + config.ExternalVersion + `"}`
	login := func() requestClient {
		t.Helper()
		c := requestClient{handler: enabled}
		w := c.request("POST", "/auth/dev", "{}", "")
		if w.Code != 200 || len(w.Result().Cookies()) == 0 {
			t.Fatalf("login: %d", w.Code)
		}
		c.cookie = w.Result().Cookies()[0]
		c.expect(t, 403, "POST", "/analyses", optIn)
		c.expect(t, 200, "POST", "/me/consents", `{"adult":true,"accepted":true,"version":"`+consentVersion+`"}`)
		return c
	}
	owner := login()
	offline.cookie = owner.cookie
	if strings.Contains(offline.expect(t, 200, "GET", "/config", ""), "externalVersion") {
		t.Fatal("disabled provider advertised")
	}
	var advertised struct{ ExternalVersion string }
	must(json.Unmarshal([]byte(owner.expect(t, 200, "GET", "/config", "")), &advertised))
	if advertised.ExternalVersion != config.ExternalVersion {
		t.Fatal("missing external consent version")
	}
	offline.expect(t, 409, "POST", "/analyses", optIn)
	owner.expect(t, 409, "POST", "/analyses", strings.Replace(optIn, config.ExternalVersion, "obsolete", 1))
	owner.expect(t, 422, "POST", "/analyses", strings.Replace(optIn, "Рисовать портреты", "Рисовать портреты, моя почта user@example.org", 1))

	submit := func(c requestClient, body, key string, want int) string {
		t.Helper()
		w := c.request("POST", "/analyses", body, key)
		if w.Code != want {
			t.Fatalf("POST /analyses got %d, want %d", w.Code, want)
		}
		if want != 202 {
			return ""
		}
		var a struct{ ID uuid.UUID }
		must(json.Unmarshal(w.Body.Bytes(), &a))
		if a.ID == uuid.Nil {
			t.Fatal("missing analysis ID")
		}
		return a.ID.String()
	}
	assertReady := func(id string, external bool) {
		t.Helper()
		var version string
		var accepted bool
		must(pool.QueryRow(ctx, `SELECT COALESCE(external_version,''),external_accepted_at IS NOT NULL FROM analyses WHERE id=$1`, id).Scan(&version, &accepted))
		if accepted != external || (external && version != config.ExternalVersion) || (!external && version != "") {
			t.Fatalf("consent mismatch: external=%t version=%q accepted=%t", external, version, accepted)
		}
		must(worker.Once(ctx))
		var report struct {
			Status string
			Result struct{ Fixture *bool }
		}
		must(json.Unmarshal([]byte(owner.expect(t, 200, "GET", "/analyses/"+id, "")), &report))
		if report.Status != "ready" || report.Result.Fixture == nil || *report.Result.Fixture == external {
			t.Fatalf("wrong provider flag or state for external=%t: %+v", external, report)
		}
	}
	checkUsage := func(want int) {
		t.Helper()
		var used int
		must(pool.QueryRow(ctx, "SELECT COALESCE(sum(reservations),0) FROM external_budget").Scan(&used))
		if used != want || spy.calls != want {
			t.Fatalf("reservations=%d calls=%d, want both %d", used, spy.calls, want)
		}
	}
	// Withdrawing the base consent after queueing must block the request
	// at the worker, even if the analysis itself still has an opt-in.
	revoked := login()
	pending := submit(revoked, optIn, uuid.NewString(), 202)
	tag, err := pool.Exec(ctx, "DELETE FROM user_consents WHERE user_id = (SELECT user_id FROM analyses WHERE id=$1)", pending)
	must(err)
	if tag.RowsAffected() != 1 {
		t.Fatal("expected to remove one base consent")
	}
	if err := worker.Once(ctx); !errors.Is(err, analysis.ErrOutput) {
		t.Fatalf("withdrawn consent should prevent generation, got %v", err)
	}
	checkUsage(0)

	key := uuid.NewString()
	first := submit(owner, local, key, 202)
	submit(owner, optIn, key, 409)
	assertReady(first, false)
	checkUsage(0)

	correction := func(body, previous string) string {
		return fmt.Sprintf(`{"correct":true,"previousId":%q,%s`, previous, body[1:])
	}
	key = uuid.NewString()
	corrected := correction(optIn, first)
	second := submit(owner, corrected, key, 202)
	if second == first || submit(owner, corrected, key, 202) != second {
		t.Fatal("duplicate or reused revision")
	}
	submit(owner, correction(local, first), key, 409)
	assertReady(second, true)
	checkUsage(1)

	// The following revision has identical answers but no opt-in. It must
	// succeed locally even after the global external budget is exhausted.
	third := submit(owner, correction(local, second), uuid.NewString(), 202)
	assertReady(third, false)
	checkUsage(1)
	other := login()
	denied := submit(other, optIn, uuid.NewString(), 202)
	if err := worker.Once(ctx); !errors.Is(err, analysis.ErrOutput) {
		t.Fatalf("quota should prevent generation, got %v", err)
	}
	var failed struct {
		Status string
		Result json.RawMessage
	}
	must(json.Unmarshal([]byte(other.expect(t, 200, "GET", "/analyses/"+denied, "")), &failed))
	if failed.Status != "failed" || string(failed.Result) != "null" {
		t.Fatal("quota failure silently served a local result")
	}
	checkUsage(1)
}
