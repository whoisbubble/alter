package auth

import (
	"encoding/hex"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestLaunch(t *testing.T) {
	for provider, validate := range map[string]func(string, string, time.Time) (string, error){"telegram": Telegram, "max": Max} {
		t.Run(provider, func(t *testing.T) {
			t.Parallel()
			user := `{"id":9007199254740993,"first_name":"Тест + 1"}`
			data := "auth_date=1000\nquery_id=abc\nuser=" + user
			raw := "user=" + url.QueryEscape(user) + "&query_id=abc&auth_date=1000&hash=" + hex.EncodeToString(mac(mac([]byte("WebAppData"), "test"), data))
			for _, tt := range []struct {
				name, input string
				ts          int64
				ok          bool
			}{
				{"valid", raw, 1200, true}, {"forged", strings.Replace(raw, "abc", "def", 1), 1000, false}, {"expired", raw, 1301, false}, {"future", raw, 999, false}, {"duplicate", raw + "&auth_date=1000", 1000, false}, {"wrapper", "#WebAppData=" + url.QueryEscape(raw), 1000, provider == "max"}, {"duplicate wrapper", "WebAppData=" + url.QueryEscape(raw) + "&v=x&v=y", 1000, false},
			} {
				t.Run(tt.name, func(t *testing.T) {
					id, err := validate(tt.input, "test", time.Unix(tt.ts, 0))
					if (err == nil) != tt.ok || tt.ok && id != "9007199254740993" {
						t.Fatal(id, err)
					}
				})
			}
		})
	}
}
