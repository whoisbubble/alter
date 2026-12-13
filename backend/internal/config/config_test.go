package config

import "testing"

func TestGates(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("DATABASE_URL", "local")
	if _, err := Load(); err != nil {
		t.Fatal(err)
	}
	for k, v := range map[string]string{"APP_ENV": "production", "PLATEGA_ENABLED": "true", "PUBLIC_APP_URL": "http://example.org", "AI_LIVE_ENABLED": "true", "MAX_ENABLED": "true", "TELEGRAM_STARS_ENABLED": "true"} {
		t.Run(k, func(t *testing.T) {
			t.Setenv(k, v)
			t.Setenv("MAX_BOT_TOKEN", "")
			if _, err := Load(); err == nil {
				t.Fatal("unsafe gate")
			}
		})
	}
}

func TestDemoRejectsPublicOrigin(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("DATABASE_URL", "local")
	for _, origin := range []string{"https://bostoncrew.ru", "http://bostoncrew.ru"} {
		t.Run(origin, func(t *testing.T) {
			t.Setenv("PUBLIC_APP_URL", origin)
			if _, err := Load(); err == nil {
				t.Fatal("display domain must not grant access to demo endpoints")
			}
		})
	}
}
