//go:build integration

package httpapi

import (
	"context"
	"crypto/hmac"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"alter/internal/auth"
	"alter/internal/config"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/time/rate"
)

type testMailbox struct {
	code, recipient string
	fail            bool
}

func (m *testMailbox) SendCode(_ context.Context, to, code string) error {
	m.recipient, m.code = to, code
	if m.fail {
		return errors.New("simulated mail rejection")
	}
	return nil
}
func challengeRequest(t *testing.T, fn http.HandlerFunc, payload any) *httptest.ResponseRecorder {
	t.Helper()
	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/auth/email", strings.NewReader(string(data)))
	w := httptest.NewRecorder()
	fn(w, r)
	return w
}
func TestEmailDisabled(t *testing.T) {
	s := server{}
	for _, fn := range []http.HandlerFunc{s.emailStart, s.emailVerify} {
		if challengeRequest(t, fn, obj{}).Code != 503 {
			t.Fatal("unconfigured email endpoints enabled")
		}
	}
}
func TestEmailChallenges(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to an isolated migrated test database")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasSuffix(cfg.ConnConfig.Database, "_test") {
		t.Fatal("isolated *_test database required")
	}
	ctx := t.Context()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal("test database unavailable")
	}
	defer pool.Close()
	for _, name := range []string{"concurrent", "expired", "attempts", "delivery error", "rate", "identity"} {
		t.Run(name, func(t *testing.T) {
			inbox := &testMailbox{fail: name == "delivery error"}
			s := server{pool: pool, cfg: config.Config{TTL: time.Hour}, mailer: inbox, emailKey: []byte(auth.Token()), limits: make(map[string]*rate.Limiter)}
			recipient := uuid.NewString() + "@example.invalid"
			defer func() {
				if _, err := pool.Exec(ctx, `DELETE FROM auth_challenges WHERE destination=$1`, recipient); err != nil {
					t.Error(err)
				}
				if _, err := pool.Exec(ctx, `DELETE FROM users WHERE id IN (SELECT user_id FROM identities WHERE provider='email' AND provider_user_id=$1)`, recipient); err != nil {
					t.Error(err)
				}
			}()
			issue := func() (uuid.UUID, string) {
				w := challengeRequest(t, s.emailStart, obj{"email": recipient})
				var out struct {
					ID uuid.UUID `json:"challengeId"`
				}
				if w.Code != 202 || json.Unmarshal(w.Body.Bytes(), &out) != nil || out.ID == uuid.Nil || inbox.recipient != recipient || !codePattern.MatchString(inbox.code) {
					t.Fatal("invalid start response", w.Code)
				}
				if w.Body.String() != fmt.Sprintf("{\"challengeId\":\"%s\"}\n", out.ID) {
					t.Fatal("unexpected response fields")
				}
				return out.ID, inbox.code
			}
			id, code := issue()
			verify := func(guess string) *httptest.ResponseRecorder {
				return challengeRequest(t, s.emailVerify, obj{"challengeId": id, "code": guess})
			}
			if inbox.fail {
				if verify(code).Code != 401 {
					t.Fatal("failed delivery left a valid code")
				}
				return
			}
			var stored []byte
			if e := pool.QueryRow(ctx, "SELECT digest FROM auth_challenges WHERE id=$1", id).Scan(&stored); e != nil || len(stored) != 32 || !hmac.Equal(stored, s.emailDigest(id, recipient, code)) {
				t.Fatal("unexpected digest")
			}
			switch name {
			case "concurrent":
				received := make(chan int, 2)
				for range 2 {
					payload := fmt.Sprintf(`{"challengeId":"%s","code":"%s"}`, id, code)
					go func() {
						w := httptest.NewRecorder()
						s.emailVerify(w, httptest.NewRequest("POST", "/auth/email/verify", strings.NewReader(payload)))
						received <- w.Code
					}()
				}
				a, b := <-received, <-received
				if !((a == 200 && b == 401) || (a == 401 && b == 200)) {
					t.Fatal(a, b)
				}
				if verify(code).Code != 401 {
					t.Fatal("code replay accepted")
				}
			case "expired":
				if _, e := pool.Exec(ctx, "UPDATE auth_challenges SET expires_at=now()-interval '1 second' WHERE id=$1", id); e != nil {
					t.Fatal(e)
				}
				if verify(code).Code != 401 {
					t.Fatal("expired challenge accepted")
				}
			case "attempts":
				wrong := "00000000"
				if wrong == code {
					wrong = "11111111"
				}
				for range 5 {
					if verify(wrong).Code != 401 {
						t.Fatal("wrong code accepted")
					}
				}
				if verify(code).Code != 401 {
					t.Fatal("exhausted challenge accepted")
				}
			case "rate":
				issue()
				issue()
				if challengeRequest(t, s.emailStart, obj{"email": recipient}).Code != 429 {
					t.Fatal("missing recipient rate limit")
				}
			case "identity":
				var owner uuid.UUID
				for i := range 2 {
					if i > 0 {
						id, code = issue()
					}
					response := verify(code)
					cookies := response.Result().Cookies()
					if response.Code != 200 || len(cookies) != 1 || !cookies[0].HttpOnly {
						t.Fatal("missing session cookie")
					}
					var uid uuid.UUID
					if e := pool.QueryRow(ctx, "SELECT user_id FROM sessions WHERE channel='email' AND token_hash=$1", auth.Digest(cookies[0].Value)).Scan(&uid); e != nil {
						t.Fatal(e)
					}
					if i > 0 && owner != uid {
						t.Fatal("duplicate account")
					}
					owner = uid
				}
			}
		})
	}
}
func TestSMTPFromEnv(t *testing.T) {
	for k, v := range map[string]string{"SMTP_ENABLED": "true", "SMTP_HOST": "smtp.example.invalid", "SMTP_PORT": "587", "SMTP_USER": "fixture", "SMTP_PASSWORD": "fixture", "SMTP_FROM": "demo@example.invalid", "EMAIL_CODE_KEY": auth.Token()} {
		t.Setenv(k, v)
	}
	c, key, err := SMTPFromEnv()
	if err != nil || len(key) < 32 || c == nil {
		t.Fatal("invalid configuration")
	}
	// Reject invalid inputs before any network call.
	if !errors.Is(c.SendCode(t.Context(), "user@example.invalid\r\nBcc: other@example.invalid", "00000001"), errDelivery) {
		t.Fatal("malformed email accepted")
	}
	for k, v := range map[string]string{"EMAIL_CODE_KEY": "weak", "SMTP_PORT": "25", "SMTP_HOST": "https://example.invalid", "SMTP_FROM": "not an email", "SMTP_ENABLED": "false", "SMTP_PASSWORD": ""} {
		t.Run(k, func(t *testing.T) {
			t.Setenv(k, v)
			if _, _, err := SMTPFromEnv(); !errors.Is(err, errEmailConfig) {
				t.Fatal("invalid SMTP config")
			}
		})
	}
}

