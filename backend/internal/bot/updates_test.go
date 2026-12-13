package bot

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const maxStart = `{"timestamp":1700000000000,"update_type":"bot_started","user":{"user_id":9007199254740993,"is_bot":false}}`
const maxStop = `{"timestamp":1700000000100,"update_type":"message_created","message":{"body":{"mid":"fixture-mid","text":"/stop"},"sender":{"user_id":9007199254740993},"recipient":{"chat_type":"dialog"}}}`
const tgStart = `{"update_id":1001,"message":{"chat":{"type":"private","id":9007199254740993},"from":{"id":9007199254740993},"text":"/start abc"}}`
const maxHeader = "X-Max-Bot-Api-Secret"
const tgHeader = "X-Telegram-Bot-Api-Secret-Token"

func TestDecode(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name              string
		parse             func(*http.Request, string) (Event, error)
		header, body, cmd string
	}{
		{"max launch", DecodeMax, maxHeader, maxStart, "/start"},
		{"max opt out", DecodeMax, maxHeader, maxStop, "/stop"},
		{"max group", DecodeMax, maxHeader, strings.Replace(maxStop, "dialog", "chat", 1), ""},
		{"max bot", DecodeMax, maxHeader, strings.Replace(maxStart, "false", "true", 1), ""},
		{"telegram launch", DecodeTelegram, tgHeader, tgStart, "/start"},
		{"telegram group", DecodeTelegram, tgHeader, strings.Replace(tgStart, "private", "group", 1), ""},
		{"telegram unknown", DecodeTelegram, tgHeader, strings.Replace(tgStart, "/start", "/other", 1), ""},
		{"telegram ambiguous update", DecodeTelegram, tgHeader, strings.Replace(tgStart, "{", `{"pre_checkout_query":{},`, 1), ""},
		{"oversized", DecodeTelegram, tgHeader, tgStart + strings.Repeat(" ", 65536), ""},
		{"invalid", DecodeMax, maxHeader, "{", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, auth := range []string{"valid", "duplicate", "missing", "wrong"} {
				r := httptest.NewRequest("POST", "/webhooks/test", strings.NewReader(tc.body))
				r.Header.Set("Content-Type", "application/json")
				if auth != "missing" {
					r.Header.Set(tc.header, "dev-fixture")
				}
				if auth == "duplicate" {
					r.Header.Add(tc.header, "dev-fixture")
				}
				if auth == "wrong" {
					r.Header.Set(tc.header, "wrong")
				}
				e, err := tc.parse(r, "dev-fixture")
				valid := tc.cmd != "" && auth == "valid"
				if (err == nil) != valid || valid && (e.Command != tc.cmd || e.UserID != 9007199254740993) {
					t.Fatal(auth, e, err)
				}
			}
		})
	}
}
