//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	db "alter/db/generated"
	"alter/internal/auth"
	"alter/internal/config"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/time/rate"
)

const checkoutURL = "https://pay.example.invalid/checkout"

// No network access. The fake gateway still sees the complete serialized request.
type shopTest struct {
	afterStatus                                     func()
	t                                               *testing.T
	s                                               *server
	router                                          http.Handler
	user, aid, other, tx, order                     uuid.UUID
	token, otherToken, channelToken, status, method string
	posts, gets                                     atomic.Int32
	lost, early                                     bool
}

func (f *shopTest) RoundTrip(r *http.Request) (*http.Response, error) {
	c := f.s.cfg.Payment
	if r.Header.Get("X-MerchantId") != c.MerchantID || r.Header.Get("X-Secret") != c.Secret || r.URL.Host != "api.payplatform.cc" {
		f.t.Error("bad gateway credentials")
	}
	var data string
	switch r.Method {
	case "POST":
		f.posts.Add(1)
		var in struct {
			Payload, Return, FailedURL string
			PaymentMethod              int
			PaymentDetails             struct {
				Amount   json.RawMessage
				Currency string
			}
			Metadata map[string]string
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			f.t.Error(err)
			return nil, err
		}
		f.order = uuid.MustParse(in.Payload)
		if r.URL.Path != "/transaction/process" || in.PaymentMethod != 2 || string(in.PaymentDetails.Amount) != "150.00" || in.PaymentDetails.Currency != "RUB" ||
			in.Return != f.s.cfg.Origin+"/app?order="+in.Payload || in.Return != in.FailedURL || in.Metadata["user_email"] != f.user.String()+"@example.invalid" ||
			in.Metadata["userId"] != f.user.String() {
			f.t.Error("incorrect invoice or callback address")
		}
		if f.early {
			f.notify("CONFIRMED")
		}
		if f.lost {
			return nil, io.ErrUnexpectedEOF
		}
		data = fmt.Sprintf(`{"transactionId":"%s","merchantId":"%s","status":"PENDING","redirect":"%s","paymentMethod":"SBPQR"}`, f.tx, c.MerchantID, checkoutURL)
	case "GET":
		f.gets.Add(1)
		if r.URL.Path != "/transaction/"+f.tx.String() {
			f.t.Error("checking wrong transaction")
		}
		if f.status == "" {
			return nil, io.ErrUnexpectedEOF
		}
		data = fmt.Sprintf(`{"id":"%s","mechantId":"%s","payload":"%s","status":"%s","paymentMethod":"%s","paymentDetails":{"amount":150.00,"currency":"RUB"}}`, f.tx, c.MerchantID, f.order, f.status, f.method)
		if f.afterStatus != nil {
			hook := f.afterStatus
			f.afterStatus = nil
			hook()
		}
	default:
		f.t.Errorf("unexpected method %s", r.Method)
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data)), Header: make(http.Header)}, nil
}

