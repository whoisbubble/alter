package config

import "testing"

func TestExternal(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("DATABASE_URL", "local")
	t.Setenv("AI_LIVE_ENABLED", "true")
	t.Setenv("AI_PROVIDER", "deepseek")
	t.Setenv("AI_DAILY_GENERATIONS", "3")
	t.Setenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
	t.Setenv("DEEPSEEK_MODEL", "deepseek-flash")
	c, err := Load()
	if err != nil || !c.External || c.DailyLimit != 3 {
		t.Fatal(err)
	}
	for k, v := range map[string]string{
		"AI_LIVE_ENABLED": "false", "AI_PROVIDER": "other", "DEEPSEEK_BASE_URL": "https://example.com", "DEEPSEEK_MODEL": "chat", "AI_DAILY_GENERATIONS": "0", "APP_ENV": "production",
	} {
		t.Run(k, func(t *testing.T) {
			t.Setenv(k, v)
			if _, err := Load(); err == nil {
				t.Fatal("invalid configuration accepted")
			}
		})
	}
}
