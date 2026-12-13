package provider

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/google/uuid"
)

type Platega struct {
	Transport                                          http.RoundTripper
	BaseURL, MerchantID, Secret, ReturnURL, FailureURL string
	Method                                             int
	MethodName                                         string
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

// Status checks still apply to the financial ledger after profile deletion.
func rub(o Order) bool {
	return o.ID != uuid.Nil && o.Amount > 0 && o.SKU == "LIFE_REPORT" && o.Channel == "web" && o.Currency == "RUB"
}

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
	if !o.valid() || !rub(o) {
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
		TransactionID                               uuid.UUID
		Redirect, MerchantID, Status, PaymentMethod string
	}
	if err = call(ctx, p.Transport, p.BaseURL+"/transaction/process", p.headers(), input, &out); err != nil {
		return Checkout{}, err
	}
	if out.TransactionID == uuid.Nil || out.MerchantID != p.MerchantID || out.Status != "PENDING" || !ValidPayURL(out.Redirect) || !p.methodValid(out.PaymentMethod) {
		return Checkout{}, ErrResponse
	}
	return Checkout{URL: out.Redirect, TransactionID: out.TransactionID.String(), MethodName: out.PaymentMethod}, nil
}

type Notice struct {
	ID             uuid.UUID       `json:"id"`
	Status         string          `json:"status"`
	Currency       string          `json:"currency"`
	Amount         json.RawMessage `json:"amount"`
	Payload        string          `json:"payload"`
	Method         int             `json:"paymentMethod"`
	RefundID       uuid.UUID       `json:"refundId"`
	RefundStatus   string          `json:"refundStatus"`
	RefundAmount   json.RawMessage `json:"refundAmount"`
	SubscriptionID uuid.UUID       `json:"subscriptionId"`
	RefundMinor    int64           `json:"-"`
}

func validStatus(s string) bool {
	switch s {
	case "CONFIRMED", "CANCELED", "DISPUTED", "CHARGEBACKED", "PARTIALLY_REFUNDED":
		return true
	}
	return false
}
func secret(h http.Header, name, want string) bool {
	got, expected := sha256.Sum256([]byte(h.Get(name))), sha256.Sum256([]byte(want))
	return want != "" && len(h.Values(name)) == 1 && subtle.ConstantTimeCompare(got[:], expected[:]) == 1
}

var hostPart = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
var hostTLD = regexp.MustCompile(`^[a-z]{2,63}$`)

// Platega assigns a domain per shop. Accept only the hosted URL from the
// authenticated Create response, never construct it from a transaction ID.
func ValidPayURL(raw string) bool {
	if len(raw) > 4096 || !secureURL(raw) {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Port() != "" && u.Port() != "443" {
		return false
	}
	parts := strings.Split(strings.ToLower(u.Hostname()), ".")
	if len(parts) < 2 || !hostTLD.MatchString(parts[len(parts)-1]) {
		return false
	}
	for _, part := range parts {
		if !hostPart.MatchString(part) {
			return false
		}
	}
	return true
}

// GET uses a string label (e.g. SBPQR), while callbacks use the integer code.
// Persist the Create label when supplied so no undocumented names are guessed.
func (p Platega) methodValid(label string) bool {
	if p.MethodName != "" {
		return label == p.MethodName
	}
	if label == "" {
		return false
	}
	if i, err := strconv.Atoi(label); err == nil {
		return i == p.Method
	}
	if p.Method == 2 || label == "SBPQR" {
		return p.Method == 2 && label == "SBPQR"
	}
	return len(label) <= 64 && strings.TrimSpace(label) == label
}

func decodeNotice(b []byte, n *Notice) bool {
	// Reject ambiguous top-level fields, including keys which differ only by case.
	d := json.NewDecoder(bytes.NewReader(b))
	tok, err := d.Token()
	if err != nil || tok != json.Delim('{') {
		return false
	}
	seen := make(map[string]bool)
	for d.More() {
		t, e := d.Token()
		key, ok := t.(string)
		key = strings.ToLower(key)
		if e != nil || !ok || seen[key] || d.Decode(new(json.RawMessage)) != nil {
			return false
		}
		seen[key] = true
	}
	return json.Unmarshal(b, n) == nil
}

// Callback authenticates and binds a notification to an existing attempt.
// Never grant access based on this alone. Call Reconcile after durable receipt.
func (p Platega) Callback(r *http.Request, o Order, tx uuid.UUID) (Notice, error) {
	n, err := p.ReadNotice(r)
	if err != nil {
		return Notice{}, err
	}
	if n.ID != tx || !n.Matches(o, p.Method) {
		return Notice{}, ErrMismatch
	}
	return n, nil
}

func (n Notice) Matches(o Order, method int) bool {
	return rub(o) && n.Method == method && n.Payload == o.ID.String() && n.Currency == o.Currency && matches(n.Amount, o.Amount) && n.RefundMinor <= o.Amount
}

// ReadNotice authenticates before the first DB lookup. The server must also
// verify Matches and query the gateway before binding an early transaction ID.
func (p Platega) ReadNotice(r *http.Request) (Notice, error) {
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
	if err != nil || len(b) > limit || !decodeNotice(b, &n) || n.ID == uuid.Nil || n.SubscriptionID != uuid.Nil || !validStatus(n.Status) {
		return Notice{}, ErrMismatch
	}
	if n.RefundID != uuid.Nil {
		if n.RefundStatus != "Succeeded" && n.RefundStatus != "Declined" {
			return Notice{}, ErrMismatch
		}
		whole, fraction, _ := strings.Cut(string(n.RefundAmount), ".")
		if len(fraction) > 2 {
			return Notice{}, ErrMismatch
		}
		n.RefundMinor, err = strconv.ParseInt(whole+(fraction + "00")[:2], 10, 64)
		if err != nil || !matches(n.RefundAmount, n.RefundMinor) {
			return Notice{}, ErrMismatch
		}
	} else if n.RefundStatus != "" || len(n.RefundAmount) > 0 || n.Status == "PARTIALLY_REFUNDED" {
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
		ID                             uuid.UUID
		Status, Payload, PaymentMethod string
		MerchantID, MechantID          string // The GET example currently spells this field "mechantId".
		PaymentDetails                 paymentDetails
	}
	if err := call(ctx, p.Transport, p.BaseURL+"/transaction/"+tx.String(), p.headers(), nil, &res); err != nil {
		return "", err
	}
	if !p.methodValid(res.PaymentMethod) || res.ID != tx || res.Payload != o.ID.String() || res.PaymentDetails.Currency != o.Currency || !matches(res.PaymentDetails.Amount, o.Amount) ||
		(res.MerchantID == "" && res.MechantID == "") || (res.MerchantID != "" && res.MerchantID != p.MerchantID) || (res.MechantID != "" && res.MechantID != p.MerchantID) ||
		(res.Status != "PENDING" && !validStatus(res.Status)) {
		return "", ErrMismatch
	}
	return res.Status, nil
}