func newShopTest(t *testing.T) *shopTest {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated migrated database")
	}
	opts, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasSuffix(opts.ConnConfig.Database, "_test") {
		t.Fatal("requires _test database")
	}
	pool, err := pgxpool.NewWithConfig(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	f := &shopTest{t: t, user: uuid.New(), other: uuid.New(), aid: uuid.New(), tx: uuid.New(), token: auth.Token(), otherToken: auth.Token(), channelToken: auth.Token(), method: "SBPQR"}
	cfg := config.Config{Production: true, Origin: "https://bostoncrew.ru", ReportMinor: 15000, Payment: config.PaymentConfig{
		Enabled: true, BaseURL: "https://api.payplatform.cc", Method: 2, MerchantID: uuid.NewString(), Secret: "fixture-secret"}}
	s := &server{pool: pool, q: db.New(pool), cfg: cfg, paymentTransport: f, limits: make(map[string]*rate.Limiter)}
	f.s = s
	router := chi.NewRouter()
	router.Use(s.guard)
	router.Post("/webhooks/platega", s.plategaWebhook)
	router.Group(func(r chi.Router) {
		r.Use(s.session, s.consented)
		r.Post("/api/v1/orders", s.order)
		r.Get("/api/v1/orders/{id}", s.orderStatus)
	})
	f.router = router
	t.Cleanup(func() {
		for _, q := range []string{"DELETE FROM users WHERE id=$1 OR id=$2", "DELETE FROM platega_events WHERE order_id IN (SELECT order_id FROM platega_attempts WHERE merchant_id=$1)", "DELETE FROM platega_attempts WHERE merchant_id=$1"} {
			args := []any{cfg.Payment.MerchantID}
			if strings.Contains(q, "$2") {
				args = []any{f.user, f.other}
			}
			if _, e := pool.Exec(context.Background(), q, args...); e != nil {
				t.Error(e)
			}
		}
	})
	f.exec("INSERT INTO users(id) VALUES($1),($2)", f.user, f.other)
	f.exec("INSERT INTO identities VALUES('email',$1,$2)", f.user.String()+"@example.invalid", f.user)
	f.exec("INSERT INTO user_consents(user_id,version,adult) VALUES($1,$3,true),($2,$3,true)", f.user, f.other, config.PublicConsent)
	f.exec(`INSERT INTO sessions VALUES($1,$2,'email',now()+interval '1 hour'),($3,$4,'email',now()+interval '1 hour'),($5,$2,'telegram',now()+interval '1 hour')`,
		auth.Digest(f.token), f.user, auth.Digest(f.otherToken), f.other, auth.Digest(f.channelToken))
	f.exec(`INSERT INTO analyses(id,user_id,revision,profile,result) VALUES($1,$2,gen_random_uuid(),'{}','{"headline":"Работа","safety":false}')`, f.aid, f.user)
	f.exec("INSERT INTO jobs(analysis_id,status) VALUES($1,'ready')", f.aid)
	return f
}
func (f *shopTest) exec(q string, args ...any) {
	f.t.Helper()
	if _, err := f.s.pool.Exec(f.t.Context(), q, args...); err != nil {
		f.t.Fatal(err)
	}
}
func (f *shopTest) check(n int, q string, args ...any) {
	f.t.Helper()
	var got int
	if err := f.s.pool.QueryRow(f.t.Context(), q, args...).Scan(&got); err != nil || got != n {
		f.t.Fatalf("%s got %d want %d err %v", q, got, n, err)
	}
}
func (f *shopTest) active(n int) {
	f.t.Helper()
	f.check(n, "SELECT count(*) FROM entitlements WHERE analysis_id=$1 AND revoked_at IS NULL", f.aid)
}
func (f *shopTest) call(code int, method, path, body, key, token string) obj {
	f.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	if path == "/webhooks/platega" {
		r.Header.Set("X-MerchantId", f.s.cfg.Payment.MerchantID)
		r.Header.Set("X-Secret", token)
	} else {
		r.Header.Set("Origin", f.s.cfg.Origin)
		r.Header.Set("X-Alter", "1")
		r.Header.Set("Idempotency-Key", key)
		r.AddCookie(&http.Cookie{Name: "__Host-alter_session", Value: token})
	}
	w := httptest.NewRecorder()
	f.router.ServeHTTP(w, r)
	var res obj
	if w.Code != code || json.Unmarshal(w.Body.Bytes(), &res) != nil {
		f.t.Errorf("%s %s got %d want %d: %s", method, path, w.Code, code, w.Body.String())
	}
	return res
}
func (f *shopTest) body() string {
	return fmt.Sprintf(`{"analysisId":"%s","sku":"LIFE_REPORT"}`, f.aid)
}
func (f *shopTest) create(key string) obj {
	return f.call(200, "POST", "/api/v1/orders", f.body(), key, f.token)
}
func (f *shopTest) read() obj {
	return f.call(200, "GET", "/api/v1/orders/"+f.order.String(), "", "", f.token)
}
func (f *shopTest) notice(status string) string {
	var fields string
	if status == "PARTIALLY_REFUNDED" {
		fields = fmt.Sprintf(`,"refundId":"%s","refundStatus":"Succeeded","refundAmount":30`, uuid.NewString())
	}
	return fmt.Sprintf(`{"id":"%s","payload":"%s","paymentMethod":2,"currency":"RUB","amount":150.00,"status":"%s"%s}`, f.tx, f.order, status, fields)
}
func (f *shopTest) notify(status string) {
	f.call(200, "POST", "/webhooks/platega", f.notice(status), "", f.s.cfg.Payment.Secret)
}

