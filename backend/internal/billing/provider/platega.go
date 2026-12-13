package provider

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"strings"

	"github.com/google/uuid"
)

type Platega struct {
	Transport                                          http.RoundTripper
	BaseURL, MerchantID, Secret, ReturnURL, FailureURL string
	Method                                             int
}

func (p Platega) valid() bool {
	if p.BaseURL != "https://api.payplatform.cc" && p.BaseURL != "https://api.eu.payplatform.cc" {
		return false
	}
	if p.MerchantID == "" || p.Secret == "" || p.Transport == nil {
		return false
	}
	switch p.Method {
	case 2, 3, 5, 11, 12, 13, 14:
		return true
	}
	return false
}
func (p Platega) headers() http.Header {
	h := make(http.Header)
	h.Set("X-MerchantId", p.MerchantID)
	h.Set("X-Secret", p.Secret)
	return h
}
func rub(o Order) bool { return o.valid() && o.Channel == "web" && o.Currency == "RUB" }

type paymentDetails struct {
	Amount   json.RawMessage `json:"amount"`
	Currency string          `json:"currency"`
}

func rubles(kopecks int64) string { return fmt.Sprintf("%d.%02d", kopecks/100, kopecks%100) }

// Compare decimal money exactly without converting to float64. Reject strings,
// exponents, sub-kopeck fractions and negative values on the wire.
func matches(raw json.RawMessage, amount int64) bool {
	if amount <= 0 {
		return false
	}
	whole, frac, _ := strings.Cut(string(raw), ".")
	if len(frac) > 2 {
		return false
	}
	return whole+"."+(frac + "00")[:2] == rubles(amount)
}

func (p Platega) Create(ctx context.Context, o Order) (Checkout, error) {
	if !p.valid() || !secureURL(p.ReturnURL) || !secureURL(p.FailureURL) {
		return Checkout{}, ErrConfig
	}
	if !rub(o) {
		return Checkout{}, ErrMismatch
	}
	// The merchant must supply a stable, approved identifier. Do not invent contacts for receipts.
	addr, err := mail.ParseAddress(o.BuyerEmail)
	if err != nil || addr.Address != o.BuyerEmail {
		return Checkout{}, ErrMismatch
	}
	input := map[string]any{
		"paymentMethod": p.Method, "paymentDetails": paymentDetails{json.RawMessage(rubles(o.Amount)), "RUB"},
		"description": o.title(), "return": p.ReturnURL, "failedUrl": p.FailureURL, "payload": o.ID.String(),
		"metadata": map[string]string{"userId": o.UserID.String(), "user_email": addr.Address},
	}
	var out struct {
		TransactionID                uuid.UUID
		Redirect, MerchantID, Status string
	}
	if err = call(ctx, p.Transport, p.BaseURL+"/transaction/process", p.headers(), input, &out); err != nil {
		return Checkout{}, err
	}
	if out.TransactionID == uuid.Nil || out.MerchantID != p.MerchantID || out.Status != "PENDING" || !secureURL(out.Redirect) {
		return Checkout{}, ErrResponse
	}
	return Checkout{URL: out.Redirect, TransactionID: out.TransactionID.String()}, nil
}

type Notice struct {
	ID       uuid.UUID       `json:"id"`
	Status   string          `json:"status"`
	Currency string          `json:"currency"`
	Amount   json.RawMessage `json:"amount"`
	Payload  string          `json:"payload"`
	Method   int             `json:"paymentMethod"`
	RefundID uuid.UUID       `json:"refundId"`
}

func validStatus(s string) bool {
	switch s {
	case "CONFIRMED", "CANCELED", "DISPUTED", "CHARGEBACKED", "PARTIALLY_REFUNDED":
		return true
	}
	return false
}
func secret(h http.Header, name, want string) bool {
	return want != "" && len(h.Values(name)) == 1 && subtle.ConstantTimeCompare([]byte(h.Get(name)), []byte(want)) == 1
}

// Callback authenticates and binds a notification to an existing attempt.
// Never grant access based on this alone. Call Reconcile after durable receipt.
func (p Platega) Callback(r *http.Request, o Order, tx uuid.UUID) (Notice, error) {
	if !p.valid() {
		return Notice{}, ErrConfig
	}
	merchantOK := secret(r.Header, "X-MerchantId", p.MerchantID)
	keyOK := secret(r.Header, "X-Secret", p.Secret)
	typ, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if !merchantOK || !keyOK || err != nil || typ != "application/json" || r.Method != "POST" || r.Body == nil {
		return Notice{}, ErrMismatch
	}
	const limit = 16384
	b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	var n Notice
	if err != nil || len(b) > limit || json.Unmarshal(b, &n) != nil || !rub(o) || tx == uuid.Nil || n.ID != tx || n.Method != p.Method || n.Payload != o.ID.String() || n.Currency != o.Currency || !matches(n.Amount, o.Amount) || !validStatus(n.Status) {
		return Notice{}, ErrMismatch
	}
	return n, nil
}

// Reconcile independently obtains the authoritative status. An old callback
// may refer to a status superseded by a dispute, refund or reversal.
func (p Platega) Reconcile(ctx context.Context, o Order, tx uuid.UUID) (string, error) {
	if !p.valid() {
		return "", ErrConfig
	}
	if !rub(o) || tx == uuid.Nil {
		return "", ErrMismatch
	}
	var res struct {
		ID                    uuid.UUID
		Status, Payload       string
		MerchantID, MechantID string // The GET example currently spells this field "mechantId".
		PaymentDetails        paymentDetails
	}
	if err := call(ctx, p.Transport, p.BaseURL+"/transaction/"+tx.String(), p.headers(), nil, &res); err != nil {
		return "", err
	}
	if res.ID != tx || res.Payload != o.ID.String() || res.PaymentDetails.Currency != o.Currency || !matches(res.PaymentDetails.Amount, o.Amount) ||
		(res.MerchantID == "" && res.MechantID == "") || (res.MerchantID != "" && res.MerchantID != p.MerchantID) || (res.MechantID != "" && res.MechantID != p.MerchantID) ||
		(res.Status != "PENDING" && !validStatus(res.Status)) {
		return "", ErrMismatch
	}
	return res.Status, nil
}
