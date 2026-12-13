package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"alter/internal/billing/provider"
	"alter/internal/config"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// No identity fields are needed for processing refunds after account deletion.
type paymentSnapshot struct {
	id, merchant       uuid.UUID
	transaction        *uuid.UUID
	amount, revision   int64
	method             int
	methodName, remote string
}

func (p paymentSnapshot) invoice() provider.Order {
	return provider.Order{ID: p.id, Amount: p.amount, Currency: "RUB", Channel: "web", SKU: "LIFE_REPORT"}
}
func (s *server) snapshot(ctx context.Context, id uuid.UUID) (paymentSnapshot, error) {
	var p paymentSnapshot
	err := s.pool.QueryRow(ctx, `SELECT order_id,merchant_id,amount_minor,method,method_name,COALESCE(transaction_id,candidate_id),revision,remote_status
 FROM platega_attempts WHERE order_id=$1 AND merchant_id=$2`, id, s.cfg.Payment.MerchantID).Scan(&p.id, &p.merchant, &p.amount, &p.method, &p.methodName, &p.transaction, &p.revision, &p.remote)
	return p, err
}

// Persist an authenticated notification before acknowledging. Only reconciliation
// can bind the candidate ID and assign rights. A new notice invalidates any
// outstanding status request, including an out-of-order callback.
func (s *server) plategaWebhook(w http.ResponseWriter, r *http.Request) {
	if !enabledPayment(s.cfg) {
		fail(w, 404)
		return
	}
	n, err := s.gateway(uuid.Nil).ReadNotice(r)
	if err != nil {
		fail(w, 403)
		return
	}
	oid, err := uuid.Parse(n.Payload)
	if err != nil || oid == uuid.Nil {
		fail(w, 400)
		return
	}
	ctx := r.Context()
	p, err := s.snapshot(ctx, oid)
	if err != nil {
		problem(w, err)
		return
	}
	if !n.Matches(p.invoice(), p.method) || p.transaction != nil && *p.transaction != n.ID {
		fail(w, 409)
		return
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		tag, e := tx.Exec(ctx, `UPDATE platega_attempts SET candidate_id=CASE WHEN transaction_id IS NULL THEN $2::uuid END,
        revision=revision+1,next_check=now()
      WHERE order_id=$1 AND COALESCE(transaction_id,candidate_id,$2::uuid)=$2`, oid, n.ID)
		if e != nil {
			return e
		}
		if tag.RowsAffected() != 1 {
			return errConflict
		}
		key := "notice:" + n.ID.String() + ":" + n.Status + ":" + n.RefundID.String() + ":" + n.RefundStatus
		_, e = tx.Exec(ctx, `INSERT INTO platega_events(event_key,order_id,transaction_id,kind,status,refund_id,refund_status,refund_minor)
      VALUES ($1,$2,$3,'callback',$4,NULLIF($5::uuid,'00000000-0000-0000-0000-000000000000'),NULLIF($6,''),NULLIF($7::bigint,0))
      ON CONFLICT(event_key) DO UPDATE SET deliveries=platega_events.deliveries+1,last_received_at=now()`,
			key, oid, n.ID, n.Status, n.RefundID, n.RefundStatus, n.RefundMinor)
		return e
	})
	if err != nil {
		if errors.Is(err, errConflict) {
			fail(w, 409)
		} else {
			fail(w, 503)
		}
		return
	}
	// A failed lookup remains due in the durable ledger for the API background worker.
	if err = s.reconcile(ctx, oid); err != nil {
		slog.Warn("payment verification queued", "order_id", oid)
	}
	send(w, 200, obj{"ok": true})
}

func (s *server) reconcile(ctx context.Context, id uuid.UUID) error {
	p, err := s.snapshot(ctx, id)
	if err != nil {
		return err
	}
	if p.transaction == nil {
		return provider.ErrUnknown
	}
	gateway := s.gateway(id)
	gateway.Method, gateway.MethodName = p.method, p.methodName
	// Do not hold an SQL connection or row lock while awaiting a remote response.
	state, err := gateway.Reconcile(ctx, p.invoice(), *p.transaction)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return p.apply(ctx, tx, state) })
}

