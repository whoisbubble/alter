package httpapi

import (
	db "alter/db/generated"
	"alter/internal/analysis"
	"alter/internal/config"
	"encoding/json"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"net/http"
	"time"
)

// This endpoint only projects suggestions. Confirmation, draft storage and
// generation remain separate authenticated operations.
func (s *server) structure(w http.ResponseWriter, r *http.Request) {
	if !s.allow("structure:"+me(r).UserID.String(), 12) {
		fail(w, 429)
		return
	}
	var in struct {
		Text string `json:"text"`
	}
	if !read(r, &in) {
		fail(w, 400)
		return
	}
	suggestion, err := (analysis.Fixture{}).Structure(r.Context(), in.Text)
	if err == nil {
		send(w, 200, suggestion)
		return
	}
	status, code, message := 400, "invalid_story", "Напишите от 3 до 900 символов. Уберите контакты, ссылки и команды."
	switch {
	case errors.Is(err, analysis.ErrRisk):
		status, code, message = 422, "safety", "Если вы сейчас в опасности, обратитесь в местную экстренную службу и по возможности свяжитесь с человеком, которому доверяете. ALTER не оказывает экстренную помощь."
	case errors.Is(err, analysis.ErrAdult):
		status, code, message = 422, "adult_required", "Анализ доступен с 18 лет."
	case !errors.Is(err, analysis.ErrStory):
		fail(w, 503)
		return
	}
	send(w, status, obj{"code": code, "message": message, "requestId": w.Header().Get("X-Request-ID")})
}

type draft struct {
	Profile analysis.Profile `json:"profile"`
	Step    int32            `json:"step"`
}

func (s *server) draft(w http.ResponseWriter, r *http.Request) {
	d, err := s.q.Draft(r.Context(), me(r).UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		send(w, 200, nil)
		return
	}
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, obj{"profile": json.RawMessage(d.Profile), "step": d.Step})
}
func (s *server) save(w http.ResponseWriter, r *http.Request) {
	var d draft
	if !read(r, &d) || !d.Profile.Valid(false) || d.Step < 0 || d.Step > 6 {
		fail(w, 400)
		return
	}
	b, err := json.Marshal(d.Profile)
	if err != nil {
		fail(w, 400)
		return
	}
	if err = s.q.SaveDraft(r.Context(), db.SaveDraftParams{UserID: me(r).UserID, Profile: b, Step: d.Step}); err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, obj{"saved": true})
}

var errConflict = errors.New("conflict")

