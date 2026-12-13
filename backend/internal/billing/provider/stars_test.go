package provider

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"alter/internal/bot"
)

func event(t *testing.T, text string) bot.Event {
	t.Helper()
	r := httptest.NewRequest("POST", "/webhooks/telegram", strings.NewReader(text))
	r.Header.Set("X-Telegram-Bot-Api-Secret-Token", "webhook-fixture")
	r.Header.Set("Content-Type", "application/json")
	e, err := bot.DecodeTelegram(r, "webhook-fixture")
	if err != nil {
		t.Fatal(err)
	}
	return e
}
func xtr() Order {
	o := sample()
	o.Channel = "telegram"
	o.TelegramID = 42
	o.Currency = "XTR"
	o.Amount = 7
	o.BuyerEmail = ""
	return o
}

const paid = `{"update_id":100,"message":{"chat":{"type":"private","id":42},"from":{"id":42},"successful_payment":{"currency":"XTR","total_amount":7,"invoice_payload":"` + orderID + `:LIFE_REPORT","telegram_payment_charge_id":"fixture-charge"}}}`
const query = `{"update_id":99,"pre_checkout_query":{"id":"fixture-query","from":{"id":42},"currency":"XTR","total_amount":7,"invoice_payload":"` + orderID + `:LIFE_REPORT"}}`

func TestStars(t *testing.T) {
	t.Parallel()
	o := xtr()
	var approval bool
	var called []string
	s := Stars{Token: "123:dummy", Transport: transport(func(r *http.Request) string {
		if r.Method != "POST" || r.URL.Host != "api.telegram.org" {
			t.Fatal("invalid request")
		}
		var data map[string]any
		if err := json.NewDecoder(r.Body).Decode(&data); err != nil {
			t.Fatal(err)
		}
		method := strings.TrimPrefix(r.URL.Path, "/bot123:dummy/")
		called = append(called, method)
		switch method {
		case "createInvoiceLink":
			if data["currency"] != "XTR" || data["provider_token"] != "" || data["subscription_period"] != nil || data["payload"] != invoice(o) {
				t.Fatal(data)
			}
			prices, ok := data["prices"].([]any)
			if !ok || len(prices) != 1 {
				t.Fatal("one XTR price required")
			}
			item, ok := prices[0].(map[string]any)
			if !ok || item["amount"] != float64(7) {
				t.Fatal("wrong stars amount")
			}
			return `{"ok":true,"result":"https://t.me/$fixture"}`
		case "answerPreCheckoutQuery":
			if data["pre_checkout_query_id"] != "fixture-query" || data["ok"] != approval || !approval && data["error_message"] == nil {
				t.Fatal(data)
			}
		case "refundStarPayment":
			if data["telegram_payment_charge_id"] != "fixture-charge" || data["user_id"] != float64(o.TelegramID) {
				t.Fatal(data)
			}
		default:
			t.Fatal("unexpected method")
		}
		return `{"ok":true,"result":true}`
	})}
	checkout, err := s.Create(t.Context(), o)
	if err != nil || checkout.URL != "https://t.me/$fixture" || checkout.TransactionID != "" {
		t.Fatal(checkout, err)
	}
	q := event(t, query)
	if err = s.Answer(t.Context(), o, q, false); err != nil {
		t.Fatal(err)
	}
	if err = s.Answer(t.Context(), o, event(t, strings.Replace(query, "XTR", "RUB", 1)), true); err != nil {
		t.Fatal(err)
	}
	approval = true
	if err = s.Answer(t.Context(), o, q, true); err != nil {
		t.Fatal(err)
	}
	if err = s.Refund(t.Context(), o, event(t, paid)); err != nil {
		t.Fatal(err)
	}
	if len(called) != 5 {
		t.Fatal(called)
	}
	if _, err = (Stars{}).Create(t.Context(), o); !errors.Is(err, ErrConfig) {
		t.Fatal("no credentials")
	}
	if _, err = s.Create(t.Context(), sample()); !errors.Is(err, ErrMismatch) {
		t.Fatal("RUB order")
	}
}
func TestVerify(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, from, to string
		valid          bool
	}{
		{"paid", "", "", true}, {"duplicate charge", "", "", true}, {"refunded", "successful_payment", "refunded_payment", true}, {"missing charge", "fixture-charge", "", false}, {"currency", "XTR", "RUB", false}, {"amount", "amount\":7", "amount\":8", false}, {"order", orderID, txID, false}, {"sku", "LIFE_REPORT", "DAILY_30", false}, {"user", "42", "43", false}, {"recurring", `"total_amount"`, `"is_recurring":true,"total_amount"`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := event(t, strings.ReplaceAll(paid, tc.from, tc.to))
			err := (Stars{}).Verify(xtr(), e)
			if (err == nil) != tc.valid {
				t.Fatal(err)
			}
		})
	}
}