func TestPlategaLifecycle(t *testing.T) {
	f := newShopTest(t)
	key := uuid.NewString()
	for _, token := range []string{"", f.channelToken} {
		f.call(401, "POST", "/api/v1/orders", f.body(), key, token)
	}
	f.call(400, "POST", "/api/v1/orders", strings.Replace(f.body(), "}", `,"amount":1}`, 1), key, f.token)
	results := make(chan obj, 6)
	for i := range cap(results) {
		k := key
		if i%2 == 0 {
			k = uuid.NewString()
		}
		go func() { results <- f.create(k) }()
	}
	var orders []obj
	for range cap(results) {
		orders = append(orders, <-results)
	}
	for _, o := range orders {
		if o["id"] != f.order.String() || o["amount"] != float64(15000) || o["status"] != "pending" || o["unlocked"] != false || f.posts.Load() != 1 {
			t.Fatal("multiple or incorrect invoices", o, f.posts.Load())
		}
	}
	if res := f.create(key); res["redirect"] != checkoutURL {
		t.Fatal("cannot resume checkout", res)
	}
	f.call(404, "GET", "/api/v1/orders/"+f.order.String(), "", "", f.otherToken)
	body := f.notice("CONFIRMED")
	f.call(403, "POST", "/webhooks/platega", body, "", "forged")
	for _, pair := range [][2]string{{"150.00", "149.99"}, {"RUB", "USD"}, {f.tx.String(), uuid.NewString()}, {`Method":2`, `Method":3`}} {
		f.call(409, "POST", "/webhooks/platega", strings.Replace(body, pair[0], pair[1], 1), "", f.s.cfg.Payment.Secret)
	}
	if f.gets.Load() != 0 {
		t.Fatal("invalid notification caused remote request")
	}
	f.notify("CONFIRMED")
	f.active(0)
	f.status = "CONFIRMED"
	f.method = "OTHER"
	f.notify("CONFIRMED")
	f.active(0)
	f.method = "SBPQR"
	if err := f.s.duePayments(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.active(1)
	f.notify("CONFIRMED")
	f.check(3, "SELECT deliveries FROM platega_events WHERE order_id=$1 AND kind='callback'", f.order)
	f.check(1, "SELECT count(*) FROM platega_events WHERE order_id=$1 AND kind='verified'", f.order)
	f.check(0, "SELECT count(*) FROM platega_links WHERE order_id=$1", f.order)
	if o := f.read(); o["unlocked"] != true || o["status"] != "fulfilled" || o["redirect"] != nil {
		t.Fatal(o)
	}
	for _, tc := range []struct {
		state  string
		active int
	}{{"DISPUTED", 0}, {"CONFIRMED", 1}, {"PARTIALLY_REFUNDED", 0}, {"CONFIRMED", 0}, {"CHARGEBACKED", 0}, {"CONFIRMED", 0}} {
		f.status = tc.state
		f.notify(tc.state)
		f.active(tc.active)
	}
	f.check(3000, "SELECT refund_minor FROM platega_events WHERE order_id=$1 AND kind='callback' AND status='PARTIALLY_REFUNDED'", f.order)
	f.exec("DELETE FROM users WHERE id=$1", f.user)
	f.notify("CONFIRMED")
	f.active(0)
	f.check(1, "SELECT count(*) FROM platega_attempts WHERE order_id=$1 AND remote_status='CHARGEBACKED'", f.order)
}

func TestPlategaUncertainResponse(t *testing.T) {
	f := newShopTest(t)
	f.lost = true
	if o := f.create(uuid.NewString()); o["status"] != "review" || o["redirect"] != nil {
		t.Fatal(o)
	}
	if o := f.create(uuid.NewString()); o["id"] != f.order.String() || f.posts.Load() != 1 {
		t.Fatal(o)
	}
	f.status = "CONFIRMED"
	f.notify("CONFIRMED")
	f.active(1)
}
func TestPlategaEarlyCallback(t *testing.T) {
	f := newShopTest(t)
	f.early = true
	f.status = "CONFIRMED"
	if o := f.create(uuid.NewString()); o["status"] != "fulfilled" || o["redirect"] != nil {
		t.Fatal(o)
	}
	f.active(1)
}
func TestPlategaCanceledThenConfirmed(t *testing.T) {
	f := newShopTest(t)
	key := uuid.NewString()
	f.create(key)
	first, firstTx := f.order, f.tx
	f.status = "CANCELED"
	if o := f.read(); o["status"] != "canceled" || o["redirect"] != nil {
		t.Fatal(o)
	}
	f.create(key)
	if f.posts.Load() != 1 {
		t.Fatal("replayed key started new payment")
	}
	f.tx = uuid.New()
	f.create(uuid.NewString())
	second, secondTx := f.order, f.tx
	if first == second || f.posts.Load() != 2 {
		t.Fatal("verified cancellation did not allow retry")
	}
	f.order, f.tx = first, firstTx
	f.status = "CONFIRMED"
	f.notify("CONFIRMED")
	f.active(1)
	f.order, f.tx = second, secondTx
	f.notify("CONFIRMED")
	f.active(1)
	f.order, f.tx = first, firstTx
	f.status = "CHARGEBACKED"
	f.notify("CHARGEBACKED")
	f.active(1)
	f.check(1, "SELECT count(*) FROM entitlements WHERE order_id=$1 AND revoked_at IS NULL", second)
	f.order, f.tx = second, secondTx
	f.notify("CHARGEBACKED")
	f.active(0)
}

// The GET in the browser began before the dispute and completed afterwards.
// Its formerly valid confirmation must not overwrite the newer notification.
func TestPlategaStaleVerification(t *testing.T) {
	f := newShopTest(t)
	f.create(uuid.NewString())
	f.status = "CONFIRMED"
	f.afterStatus = func() {
		f.status = "DISPUTED"
		f.notify(f.status)
	}
	if o := f.read(); o["status"] != "review" || o["redirect"] != nil || o["unlocked"] != false {
		t.Fatal(o)
	}
	f.active(0)
	f.status = "CONFIRMED"
	f.notify("CONFIRMED")
	f.active(1)
}

func TestPlategaAnalysisChecks(t *testing.T) {
	f := newShopTest(t)
	key := uuid.NewString()
	for _, q := range []string{
		"UPDATE jobs SET status='failed' WHERE analysis_id=$1",
		"UPDATE analyses SET result=jsonb_set(result,'{safety}','true') WHERE id=$1",
		"UPDATE jobs SET status='ready' WHERE analysis_id=$1",
		`UPDATE analyses SET result='{"safety":false,"headline":"Уточните цель"}' WHERE id=$1`,
		`UPDATE analyses SET result='{"safety":false,"headline":"Работа"}',is_current=false WHERE id=$1`,
	} {
		f.exec(q, f.aid)
		f.call(404, "POST", "/api/v1/orders", f.body(), key, f.token)
	}
	if f.posts.Load() != 0 {
		t.Fatal("unavailable analysis reached payment provider")
	}
	f.exec("UPDATE analyses SET is_current=true WHERE id=$1", f.aid)
	f.create(key)
	f.call(409, "POST", "/api/v1/orders", strings.Replace(f.body(), f.aid.String(), uuid.NewString(), 1), key, f.token)
	if f.posts.Load() != 1 {
		t.Fatal("idempotency key reused for another analysis")
	}
}
