package provider

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// These requests and responses are synthetic examples of documented wire formats.
type transport func(*http.Request) string

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(f(r))), Header: make(http.Header)}, nil
}

const txID = "4eb1d1b3-a3c1-4122-b0f0-81d375aa2caa"
const orderID = "c8e3b066-8fdb-458f-90d8-137968e15da6"

func sample() Order {
	return Order{ID: uuid.MustParse(orderID), UserID: uuid.New(), Amount: 15025, SKU: "LIFE_REPORT", Channel: "web", Currency: "RUB", BuyerEmail: "fixture@example.invalid"}
}
func gateway(tr transport) Platega {
	return Platega{BaseURL: "https://api.payplatform.cc", Transport: tr, Method: 2, MerchantID: "fixture", Secret: "local-only", ReturnURL: "https://example.invalid/ok", FailureURL: "https://example.invalid/failed"}
}
func TestCreatePlatega(t *testing.T) {
	t.Parallel()
	o := sample()
	result := `{"transactionId":"` + txID + `","merchantId":"fixture","status":"PENDING","paymentMethod":"SBPQR","redirect":"https://checkout.example.invalid/start","paymentDetails":"150.25 RUB"}`
	p := gateway(func(r *http.Request) string {
		if r.Method != "POST" || r.URL.Path != "/transaction/process" || r.Header.Get("X-MerchantId") != "fixture" || r.Header.Get("X-Secret") != "local-only" {
			t.Fatal("invalid request")
		}
		var data struct {
			Metadata       map[string]string
			PaymentDetails paymentDetails
			Payload        string
			PaymentMethod  int
		}
		if err := json.NewDecoder(r.Body).Decode(&data); err != nil {
			t.Fatal(err)
		}
		if len(data.Metadata) != 2 || data.Metadata["userId"] != o.UserID.String() || data.Metadata["user_email"] != o.BuyerEmail ||
			string(data.PaymentDetails.Amount) != "150.25" || data.PaymentDetails.Currency != "RUB" || data.Payload != orderID || data.PaymentMethod != 2 {
			t.Fatal("wrong payment contract")
		}
		return result
	})
	checkout, err := p.Create(t.Context(), o)
	if err != nil || checkout.TransactionID != txID || checkout.URL != "https://checkout.example.invalid/start" {
		t.Fatal(checkout, err)
	}
	result = strings.Replace(result, "https:", "http:", 1)
	if _, err = p.Create(t.Context(), o); !errors.Is(err, ErrResponse) {
		t.Fatal("http redirect")
	}
	o.Channel = "telegram"
	if _, err = p.Create(t.Context(), o); !errors.Is(err, ErrMismatch) {
		t.Fatal("Telegram Platega checkout")
	}
	p.Secret = ""
	if _, err = p.Create(t.Context(), sample()); !errors.Is(err, ErrConfig) {
		t.Fatal("empty secret")
	}
}
func TestCallback(t *testing.T) {
	t.Parallel()
	tx := uuid.MustParse(txID)
	p := gateway(func(*http.Request) string { t.Fatal("callback should not initiate I/O"); return "" })
	body := `{"id":"` + txID + `","status":"CONFIRMED","paymentMethod":2,"amount":150.25,"currency":"RUB","payload":"` + orderID + `"}`
	for _, tc := range []struct {
		name, from, to string
		valid          bool
	}{
		{"confirmed", "", "", true}, {"repeated", "", "", true}, {"dispute", "CONFIRMED", "DISPUTED", true}, {"chargeback", "CONFIRMED", "CHARGEBACKED", true},
		{"forged currency", "RUB", "USD", false}, {"wrong amount", "150.25", "150.24", false}, {"sub kopeck", "150.25", "150.251", false},
		{"string amount", "150.25", `"150.25"`, false}, {"order", orderID, txID, false}, {"transaction", txID, orderID, false},
		{"status", "CONFIRMED", "PENDING", false}, {"method", "Method\":2", "Method\":11", false}, {"unsigned", "", "", false}, {"duplicate header", "", "", false},
		{"duplicate amount", "}", `,"Amount":150.25}`, false},
		{"subscription", "}", `,"subscriptionId":"` + txID + `"}`, false},
		{"unidentified partial", "CONFIRMED", "PARTIALLY_REFUNDED", false},
		{"valid refund", "}", `,"refundId":"` + txID + `","refundStatus":"Succeeded","refundAmount":15.25}`, true},
		{"over refund", "}", `,"refundId":"` + txID + `","refundStatus":"Succeeded","refundAmount":150.26}`, false},
		{"sub kopeck refund", "}", `,"refundId":"` + txID + `","refundStatus":"Succeeded","refundAmount":1.003}`, false},
		{"size", "}", strings.Repeat(" ", 16385) + "}", false}, {"trailing json", "}", "}{}", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest("POST", "/webhooks/platega", strings.NewReader(strings.Replace(body, tc.from, tc.to, 1)))
			r.Header = p.headers()
			r.Header.Set("Content-Type", "application/json; charset=utf-8")
			if tc.name == "unsigned" {
				r.Header.Del("X-Secret")
			}
			if tc.name == "duplicate header" {
				r.Header.Add("X-Secret", "other")
			}
			notice, err := p.Callback(r, sample(), tx)
			if (err == nil) != tc.valid || tc.valid && notice.ID != tx {
				t.Fatal(notice, err)
			}
		})
	}
}
func TestReconcile(t *testing.T) {
	t.Parallel()
	tx := uuid.MustParse(txID)
	data := `{"id":"` + txID + `","mechantId":"fixture","status":"DISPUTED","paymentMethod":"SBPQR","paymentDetails":{"amount":150.25,"currency":"RUB"},"payload":"` + orderID + `"}`
	for _, tc := range []struct {
		name, from, to string
		valid          bool
	}{
		{"updated status", "", "", true}, {"corrected field", "mechantId", "merchantId", true}, {"unknown status", "DISPUTED", "XXX", false},
		{"wrong method", "SBPQR", "CARD", false}, {"missing method", "SBPQR", "", false},
		{"wrong transaction", txID, orderID, false}, {"wrong order", orderID, txID, false}, {"wrong amount", "150.25", "150", false}, {"wrong currency", "RUB", "XTR", false}, {"wrong merchant", "fixture", "other", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := gateway(func(r *http.Request) string {
				if r.Method != "GET" || r.URL.Path != "/transaction/"+txID || r.Header.Get("X-Secret") != "local-only" {
					t.Fatal("invalid reconciliation request")
				}
				return strings.Replace(data, tc.from, tc.to, 1)
			})
			status, err := p.Reconcile(t.Context(), sample(), tx)
			if (err == nil) != tc.valid || tc.valid && status != "DISPUTED" {
				t.Fatal(status, err)
			}
		})
	}
}
func TestPaymentHost(t *testing.T) {
	t.Parallel()
	for _, s := range []string{"http://pay.example.invalid/", "https://127.0.0.1/", "https://user@pay.invalid/", "https://pay.invalid:8000", "https://localhost", "https://pay.invalid\\user", "https://bad..invalid", "data:text/html,test"} {
		if ValidPayURL(s) {
			t.Errorf("accepted %q", s)
		}
	}
	if !ValidPayURL("https://new.shop.example.invalid:443/pay?q=42") {
		t.Fatal("valid dynamic form refused")
	}
}