func (s *server) analyze(w http.ResponseWriter, r *http.Request) {
	uid := me(r).UserID
	ctx := r.Context()
	if !s.allow("generate:"+uid.String(), 10) {
		fail(w, 429)
		return
	}
	key, err := uuid.Parse(r.Header.Get("Idempotency-Key"))
	var in struct {
		Profile         analysis.Profile
		Correct         bool
		PreviousID      uuid.UUID
		ExternalVersion string `json:"externalVersion"`
	}
	if err != nil || key == uuid.Nil || !read(r, &in) || !in.Profile.Valid(true) {
		fail(w, 400)
		return
	}
	if in.ExternalVersion != "" {
		if !s.cfg.External || in.ExternalVersion != config.ExternalVersion {
			send(w, 409, obj{"message": "Обновите страницу, чтобы проверить доступность DeepSeek."})
			return
		}
		if !in.Profile.Risk() && !in.Profile.CanSendToDeepSeek() {
			send(w, 422, obj{"message": "Проверьте цель и уберите из ответов контакты, ссылки и личные сведения. Можно продолжить без DeepSeek."})
			return
		}
	}
	var id uuid.UUID
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, e := tx.Exec(ctx, "SELECT id FROM users WHERE id=$1 FOR UPDATE", uid); e != nil {
			return e
		}
		// The per-user lock serializes corrections. Replays always resolve to the
		// original immutable snapshot, even after subsequent corrections.
		var same bool
		e := tx.QueryRow(ctx, "SELECT id,profile=$3::jsonb AND COALESCE(external_version,'')=$4 FROM analyses WHERE user_id=$1 AND revision=$2", uid, key, in.Profile, in.ExternalVersion).Scan(&id, &same)
		if e == nil {
			if !same {
				return errConflict
			}
			return nil
		}
		if !errors.Is(e, pgx.ErrNoRows) {
			return e
		}
		var old uuid.UUID
		var state string
		e = tx.QueryRow(ctx, `SELECT a.id,a.profile=$2::jsonb AND COALESCE(a.external_version,'')=$3,j.status FROM analyses a JOIN jobs j ON j.analysis_id=a.id WHERE a.user_id=$1 AND a.is_current FOR UPDATE OF a`, uid, in.Profile, in.ExternalVersion).Scan(&old, &same, &state)
		switch {
		case e == nil:
			if same {
				id = old
				return nil
			}
			if !in.Correct || old != in.PreviousID || (state != "ready" && state != "failed") {
				return errConflict
			}
			if _, e = tx.Exec(ctx, "UPDATE analyses SET is_current=false WHERE id=$1", old); e != nil {
				return e
			}
		case !errors.Is(e, pgx.ErrNoRows):
			return e
		case in.Correct || in.PreviousID != uuid.Nil:
			return errConflict
		}
		e = tx.QueryRow(ctx, "INSERT INTO analyses(user_id,revision,profile,external_version,external_accepted_at) VALUES($1,$2,$3,NULLIF($4::text,''),CASE WHEN $4::text<>'' THEN now() END) RETURNING id", uid, key, in.Profile, in.ExternalVersion).Scan(&id)
		if e != nil {
			return e
		}
		_, e = tx.Exec(ctx, "INSERT INTO jobs(analysis_id) VALUES($1)", id)
		return e
	})
	if errors.Is(err, errConflict) {
		fail(w, 409)
		return
	}
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 202, obj{"id": id})
}
func (s *server) result(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		fail(w, 404)
		return
	}
	var state, stage string
	var unlocked, current bool
	var lockedAmount *int64
	var plategaID string
	// Project the portrait and year from this revision's profile and plan, including
	// reports created before portraits existed. Keep pending results null.
	var data *struct {
		analysis.Result
		Portrait *analysis.Portrait `json:"portrait,omitempty"`
		Year     *analysis.Year     `json:"year,omitempty"`
	}
	var plan *analysis.Plan
	var p analysis.Profile
	err = s.pool.QueryRow(r.Context(), `SELECT j.status,j.stage,a.result,a.plan,a.profile,a.is_current,EXISTS(SELECT 1 FROM entitlements e WHERE e.analysis_id=a.id AND e.user_id=a.user_id AND e.revoked_at IS NULL),
 quote.amount_minor,COALESCE(quote.platega_id,'')
 FROM analyses a JOIN jobs j ON j.analysis_id=a.id
 LEFT JOIN LATERAL (SELECT o.amount_minor,CASE WHEN o.provider='platega' THEN o.id::text END AS platega_id FROM orders o WHERE o.analysis_id=a.id AND o.user_id=a.user_id AND o.sku='LIFE_REPORT' AND o.provider IN ('fixture','platega') AND o.status<>'canceled' ORDER BY (o.status='fulfilled') DESC, o.created_at DESC LIMIT 1) quote ON true
 WHERE a.id=$1 AND a.user_id=$2`, id, me(r).UserID).Scan(&state, &stage, &data, &plan, &p, &current, &unlocked, &lockedAmount, &plategaID)
	if err != nil {
		problem(w, err)
		return
	}
	if data != nil && plan != nil && state == "ready" && !data.Safety && data.Headline != "Уточните цель" {
		data.Portrait = p.Portrait(*plan)
		data.Year = p.Year(*plan)
	}
	offer := s.cfg.ReportOffer(time.Now())
	// An existing order retains its quote across a campaign boundary.
	if lockedAmount != nil && *lockedAmount != offer.Amount {
		offer.Amount, offer.Regular, offer.EndsAt = *lockedAmount, *lockedAmount, nil
	}
	send(w, 200, obj{"offer": offer, "current": current, "unlocked": unlocked, "plategaOrderId": plategaID, "plategaCheckout": (current || plategaID != "") && s.cfg.Production && s.cfg.Payment.Enabled && me(r).Channel == "email", "demoCheckout": !s.cfg.Production && current && me(r).Channel == "dev", "price": offer.Amount, "status": state, "stage": stage, "result": data, "profile": p})
}
func (s *server) retry(w http.ResponseWriter, r *http.Request) {
	if !s.allow("generate:"+me(r).UserID.String(), 10) {
		fail(w, 429)
		return
	}
	tag, err := s.pool.Exec(r.Context(), `UPDATE jobs SET status='queued',stage='accepted',attempts=0,run_at=now()
 FROM analyses WHERE analyses.user_id=$1 AND jobs.analysis_id=analyses.id AND analyses.id::text=$2 AND analyses.is_current AND jobs.status='failed'`, me(r).UserID, chi.URLParam(r, "id"))
	if err != nil {
		fail(w, 500)
		return
	}
	if tag.RowsAffected() != 1 {
		fail(w, 404)
		return
	}
	send(w, 202, obj{"ok": true})
}
func (s *server) card(w http.ResponseWriter, r *http.Request) {
	uid := me(r).UserID
	if !s.allow("card:"+uid.String(), 60) {
		fail(w, 429)
		return
	}
	var full bool
	err := s.pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM entitlements e WHERE e.analysis_id=a.id AND e.user_id=a.user_id AND e.revoked_at IS NULL)
	FROM analyses a WHERE a.user_id=$1 AND a.id::text=$2 AND a.result->>'safety'='false'`, uid, chi.URLParam(r, "id")).Scan(&full)
	if err != nil {
		problem(w, err)
		return
	}
	templates := []string{"chapter"}
	if full {
		templates = append(templates, "letter", "vector", "timeline")
	}
	send(w, 200, obj{"templates": templates})
}
func (s *server) sources(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT id,doi,title,year,summary,limitation,version FROM research_sources WHERE review_status='verified' AND verified_at IS NOT NULL AND license='metadata-summary' ORDER BY year DESC,id`)
	if err != nil {
		fail(w, 500)
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[db.SourcesRow])
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, items)
}
