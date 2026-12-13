package bot

import "testing"

func TestRequest(t *testing.T) {
	t.Parallel()
	settings := Settings{AppURL: "https://example.invalid/app", MaxName: "fixture_bot"}
	for _, host := range []string{"telegram", "max"} {
		t.Run(host, func(t *testing.T) {
			reply, err := settings.BuildReply(Event{Kind: "command", Platform: host, Command: "/start", UserID: 101})
			if err != nil {
				t.Fatal(err)
			}
			if _, err = reply.Request(t.Context(), "", ""); err == nil {
				t.Fatal("empty token")
			}
			req, err := reply.Request(t.Context(), "42:fixture", "max-fixture")
			if err != nil {
				t.Fatal(err)
			}
			defer req.Body.Close()
			if req.Method != "POST" || req.Header.Get("Content-Type") != "application/json" {
				t.Fatal("invalid HTTP request")
			}
			if host == "max" {
				if req.URL.String() != "https://platform-api2.max.ru/messages?user_id=101" || req.Header.Get("Authorization") != "max-fixture" {
					t.Fatal("invalid MAX endpoint")
				}
			} else if req.URL.String() != "https://api.telegram.org/bot42:fixture/sendMessage" || req.Header.Get("Authorization") != "" {
				t.Fatal("invalid Telegram endpoint")
			}
		})
	}
}
