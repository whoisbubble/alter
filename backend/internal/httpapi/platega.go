package httpapi

import (
	"context"
	"crypto/tls"
	"errors"
	"net/http"
	"time"

	"alter/internal/billing/provider"
	"alter/internal/config"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// No environment proxy, credentials forwarded across origins, or browser-provided endpoints.
var paymentHTTP = &http.Transport{
	TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
	MaxResponseHeaderBytes: 16 << 10,
	IdleConnTimeout:        45 * time.Second,
	MaxConnsPerHost:        12,
}

func (s *server) gateway(id uuid.UUID) provider.Platega {
	c := s.cfg.Payment
	redirect := s.cfg.Origin + "/app?order=" + id.String()
	tr := s.paymentTransport
	if tr == nil {
		tr = paymentHTTP
	}
	return provider.Platega{Transport: tr, BaseURL: c.BaseURL, MerchantID: c.MerchantID, Secret: c.Secret,
		Method: c.Method, ReturnURL: redirect, FailureURL: redirect}
}

func enabledPayment(c config.Config) bool {
	return c.Production && c.Payment.Enabled && c.Origin == "https://bostoncrew.ru"
}

func (s *server) canPay(w http.ResponseWriter, r *http.Request, kind string, limit int) bool {
	if !enabledPayment(s.cfg) || me(r).Channel != "email" {
		fail(w, 403)
		return false
	}
	if !s.allow(kind+":"+me(r).UserID.String(), limit) {
		fail(w, 429)
		return false
	}
	return true
}

func (s *server) startPlatega(w http.ResponseWriter, r *http.Request) {
	if !s.canPay(w, r, "checkout", 12) {
		return
	}
	key, err := uuid.Parse(r.Header.Get("Idempotency-Key"))
	var in struct {
		AnalysisID uuid.UUID
		SKU        string
	}
	if err != nil || key == uuid.Nil || !read(r, &in) || in.AnalysisID == uuid.Nil || in.SKU != "LIFE_REPORT" {
		fail(w, 400)
		return
	}
	uid := me(r).UserID
	order, fresh, err := s.reservePayment(r.Context(), uid, in.AnalysisID, key)
	if errors.Is(err, errConflict) {
		fail(w, 409)
		return
	}
	if err != nil {
		problem(w, err)
		return
	}
	if fresh {
		// Committing the attempt BEFORE calling out avoids issuing another payment
		// when the process loses the provider response or the client disconnects.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 9*time.Second)
		defer cancel()
		checkout, createErr := s.gateway(order.ID).Create(ctx, order)
		if createErr != nil {
			_, err = s.pool.Exec(ctx, `UPDATE platega_attempts SET remote_status='UNKNOWN' WHERE order_id=$1 AND transaction_id IS NULL AND candidate_id IS NULL`, order.ID)
		} else {
			err = s.storeLink(ctx, order.ID, checkout)
		}
		if err != nil {
			fail(w, 503)
			return
		}
	}
	s.writeOrder(w, r, uid, order.ID)
}

func (s *server) reservePayment(ctx context.Context, user, aid, key uuid.UUID) (provider.Order, bool, error) {
	c := s.cfg.Payment
	order := provider.Order{ID: uuid.New(), UserID: user, SKU: "LIFE_REPORT", Channel: "web", Currency: "RUB", Amount: s.cfg.ReportOffer(time.Now()).Amount}
	fresh := false
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Match analysis edits/deletion and lock one buyer, never the entire shop.
		err := tx.QueryRow(ctx, `SELECT i.provider_user_id FROM users u JOIN identities i ON i.user_id=u.id AND i.provider='email' WHERE u.id=$1 FOR UPDATE OF u`, user).Scan(&order.BuyerEmail)
		if err != nil {
			return err
		}
		if _, ok := mailbox(order.BuyerEmail); !ok {
			return errConflict
		}
		var oldID, oldAnalysis uuid.UUID
		var source string
		err = tx.QueryRow(ctx, `SELECT id,analysis_id,provider FROM orders WHERE user_id=$1 AND
    (idempotency_key=$2 OR (analysis_id=$3 AND sku='LIFE_REPORT' AND status<>'canceled'))
    ORDER BY (idempotency_key=$2) DESC,(status='fulfilled') DESC,created_at DESC LIMIT 1 FOR UPDATE`, user, key, aid).Scan(&oldID, &oldAnalysis, &source)
		if err == nil {
			if oldAnalysis != aid || source != "platega" {
				return errConflict
			}
			order.ID = oldID
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		tag, err := tx.Exec(ctx, `INSERT INTO orders(id,user_id,analysis_id,sku,provider,currency,amount_minor,idempotency_key)
    SELECT $1,a.user_id,a.id,'LIFE_REPORT','platega','RUB',$4,$5 FROM analyses a JOIN jobs j ON j.analysis_id=a.id
    WHERE a.user_id=$2 AND a.id=$3 AND a.is_current AND j.status='ready'
    AND a.result->>'safety'='false' AND a.result->>'headline'<>'Уточните цель'`, order.ID, user, aid, order.Amount, key)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return pgx.ErrNoRows
		}
		fresh = true
		_, err = tx.Exec(ctx, `INSERT INTO platega_attempts(order_id,merchant_id,amount_minor,method) VALUES ($1,$2,$3,$4)`, order.ID, c.MerchantID, order.Amount, c.Method)
		return err
	})
	return order, fresh, err
}

