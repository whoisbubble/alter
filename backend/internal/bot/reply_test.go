package bot

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestBuildReply(t *testing.T) {
	t.Parallel()
	s := Settings{AppURL: "https://example.invalid/app", MaxName: "fixture_bot", Support: "support@example.invalid"}
	for _, host := range []string{"telegram", "max"} {
		for _, cmd := range []string{"/start", "/help", "/notifications", "/stop", "/paysupport"} {
			t.Run(host+cmd, func(t *testing.T) {
				out, err := s.BuildReply(Event{Kind: "command", Platform: host, Command: cmd, UserID: 101})
				if err != nil || !json.Valid(out.Body) || out.StopReminders != (cmd == "/stop") || out.UserID != 101 {
					t.Fatal(out, err)
				}
				want := s.AppURL
				if host == "max" {
					want = s.MaxName
				}
				if !strings.Contains(string(out.Body), want) || cmd == "/paysupport" && !strings.Contains(string(out.Body), s.Support) {
					t.Fatal("missing button or support")
				}
			})
		}
	}
	if _, err := (Settings{}).BuildReply(Event{Kind: "command", Platform: "telegram", Command: "/paysupport", UserID: 101}); err == nil {
		t.Fatal("unspecified support")
	}
}
