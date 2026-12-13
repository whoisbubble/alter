// Package provider translates server-side orders to provider APIs. It does not
// persist payment events or grant entitlements. Call only from trusted Go code.
package provider

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
)

var (
	ErrConfig   = errors.New("provider disabled or incomplete configuration")
	ErrMismatch = errors.New("payment does not match order")
	ErrResponse = errors.New("unexpected provider response")
	ErrUnknown  = errors.New("provider outcome unknown, reconcile before retry")
)

// Amount is in kopecks for RUB, whole stars for XTR. Never accept this object from the HTTP client.
type Order struct {
	ID, UserID             uuid.UUID
	SKU, Channel, Currency string
	Amount                 int64
	TelegramID             int64
	BuyerEmail             string
}

func (o Order) valid() bool {
	return o.ID != uuid.Nil && o.UserID != uuid.Nil && o.Amount > 0 && (o.SKU == "LIFE_REPORT" || o.SKU == "DAILY_30")
}
func (o Order) title() string {
	if o.SKU == "DAILY_30" {
		return "ALTER Daily на 30 дней"
	}
	return "Полный анализ ALTER"
}

type Checkout struct {
	URL string
	// Telegram assigns its charge ID only after successful payment.
	TransactionID string
	MethodName    string
}
type Provider interface {
	Create(context.Context, Order) (Checkout, error)
}

var _ Provider = Platega{}
var _ Provider = Stars{}

func secureURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && !strings.ContainsAny(raw, "\\\r\n\t ")
}

// A caller must explicitly supply the transport. Never follow a redirect with
// merchant credentials. Tests use an in-process RoundTripper.
func call(ctx context.Context, tr http.RoundTripper, endpoint string, headers http.Header, input, output any) error {
	if tr == nil {
		return ErrConfig
	}
	method := http.MethodGet
	var body io.Reader
	if input != nil {
		b, err := json.Marshal(input)
		if err != nil {
			return ErrConfig
		}
		body = bytes.NewReader(b)
		method = http.MethodPost
	}
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return ErrConfig
	}
	for key := range headers {
		req.Header.Set(key, headers.Get(key))
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	client := http.Client{Transport: tr, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	// Raw URL errors include the Telegram token.
	if err != nil {
		return ErrUnknown
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return ErrUnknown
	}
	const maxSize = 64 << 10
	data, err := io.ReadAll(io.LimitReader(res.Body, maxSize+1))
	if err != nil || len(data) > maxSize || json.Unmarshal(data, output) != nil {
		return ErrResponse
	}
	return nil
}
