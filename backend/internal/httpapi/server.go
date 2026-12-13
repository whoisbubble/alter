package httpapi

import (
	db "alter/db/generated"
	"alter/internal/auth"
	"alter/internal/config"
	"context"
	"encoding/json"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/time/rate"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"sync"
	"time"
)

const consentVersion = "local-1"

type obj = map[string]any
type server struct {
	paymentTransport http.RoundTripper
	mailer           CodeSender
	emailKey         []byte
	cfg              config.Config
	pool             *pgxpool.Pool
	q                *db.Queries
	mu               sync.Mutex
	limits           map[string]*rate.Limiter
}
type sessionKey struct{}

func me(r *http.Request) db.SessionRow { return r.Context().Value(sessionKey{}).(db.SessionRow) }
func send(w http.ResponseWriter, status int, v any) {
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Warn("write response failed")
	}
}
func fail(w http.ResponseWriter, status int) {
	messages := map[int]string{400: "Проверьте введённые данные.", 401: "Войдите снова, чтобы продолжить.", 403: "Действие недоступно.", 404: "Запись не найдена.", 409: "Состояние изменилось. Обновите страницу.", 429: "Слишком много запросов. Повторите позже.", 500: "Не удалось сохранить данные. Повторите попытку.", 503: "Сервис временно недоступен."}
	send(w, status, obj{"code": http.StatusText(status), "message": messages[status], "requestId": w.Header().Get("X-Request-ID")})
}
func read(r *http.Request, v any) bool {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	return dec.Decode(v) == nil && errors.Is(dec.Decode(new(any)), io.EOF)
}
func problem(w http.ResponseWriter, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404)
	} else {
		fail(w, 500)
	}
}
func (s *server) allow(key string, burst int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	l := s.limits[key]
	if l == nil {
		if len(s.limits) > 4096 {
			for k, x := range s.limits {
				if x.Tokens() >= float64(x.Burst()) {
					delete(s.limits, k)
				}
			}
			if len(s.limits) > 4096 {
				return false
			}
		}
		l = rate.NewLimiter(rate.Limit(float64(burst)/60), burst)
		s.limits[key] = l
	}
	return l.Allow()
}
func (s *server) consent() string {
	if s.cfg.Production {
		return config.PublicConsent
	}
	return consentVersion
}
func (s *server) cookieName() string {
	if s.cfg.Production {
		return "__Host-alter_session"
	}
	return "alter_session"
}
func (s *server) token(r *http.Request) []byte {
	c, e := r.Cookie(s.cookieName())
	if e != nil {
		return nil
	}
	return auth.Digest(c.Value)
}
func (s *server) session(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.token(r) == nil {
			fail(w, 401)
			return
		}
		user, err := s.q.Session(r.Context(), db.SessionParams{TokenHash: s.token(r), Version: s.consent()})
		if errors.Is(err, pgx.ErrNoRows) {
			fail(w, 401)
			return
		}
		if err != nil {
			fail(w, 503)
			return
		}
		if s.cfg.Production && user.Channel != "email" {
			fail(w, 401)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), sessionKey{}, user)))
	})
}
func (s *server) consented(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !me(r).Consent {
			fail(w, 403)
			return
		}
		next.ServeHTTP(w, r)
	})
}
func (s *server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("X-Request-ID", uuid.NewString())
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		r.Body = http.MaxBytesReader(w, r.Body, 16384)
		if s.cfg.Production {
			// Only the internal ingress can reach the API. Caddy replaces this
			// single-valued header, including in the existing proxy topology.
			if ip, e := netip.ParseAddr(r.Header.Get("X-Alter-Client-IP")); e == nil && ip.Zone() == "" {
				r.RemoteAddr = net.JoinHostPort(ip.Unmap().String(), "0")
			}
		}
		webhook := s.cfg.Production && s.cfg.Payment.Enabled && r.Method == http.MethodPost && r.URL.Path == "/webhooks/platega" && r.URL.EscapedPath() == r.URL.Path
		if r.Method != "GET" && !webhook && (r.Header.Get("Origin") != s.cfg.Origin || r.Header.Get("X-Alter") != "1") {
			fail(w, 403)
			return
		}
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		slog.Info("http", "route", chi.RouteContext(r.Context()).RoutePattern(), "status", ww.Status(), "ms", time.Since(start).Milliseconds())
	})
}
func New(c config.Config, p *pgxpool.Pool, email ...EmailDelivery) http.Handler {
	s := &server{cfg: c, pool: p, q: db.New(p), limits: make(map[string]*rate.Limiter)}
	s.installEmail(email)
	router := chi.NewRouter()
	router.Use(s.guard, middleware.Timeout(12*time.Second))
	router.NotFound(func(w http.ResponseWriter, r *http.Request) { fail(w, 404) })
	if c.Production && c.Payment.Enabled {
		router.Post("/webhooks/platega", s.plategaWebhook)
	}
	router.Route("/api/v1", func(r chi.Router) {
		r.Get("/config", func(w http.ResponseWriter, r *http.Request) {
			data := obj{"offer": c.ReportOffer(time.Now()), "dev": !c.Production, "email": s.mailer != nil, "platega": c.Production && c.Payment.Enabled, "max": c.Max != "", "telegram": c.Telegram != "", "consent": s.consent()}
			if c.External {
				data["externalVersion"] = config.ExternalVersion
			}
			send(w, 200, data)
		})
		r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) { send(w, 200, obj{"ok": true}) })
		r.Get("/readyz", func(w http.ResponseWriter, r *http.Request) {
			if p.Ping(r.Context()) != nil {
				fail(w, 503)
				return
			}
			send(w, 200, obj{"ok": true})
		})
		r.Get("/research/sources", s.sources)
		r.Post("/auth/email/start", s.emailStart)
		r.Post("/auth/email/verify", s.emailVerify)
		if !c.Production {
			r.Post("/auth/{channel}", s.login)
		}
		r.Group(func(r chi.Router) {
			r.Use(s.session)
			r.Get("/me", s.account)
			r.Post("/me/consents", s.accept)
			r.Post("/auth/logout", s.logout)
			r.Delete("/me", s.delete)
			r.Post("/me/export", s.export)
			r.Group(func(r chi.Router) {
				r.Use(s.consented)
				r.Post("/onboarding/structure", s.structure)
				r.Get("/onboarding/draft", s.draft)
				r.Put("/onboarding/draft", s.save)
				r.Post("/analyses", s.analyze)
				r.Get("/analyses/{id}", s.result)
				r.Post("/analyses/{id}/retry", s.retry)
				r.Post("/analyses/{id}/card", s.card)
				r.Get("/analyses/{id}/full", s.full)
				r.Post("/orders", s.order)
				if !c.Production {
					r.Post("/orders/{id}/demo-confirm", s.confirm)
				} else if c.Payment.Enabled {
					r.Get("/orders/{id}", func(w http.ResponseWriter, r *http.Request) {
						if r.Header.Get("X-Alter") != "1" {
							fail(w, 403)
							return
						}
						s.orderStatus(w, r)
					})
				}
			})
		})
	})
	return router
}
func (s *server) login(w http.ResponseWriter, r *http.Request) {
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	if !s.allow("login:"+ip, 30) {
		fail(w, 429)
		return
	}
	var input struct {
		InitData string `json:"initData"`
	}
	if !read(r, &input) {
		fail(w, 400)
		return
	}
	channel := chi.URLParam(r, "channel")
	var id string
	var err error
	switch channel {
	case "dev":
		id = uuid.NewString()
	case "telegram":
		id, err = auth.Telegram(input.InitData, s.cfg.Telegram, time.Now())
	case "max":
		id, err = auth.Max(input.InitData, s.cfg.Max, time.Now())
	default:
		fail(w, 404)
		return
	}
	if err != nil {
		fail(w, 401)
		return
	}
	s.createSession(w, r, channel, id)
}
func (s *server) createSession(w http.ResponseWriter, r *http.Request, channel, id string) {
	ctx := r.Context()
	secret := auth.Token()
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Serialize first login for this verified identity, including concurrent browser tabs.
		if _, e := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", channel+":"+id); e != nil {
			return e
		}
		var uid uuid.UUID
		e := tx.QueryRow(ctx, "SELECT user_id FROM identities WHERE provider=$1 AND provider_user_id=$2", channel, id).Scan(&uid)
		if errors.Is(e, pgx.ErrNoRows) {
			if e = tx.QueryRow(ctx, "INSERT INTO users DEFAULT VALUES RETURNING id").Scan(&uid); e != nil {
				return e
			}
			_, e = tx.Exec(ctx, "INSERT INTO identities VALUES($1,$2,$3)", channel, id, uid)
		}
		if e != nil {
			return e
		}
		if _, e = tx.Exec(ctx, "DELETE FROM sessions WHERE token_hash=$1", s.token(r)); e != nil {
			return e
		}
		_, e = tx.Exec(ctx, "INSERT INTO sessions VALUES($1,$2,$3,$4)", auth.Digest(secret), uid, channel, time.Now().Add(s.cfg.TTL))
		return e
	})
	if err != nil {
		fail(w, 500)
		return
	}
	s.cookie(w, secret, int(s.cfg.TTL.Seconds()))
	send(w, 200, obj{"ok": true})
}
func (s *server) cookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: s.cookieName(), Secure: s.cfg.Production, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: age})
}
func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if _, err := s.pool.Exec(r.Context(), "DELETE FROM sessions WHERE token_hash=$1", s.token(r)); err != nil {
		fail(w, 500)
		return
	}
	s.cookie(w, "", -1)
	send(w, 200, obj{"ok": true})
}
func (s *server) account(w http.ResponseWriter, r *http.Request) {
	u := me(r)
	var id string
	if err := s.pool.QueryRow(r.Context(), "SELECT id::text FROM analyses WHERE user_id=$1 AND is_current", u.UserID).Scan(&id); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		fail(w, 500)
		return
	}
	var purchases json.RawMessage
	if err := s.pool.QueryRow(r.Context(), `SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'headline',a.result->>'headline') ORDER BY e.granted_at DESC),'[]'::jsonb)
 FROM entitlements e JOIN analyses a ON a.id=e.analysis_id WHERE e.user_id=$1 AND e.revoked_at IS NULL`, u.UserID).Scan(&purchases); err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, obj{"purchases": purchases, "consent": u.Consent, "channel": u.Channel, "analysis": id})
}
func (s *server) accept(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Adult, Accepted bool
		Version         string
	}
	if !read(r, &in) || !in.Adult || !in.Accepted || in.Version != s.consent() {
		fail(w, 400)
		return
	}
	_, err := s.pool.Exec(r.Context(), "INSERT INTO user_consents(user_id,version,adult) VALUES($1,$2,true) ON CONFLICT DO NOTHING", me(r).UserID, in.Version)
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, obj{"ok": true})
}
func (s *server) delete(w http.ResponseWriter, r *http.Request) {
	var in struct{ Confirm bool }
	if !read(r, &in) || !in.Confirm {
		fail(w, 400)
		return
	}
	if _, err := s.pool.Exec(r.Context(), "DELETE FROM users WHERE id=$1", me(r).UserID); err != nil {
		fail(w, 500)
		return
	}
	s.cookie(w, "", -1)
	send(w, 200, obj{"ok": true})
}
func (s *server) export(w http.ResponseWriter, r *http.Request) {
	if !s.allow("export:"+me(r).UserID.String(), 6) {
		fail(w, 429)
		return
	}
	var data json.RawMessage
	err := s.pool.QueryRow(r.Context(), `SELECT jsonb_build_object('created',u.created_at,'draft',to_jsonb(d),'orders',(SELECT jsonb_agg(o) FROM orders o WHERE o.user_id=u.id),'access',(SELECT jsonb_agg(e) FROM entitlements e WHERE e.user_id=u.id),'analyses',(SELECT coalesce(jsonb_agg(a ORDER BY a.created_at DESC),'[]'::jsonb) FROM analyses a WHERE a.user_id=u.id),
 'consents',(SELECT jsonb_agg(c) FROM user_consents c WHERE c.user_id=u.id),'identity',(SELECT jsonb_agg(i) FROM identities i WHERE i.user_id=u.id))
 FROM users u LEFT JOIN onboarding_drafts d ON u.id=d.user_id WHERE u.id=$1`, me(r).UserID).Scan(&data)
	if err != nil {
		problem(w, err)
		return
	}
	send(w, 200, data)
}