func (p paymentSnapshot) apply(ctx context.Context, tx pgx.Tx, state string) error {
	// CHARGEBACKED is terminal. A verified late CONFIRMED after CANCELED is
	// allowed. DISPUTED can be settled either way. Never rollback to PENDING.
	if p.remote == "CHARGEBACKED" || (state == "PENDING" && p.remote != "PENDING" && p.remote != "UNKNOWN" && p.remote != "CREATING") {
		state = p.remote
	}
	if state == "CANCELED" && (p.remote == "CONFIRMED" || p.remote == "DISPUTED") {
		// A cancellation predating a late payment cannot undo that payment.
		state = p.remote
	}
	if p.remote == "PARTIALLY_REFUNDED" && state != "CHARGEBACKED" {
		state = p.remote
	}
	tag, err := tx.Exec(ctx, `UPDATE platega_attempts
   SET transaction_id=$2,candidate_id=NULL,remote_status=$3,checked_at=now(),revision=revision+1,
       next_check=CASE
        WHEN $3='CHARGEBACKED' THEN NULL
        WHEN $3 IN ('PENDING','DISPUTED') THEN now()+interval '2 minutes'
        WHEN created_at > now()-interval '30 days' THEN now()+interval '24 hours'
        ELSE NULL END
    WHERE order_id=$1 AND revision=$4 AND COALESCE(transaction_id,candidate_id)=$2`, p.id, *p.transaction, state, p.revision)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	if state == p.remote {
		return nil
	}
	_, err = tx.Exec(ctx, `INSERT INTO platega_events(event_key,order_id,transaction_id,kind,status) VALUES($1,$2,$3,'verified',$4)`,
		fmt.Sprintf("verified:%s:%d", p.id, p.revision), p.id, *p.transaction, state)
	if err != nil {
		return err
	}
	// Account deletion takes the same user lock. The financial record survives,
	// but a subsequent notification must never recreate a deleted profile.
	var uid, aid uuid.UUID
	err = tx.QueryRow(ctx, `SELECT u.id,o.analysis_id FROM users u JOIN orders o ON o.user_id=u.id WHERE o.id=$1 AND o.provider='platega' FOR UPDATE OF u`, p.id).Scan(&uid, &aid)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var status string
	switch state {
	case "CONFIRMED":
		status = "fulfilled"
	case "CANCELED":
		status = "canceled"
	case "DISPUTED":
		status = "review"
	case "PARTIALLY_REFUNDED", "CHARGEBACKED":
		status = "revoked"
	case "PENDING":
		status = "pending"
	default:
		return provider.ErrMismatch
	}
	if _, err = tx.Exec(ctx, "UPDATE orders SET status=$2 WHERE id=$1", p.id, status); err != nil {
		return err
	}
	if status == "pending" {
		return nil
	}
	if _, err = tx.Exec(ctx, "DELETE FROM platega_links WHERE order_id=$1", p.id); err != nil {
		return err
	}
	if status == "fulfilled" {
		// A second settlement after cancellation needs operator reconciliation,
		// but the buyer must never receive a duplicate analysis.
		tag, err = tx.Exec(ctx, `INSERT INTO entitlements(order_id,user_id,analysis_id) VALUES($1,$2,$3)
    ON CONFLICT(analysis_id) DO UPDATE SET revoked_at=NULL,order_id=EXCLUDED.order_id
    WHERE entitlements.revoked_at IS NOT NULL OR entitlements.order_id=EXCLUDED.order_id`, p.id, uid, aid)
		if err == nil && tag.RowsAffected() == 0 {
			slog.Warn("second settlement, check for refund", "order_id", p.id)
		}
		return err
	}
	// A second verified receipt for this same revision still grants access.
	_, err = tx.Exec(ctx, `WITH other AS (
     SELECT id FROM orders WHERE analysis_id=$2 AND user_id=$3 AND status='fulfilled' AND id<>$1 ORDER BY created_at LIMIT 1
   ) UPDATE entitlements SET order_id=COALESCE((SELECT id FROM other),order_id),
     revoked_at=CASE WHEN EXISTS(SELECT 1 FROM other) THEN NULL ELSE COALESCE(revoked_at,now()) END WHERE order_id=$1`, p.id, aid, uid)
	return err
}

// ReconcilePayments resumes pending checks after restarts, including callbacks
// received before Create returned. It never repeats a POST to the provider.
func ReconcilePayments(ctx context.Context, c config.Config, pool *pgxpool.Pool) {
	if !enabledPayment(c) {
		return
	}
	s := server{cfg: c, pool: pool}
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if err := s.duePayments(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("payment reconciliation deferred")
			}
		}
	}
}

func (s *server) duePayments(ctx context.Context) error {
	// The lease prevents a broken provider from blocking the next item forever.
	rows, err := s.pool.Query(ctx, `WITH due AS (
    SELECT order_id FROM platega_attempts WHERE merchant_id=$1 AND next_check<=now()
      AND COALESCE(transaction_id,candidate_id) IS NOT NULL
      ORDER BY next_check LIMIT 10 FOR UPDATE SKIP LOCKED
   ) UPDATE platega_attempts p SET next_check=now()+interval '90 seconds' FROM due
     WHERE p.order_id=due.order_id RETURNING p.order_id`, s.cfg.Payment.MerchantID)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return err
	}
	for _, id := range ids {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err := s.reconcile(ctx, id); err != nil {
			slog.Warn("payment verification deferred", "order_id", id)
		}
	}
	return nil
}
