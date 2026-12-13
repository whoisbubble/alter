package httpapi

import (
	"alter/internal/analysis"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"net/http"
	"time"
)

// Demo checkout can never confirm an external order. It reads no price or
// payment state from the request and is unavailable for messenger identities.
func (s *server) checkout(w http.ResponseWriter, r *http.Request) bool {
	u := me(r)
	if s.cfg.Production || u.Channel != "dev" {
		fail(w, 403)
		return false
	}
	if !s.allow("checkout:"+u.UserID.String(), 20) {
		fail(w, 429)
		return false
	}
	return true
}
func (s *server) order(w http.ResponseWriter, r *http.Request) {
	if s.cfg.Production {
		s.startPlatega(w, r)
		return
	}
	if !s.checkout(w, r) {
		return
	}
	key, err := uuid.Parse(r.Header.Get("Idempotency-Key"))
	var in struct {
		AnalysisID uuid.UUID
		SKU        string
	}
	if err != nil || key == uuid.Nil || !read(r, &in) || in.SKU != "LIFE_REPORT" {
		fail(w, 400)
		return
	}
	var id uuid.UUID
	var amount int64
	var status string
	err = s.pool.QueryRow(r.Context(), `INSERT INTO orders(user_id,analysis_id,sku,provider,currency,amount_minor,idempotency_key)
 SELECT a.user_id,a.id,'LIFE_REPORT','fixture','RUB',$3,$4 FROM analyses a
 WHERE a.user_id=$1 AND a.is_current AND a.id=$2 AND a.result->>'safety'='false' AND a.result->>'headline'<>'Уточните цель'
 ON CONFLICT(analysis_id,sku) WHERE provider='fixture' DO UPDATE SET sku=excluded.sku WHERE orders.provider='fixture' RETURNING id,amount_minor,status`, me(r).UserID, in.AnalysisID, s.cfg.ReportOffer(time.Now()).Amount, key).Scan(&id, &amount, &status)
	if err != nil {
		problem(w, err)
		return
	}
	send(w, 200, obj{"id": id, "amount": amount, "currency": "RUB", "status": status, "demo": true})
}
func (s *server) confirm(w http.ResponseWriter, r *http.Request) {
	if !s.checkout(w, r) {
		return
	}
	oid, err := uuid.Parse(chi.URLParam(r, "id"))
	var in struct{ Demo bool }
	if err != nil || !read(r, &in) || !in.Demo {
		fail(w, 400)
		return
	}
	uid := me(r).UserID
	ctx := r.Context()
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var status string
		var aid uuid.UUID
		e := tx.QueryRow(ctx, `SELECT o.status,o.analysis_id FROM orders o JOIN analyses a ON a.id=o.analysis_id
 WHERE o.id=$1 AND o.user_id=$2 AND a.is_current AND o.provider='fixture' AND o.sku='LIFE_REPORT' AND a.result->>'safety'='false'
 AND a.result->>'headline'<>'Уточните цель' FOR UPDATE OF o`, oid, uid).Scan(&status, &aid)
		if e != nil {
			return e
		}
		if status == "fulfilled" {
			return nil
		}
		if status != "pending" {
			return errConflict
		}
		if _, e = tx.Exec(ctx, "INSERT INTO payment_events(order_id,event_key,status) VALUES($1,$2,'demo_confirmed')", oid, "demo:"+oid.String()); e != nil {
			return e
		}
		if _, e = tx.Exec(ctx, "INSERT INTO entitlements(order_id,user_id,analysis_id) VALUES($1,$2,$3)", oid, uid, aid); e != nil {
			return e
		}
		_, e = tx.Exec(ctx, "UPDATE orders SET status='fulfilled' WHERE id=$1", oid)
		return e
	})
	if errors.Is(err, errConflict) {
		fail(w, 409)
		return
	}
	if err != nil {
		problem(w, err)
		return
	}
	send(w, 200, obj{"demo": true, "unlocked": true})
}
func (s *server) full(w http.ResponseWriter, r *http.Request) {
	var profile analysis.Profile
	var plan analysis.Plan
	var preview analysis.Result
	err := s.pool.QueryRow(r.Context(), `SELECT a.plan,a.result,a.profile FROM analyses a JOIN entitlements e ON e.analysis_id=a.id AND e.user_id=a.user_id
 WHERE a.id::text=$1 AND a.user_id=$2 AND e.revoked_at IS NULL AND a.result->>'safety'='false' AND a.result->>'headline'<>'Уточните цель'`, chi.URLParam(r, "id"), me(r).UserID).Scan(&plan, &preview, &profile)
	if err != nil {
		problem(w, err)
		return
	}
	full, err := profile.Expand(plan, preview)
	if err != nil {
		fail(w, 409)
		return
	}
	send(w, 200, full)
}