func TestEmailProductionSession(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated test database")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasSuffix(cfg.ConnConfig.Database, "_test") {
		t.Fatal("requires isolated *_test database")
	}
	ctx := t.Context()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	inbox := &testMailbox{}
	h := New(config.Config{Production: true, Email: true, TTL: time.Hour, Origin: config.SiteOrigin}, pool, EmailDelivery{Sender: inbox, Key: []byte(auth.Token())})
	recipient := uuid.NewString() + "@example.invalid"
	defer func() {
		if _, err := pool.Exec(ctx, "DELETE FROM auth_challenges WHERE destination=$1", recipient); err != nil {
			t.Error(err)
		}
		if _, err := pool.Exec(ctx, "DELETE FROM users WHERE id IN (SELECT user_id FROM identities WHERE provider='email' AND provider_user_id=$1)", recipient); err != nil {
			t.Error(err)
		}
	}()
	call := func(want int, method, path, from string, body obj, cookie *http.Cookie) *httptest.ResponseRecorder {
		t.Helper()
		payload, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		request := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(string(payload)))
		request.Header.Set("X-Alter", "1")
		request.Header.Set("Origin", from)
		request.Header.Set("X-Alter-Client-IP", "192.0.2.2")
		if cookie != nil {
			request.AddCookie(cookie)
		}
		response := httptest.NewRecorder()
		h.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("%s returned %d (want %d)", path, response.Code, want)
		}
		return response
	}
	const start = "/auth/email/start"
	const verify = "/auth/email/verify"
	from := config.SiteOrigin
	form := obj{"email": recipient}
	call(403, "POST", start, "https://other.invalid", form, nil)
	if inbox.recipient != "" {
		t.Fatal("email dispatched cross-origin")
	}
	call(404, "POST", "/auth/dev", from, obj{}, nil)
	var current *http.Cookie
	for i := range 2 {
		first := call(202, "POST", start, from, form, current)
		var ch struct {
			ID uuid.UUID `json:"challengeId"`
		}
		if err := json.Unmarshal(first.Body.Bytes(), &ch); err != nil || ch.ID == uuid.Nil {
			t.Fatal("missing challenge")
		}
		verified := obj{"challengeId": ch.ID, "code": inbox.code}
		signed := call(200, "POST", verify, from, verified, current)
		cookies := signed.Result().Cookies()
		if len(cookies) != 1 || cookies[0].Name != "__Host-alter_session" || cookies[0].Domain != "" || cookies[0].Path != "/" || cookies[0].SameSite != http.SameSiteLaxMode || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].MaxAge != 3600 {
			t.Fatal("unsafe session cookie")
		}
		next := cookies[0]
		if current != nil {
			if next.Value == current.Value {
				t.Fatal("session not rotated")
			}
			call(401, "GET", "/me", from, nil, current)
		}
		current = next
		call(401, "POST", verify, from, verified, current)
		me := call(200, "GET", "/me", from, nil, current)
		var profile struct {
			Consent bool
			Channel string
		}
		if err := json.Unmarshal(me.Body.Bytes(), &profile); err != nil || profile.Channel != "email" || profile.Consent != (i == 1) {
			t.Fatal("incorrect account or consent")
		}
		if i == 0 {
			call(400, "POST", "/me/consents", from, obj{"accepted": true, "adult": true, "version": "local-1"}, current)
			call(200, "POST", "/me/consents", from, obj{"accepted": true, "adult": true, "version": config.PublicConsent}, current)
		}
	}
	logout := call(200, "POST", "/auth/logout", from, obj{}, current)
	cleared := logout.Result().Cookies()
	if len(cleared) != 1 || cleared[0].MaxAge != -1 || cleared[0].Name != current.Name || !cleared[0].Secure {
		t.Fatal("cookie not cleared")
	}
	call(401, "GET", "/me", from, nil, current)
}
