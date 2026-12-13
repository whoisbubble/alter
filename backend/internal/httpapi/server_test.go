//go:build integration

package httpapi

import (
	db "alter/db/generated"
	"alter/internal/analysis"
	"alter/internal/auth"
	"alter/internal/config"
	"alter/internal/jobs"
	"context"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type requestClient struct {
	handler http.Handler
	cookie  *http.Cookie
}

const origin = "http://localhost:3000"

func (c requestClient) request(method, path, body, key string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
	r.Header.Set("Origin", origin)
	r.Header.Set("X-Alter", "1")
	r.Header.Set("Idempotency-Key", key)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	w := httptest.NewRecorder()
	c.handler.ServeHTTP(w, r)
	return w
}
func (c requestClient) expect(t *testing.T, code int, method, path, body string) string {
	t.Helper()
	w := c.request(method, path, body, uuid.NewString())
	if w.Code != code {
		t.Fatalf("%s %s got %d expected %d: %s", method, path, w.Code, code, w.Body.String())
	}
	return w.Body.String()
}
func TestPrivatePath(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires isolated migrated database")
	}
	cfg := config.Config{DSN: os.Getenv("TEST_DATABASE_URL"), TTL: time.Hour, Origin: origin, ReportMinor: 20000, NewYearMinor: 15000}
	ctx := t.Context()
	pool, err := cfg.Pool(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if !strings.HasSuffix(pool.Config().ConnConfig.Database, "_test") {
		t.Fatal("requires _test database")
	}
	handler := New(cfg, pool)
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	login := func() requestClient {
		c := requestClient{handler: handler}
		w := c.request("POST", "/auth/dev", "{}", "")
		if w.Code != 200 {
			t.Fatal(w.Code)
		}
		c.cookie = w.Result().Cookies()[0]
		if !c.cookie.HttpOnly || c.cookie.SameSite != http.SameSiteLaxMode {
			t.Fatal("unsafe cookie")
		}
		c.expect(t, 403, "GET", "/onboarding/draft", "")
		c.expect(t, 403, "POST", "/onboarding/structure", `{"text":"Хочу сменить профессию"}`)
		c.expect(t, 400, "POST", "/me/consents", `{"adult":false,"accepted":true,"version":"local-1"}`)
		c.expect(t, 200, "POST", "/me/consents", `{"adult":true,"accepted":true,"version":"local-1"}`)
		return c
	}
	bad := httptest.NewRecorder()
	handler.ServeHTTP(bad, httptest.NewRequest("POST", "/api/v1/auth/dev", nil))
	if bad.Code != 403 {
		t.Fatal("CSRF")
	}
	owner, other := login(), login()
	for _, c := range []requestClient{owner, other} {
		var uid uuid.UUID
		check(pool.QueryRow(ctx, "SELECT user_id FROM sessions WHERE token_hash=$1", auth.Digest(c.cookie.Value)).Scan(&uid))
		defer pool.Exec(context.Background(), "DELETE FROM users WHERE id=$1", uid)
	}
	const structure = "/onboarding/structure"
	owner.expect(t, 400, "POST", structure, `{"text":"Цель","price":150}`)
	owner.expect(t, 400, "POST", structure, `{"text":"`+strings.Repeat("ж", 901)+`"}`)
	if unsafe := owner.expect(t, 422, "POST", structure, `{"text":"Не хочу жить. PRIVATE"}`); strings.Contains(unsafe, "PRIVATE") || !strings.Contains(unsafe, `"safety"`) {
		t.Fatal("unsafe story echoed or ignored")
	}
	var proposal analysis.Structure
	check(json.Unmarshal([]byte(owner.expect(t, 200, "POST", structure, `{"text":"Работаю в продажах. Год назад переехала. Хочу перейти в аналитику."}`)), &proposal))
	if proposal.Profile.Goal != "Перейти в аналитику" || proposal.Profile.Past != "Год назад переехала" || proposal.Question == "" {
		t.Fatalf("unexpected suggestion %+v", proposal)
	}
	if strings.TrimSpace(owner.expect(t, 200, "GET", "/onboarding/draft", "")) != "null" {
		t.Fatal("structure endpoint saved unconfirmed profile")
	}
	const profile = `{"age":31,"occupation":"Работа","goal":"Рисовать портреты","priorities":["Творчество"],"minutes":90}`
	payload := `{"profile":` + profile + `}`
	owner.expect(t, 400, "PUT", "/onboarding/draft", `{"step":7,"profile":`+profile+`}`)
	owner.expect(t, 200, "PUT", "/onboarding/draft", `{"step":6,"profile":`+profile+`}`)
	if !strings.Contains(owner.expect(t, 200, "GET", "/onboarding/draft", ""), `"step":6`) {
		t.Fatal("review step not saved")
	}
	if strings.TrimSpace(other.expect(t, 200, "GET", "/onboarding/draft", "")) != "null" {
		t.Fatal("draft leak")
	}
	key := uuid.NewString()
	first := owner.request("POST", "/analyses", payload, key)
	if first.Code != 202 {
		t.Fatal(first.Code)
	}
	if next := owner.request("POST", "/analyses", payload, key); next.Body.String() != first.Body.String() {
		t.Fatal("duplicate job")
	}
	var res struct{ ID string }
	check(json.Unmarshal(first.Body.Bytes(), &res))
	aid := res.ID
	path := "/analyses/" + aid
	other.expect(t, 404, "GET", path, "")
	other.expect(t, 404, "POST", path+"/retry", "{}")
	other.expect(t, 404, "POST", path+"/card", "{}")
	// Simulate process death after claiming, force a stale lease and reclaim.
	q := db.New(pool)
	lock := uuid.New()
	job, err := q.Claim(ctx, lock)
	check(err)
	if job.AnalysisID.String() != aid {
		t.Fatal("unexpected claim")
	}
	_, err = pool.Exec(ctx, "UPDATE jobs SET lease_until=now()-interval '1 second' WHERE analysis_id=$1", aid)
	check(err)
	worker := jobs.Worker{Pool: pool, AI: analysis.Fixture{}}
	check(worker.Once(ctx))
	n, err := q.Complete(ctx, db.CompleteParams{AnalysisID: job.AnalysisID, LockedBy: lock})
	check(err)
	if n != 0 {
		t.Fatal("stale worker wrote result")
	}
	free := owner.expect(t, 200, "GET", path, "")
	if !strings.Contains(free, "78 ч.") || strings.Contains(free, "Пробный проект") {
		t.Fatal("invalid preview")
	}
	var result struct {
		Result struct {
			Year *analysis.Year `json:"year"`
		} `json:"result"`
	}
	check(json.Unmarshal([]byte(free), &result))
	if y := result.Result.Year; y == nil || y.Title != "Мой год в рисунках" || y.January == "" || y.Spring == "" || y.December == "" {
		t.Fatalf("missing year in free report: %+v", y)
	}
	owner.expect(t, 404, "GET", path+"/full", "")
	if card := owner.expect(t, 200, "POST", path+"/card", "{}"); strings.Contains(card, "vector") || strings.Contains(card, "timeline") {
		t.Fatal("free user received paid templates")
	}
	order := fmt.Sprintf(`{"sku":"LIFE_REPORT","analysisId":"%s"}`, aid)
	other.expect(t, 404, "POST", "/orders", order)
	owner.expect(t, 400, "POST", "/orders", strings.Replace(order, "{", `{"amount":1,`, 1))
	var cfgOffer, resultOffer struct {
		Offer config.ReportOffer `json:"offer"`
	}
	check(json.Unmarshal([]byte(owner.expect(t, 200, "GET", "/config", "")), &cfgOffer))
	check(json.Unmarshal([]byte(owner.expect(t, 200, "GET", path, "")), &resultOffer))
	data := owner.expect(t, 200, "POST", "/orders", order)
	var billed struct{ Amount int64 }
	check(json.Unmarshal([]byte(data), &billed))
	if cfgOffer.Offer.Amount == 0 || billed.Amount != cfgOffer.Offer.Amount || billed.Amount != resultOffer.Offer.Amount {
		t.Fatal("catalog, report and order disagree")
	}
	repriced := cfg
	repriced.NewYearMinor, repriced.ReportMinor = 0, 12000
	returning := requestClient{handler: New(repriced, pool), cookie: owner.cookie}
	var saved struct {
		Offer config.ReportOffer `json:"offer"`
	}
	check(json.Unmarshal([]byte(returning.expect(t, 200, "GET", path, "")), &saved))
	if saved.Offer.Amount != billed.Amount || returning.expect(t, 200, "POST", "/orders", order) != data {
		t.Fatal("existing quote changed")
	}
	check(json.Unmarshal([]byte(data), &res))
	if owner.expect(t, 200, "POST", "/orders", order) != data {
		t.Fatal("duplicate order")
	}
	confirm := "/orders/" + res.ID + "/demo-confirm"
	ok := `{"demo":true}`
	other.expect(t, 404, "POST", confirm, ok)
	var wg sync.WaitGroup
	for range 6 {
		wg.Go(func() {
			if owner.request("POST", confirm, ok, "").Code != 200 {
				t.Error("event not idempotent")
			}
		})
	}
	wg.Wait()
	var count int
	check(pool.QueryRow(ctx, `SELECT count(*) FROM payment_events p JOIN entitlements e USING(order_id) WHERE order_id=$1`, res.ID).Scan(&count))
	if count != 1 {
		t.Fatal(count)
	}
	other.expect(t, 404, "GET", path+"/full", "")
	if !strings.Contains(owner.expect(t, 200, "GET", path+"/full", ""), "Пробный проект") {
		t.Fatal("missing full report")
	}
	if card := owner.expect(t, 200, "POST", path+"/card", "{}"); !strings.Contains(card, "vector") || !strings.Contains(card, "timeline") {
		t.Fatal("missing paid templates")
	}
	// Corrections retain the purchased snapshot. An old replay cannot replace the latest profile.
	correction := fmt.Sprintf(`{"correct":true,"previousId":"%s","profile":%s}`, aid, strings.Replace(profile, "Рисовать портреты", "Написать книгу", 1))
	revised := owner.expect(t, 202, "POST", "/analyses", correction)
	var version struct{ ID string }
	check(json.Unmarshal([]byte(revised), &version))
	if version.ID == aid {
		t.Fatal("correction overwrote history")
	}
	check(worker.Once(ctx))
	owner.expect(t, 200, "GET", path+"/full", "")
	owner.expect(t, 404, "GET", "/analyses/"+version.ID+"/full", "")
	for id, title := range map[string]string{aid: "Мой год в рисунках", version.ID: "Год моих историй"} {
		result.Result.Year = nil
		check(json.Unmarshal([]byte(owner.expect(t, 200, "GET", "/analyses/"+id, "")), &result))
		if result.Result.Year == nil || result.Result.Year.Title != title {
			t.Fatalf("year does not match profile revision for %s", id)
		}
	}
	owner.expect(t, 409, "POST", "/analyses", strings.Replace(correction, "Написать книгу", "Другая цель", 1))
	if owner.request("POST", "/analyses", payload, key).Body.String() != first.Body.String() {
		t.Fatal("lost original key")
	}
	if !strings.Contains(owner.expect(t, 200, "GET", "/me", ""), version.ID) {
		t.Fatal("stale replay changed current")
	}
	if !strings.Contains(owner.expect(t, 200, "POST", "/me/export", "{}"), "Написать книгу") {
		t.Fatal("incomplete export")
	}
	owner.expect(t, 200, "DELETE", "/me", `{"confirm":true}`)
	owner.expect(t, 401, "GET", path, "")
	other.expect(t, 200, "POST", "/auth/logout", "{}")
	other.expect(t, 401, "GET", "/me", "")
}