func (s *server) storeLink(ctx context.Context, id uuid.UUID, f provider.Checkout) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var status string
		err := tx.QueryRow(ctx, `UPDATE platega_attempts SET transaction_id=$2,method_name=$3,candidate_id=NULL,
       remote_status=CASE WHEN remote_status IN ('CREATING','UNKNOWN') THEN 'PENDING' ELSE remote_status END,
       next_check=COALESCE(next_check,now()+interval '30 seconds'),revision=revision+1
       WHERE order_id=$1 AND (transaction_id IS NULL OR transaction_id=$2) RETURNING remote_status`, id, f.TransactionID, f.MethodName).Scan(&status)
		if err != nil {
			return err
		}
		// An authenticated callback may have settled this order before Create returned.
		if status == "PENDING" {
			_, err = tx.Exec(ctx, `INSERT INTO platega_links(order_id,redirect)
        SELECT id,$2 FROM orders WHERE id=$1 AND status='pending'`, id, f.URL)
		}
		return err
	})
}

func (s *server) orderStatus(w http.ResponseWriter, r *http.Request) {
	if !s.canPay(w, r, "payment-status", 60) {
		return
	}
	oid, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		fail(w, 404)
		return
	}
	uid := me(r).UserID
	var refresh bool
	err = s.pool.QueryRow(r.Context(), `SELECT (p.checked_at IS NULL OR p.checked_at < now()-interval '2 seconds')
    AND p.remote_status NOT IN ('CHARGEBACKED','CANCELED') AND COALESCE(p.transaction_id,p.candidate_id) IS NOT NULL
    FROM orders o JOIN platega_attempts p ON p.order_id=o.id WHERE o.id=$1 AND o.user_id=$2 AND o.provider='platega'`, oid, uid).Scan(&refresh)
	if err != nil {
		problem(w, err)
		return
	}
	if refresh {
		// Network errors leave the last independently verified status intact.
		_ = s.reconcile(r.Context(), oid)
	}
	s.writeOrder(w, r, uid, oid)
}

func (s *server) writeOrder(w http.ResponseWriter, r *http.Request, user, id uuid.UUID) {
	var amount int64
	var status, redirect string
	var aid uuid.UUID
	var unlocked bool
	err := s.pool.QueryRow(r.Context(), `SELECT o.amount_minor,o.analysis_id,
     CASE WHEN p.remote_status='UNKNOWN' OR (p.remote_status='CREATING' AND p.created_at<now()-interval '15 seconds') THEN 'review' ELSE o.status END,
     COALESCE(l.redirect,''),EXISTS(SELECT 1 FROM entitlements e WHERE e.analysis_id=o.analysis_id AND e.user_id=o.user_id AND e.revoked_at IS NULL)
    FROM orders o JOIN platega_attempts p ON p.order_id=o.id LEFT JOIN platega_links l ON l.order_id=o.id
    WHERE o.id=$1 AND o.user_id=$2 AND o.provider='platega'`, id, user).Scan(&amount, &aid, &status, &redirect, &unlocked)
	if err != nil {
		problem(w, err)
		return
	}
	result := obj{"id": id, "analysisId": aid, "amount": amount, "currency": "RUB", "demo": false, "provider": "platega", "status": status, "unlocked": unlocked}
	if status == "pending" && !unlocked && provider.ValidPayURL(redirect) {
		result["redirect"] = redirect
	}
	send(w, 200, result)
}
