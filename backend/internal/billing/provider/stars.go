package provider

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"alter/internal/bot"
)

var tokenPattern = regexp.MustCompile(`^[0-9]+:[a-zA-Z0-9_-]+$`)

type Stars struct {
	Token     string
	Transport http.RoundTripper
}

func (s Stars) request(ctx context.Context, method string, params map[string]any, result any) error {
	if !tokenPattern.MatchString(s.Token) || s.Transport == nil {
		return ErrConfig
	}
	var envelope struct {
		OK     bool            `json:"ok"`
		Result json.RawMessage `json:"result"`
	}
	err := call(ctx, s.Transport, "https://api.telegram.org/bot"+s.Token+"/"+method, nil, params, &envelope)
	if err != nil {
		return err
	}
	if !envelope.OK || json.Unmarshal(envelope.Result, result) != nil {
		return ErrResponse
	}
	return nil
}
func stars(o Order) bool {
	return o.valid() && o.Channel == "telegram" && o.Currency == "XTR" && o.TelegramID > 0
}
func invoice(o Order) string { return o.ID.String() + ":" + o.SKU }

func (s Stars) Create(ctx context.Context, o Order) (Checkout, error) {
	if !stars(o) {
		return Checkout{}, ErrMismatch
	}
	params := map[string]any{
		"title": o.title(), "description": "Разовый доступ без автоматического списания.",
		"payload": invoice(o), "provider_token": "", "currency": "XTR",
		"prices": []any{map[string]any{"label": o.title(), "amount": o.Amount}},
	}
	var link string
	if err := s.request(ctx, "createInvoiceLink", params, &link); err != nil {
		return Checkout{}, err
	}
	u, err := url.Parse(link)
	if err != nil || !secureURL(link) || u.Host != "t.me" || u.Path == "" {
		return Checkout{}, ErrResponse
	}
	return Checkout{URL: link}, nil
}

// Verify expects an event from bot.DecodeTelegram and the stored server order.
// An accepted pre-checkout alone is never evidence of payment.
func (s Stars) Verify(o Order, e bot.Event) error {
	p := e.Payment
	if !stars(o) || e.Platform != "telegram" || e.UserID != o.TelegramID || p.Currency != "XTR" || p.Amount != o.Amount || p.Payload != invoice(o) || p.Recurring {
		return ErrMismatch
	}
	switch e.Kind {
	case "pre_checkout_query":
		if e.QueryID != "" && p.ChargeID == "" {
			return nil
		}
	case "successful_payment", "refunded_payment":
		if strings.TrimSpace(p.ChargeID) != "" && e.QueryID == "" {
			return nil
		}
	}
	return ErrMismatch
}

// Answer must be called promptly, including for unavailable and invalid orders.
// eligible includes server-side entitlement, order state, inventory and budget checks.
func (s Stars) Answer(ctx context.Context, o Order, e bot.Event, eligible bool) error {
	if e.Platform != "telegram" || e.Kind != "pre_checkout_query" || e.QueryID == "" {
		return ErrMismatch
	}
	allowed := eligible && s.Verify(o, e) == nil
	params := map[string]any{"pre_checkout_query_id": e.QueryID, "ok": allowed}
	if !allowed {
		params["error_message"] = "Заказ недоступен. Вернитесь в ALTER и проверьте условия покупки."
	}
	return s.confirm(ctx, "answerPreCheckoutQuery", params)
}

// Refund uses the recorded successful payment, never a charge ID supplied by the browser.
func (s Stars) Refund(ctx context.Context, o Order, paid bot.Event) error {
	if paid.Kind != "successful_payment" || s.Verify(o, paid) != nil {
		return ErrMismatch
	}
	return s.confirm(ctx, "refundStarPayment", map[string]any{"user_id": o.TelegramID, "telegram_payment_charge_id": paid.Payment.ChargeID})
}
func (s Stars) confirm(ctx context.Context, method string, params map[string]any) error {
	var ok bool
	if err := s.request(ctx, method, params, &ok); err != nil {
		return err
	}
	if !ok {
		return ErrResponse
	}
	return nil
}
