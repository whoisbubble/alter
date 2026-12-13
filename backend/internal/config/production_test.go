package config

import (
	"github.com/google/uuid"
	"testing"
)

func TestCommercialRoles(t *testing.T) {
	for k, v := range map[string]string{
		"APP_ENV": "production", "PUBLIC_APP_URL": SiteOrigin, "DATABASE_URL": "local",
		"LEGAL_APPROVED": "true", "PRODUCTION_LAUNCH_APPROVED": "true", "LEGAL_OPERATOR_NAME": "Synthetic",
		"LEGAL_OPERATOR_CONTACT": "Example", "LEGAL_OPERATOR_INN": "1234567890", "SUPPORT_EMAIL": "team@example.invalid",
		"AI_PROVIDER": "deepseek", "AI_LIVE_ENABLED": "true", "SMTP_ENABLED": "true", "ALTER_ROLE": "api",
		"PLATEGA_ENABLED": "true", "PLATEGA_MERCHANT_ID": uuid.NewString(), "PLATEGA_SECRET": "synthetic",
		"PLATEGA_PAYMENT_METHOD": "2", "DEEPSEEK_API_KEY": "",
	} {
		t.Setenv(k, v)
	}
	c, err := Load()
	if err != nil || !c.Production || !c.Email || !c.Payment.Enabled || c.Origin != SiteOrigin || !c.External || c.Role != "api" {
		t.Fatal("API configuration rejected", err)
	}
	for k, v := range map[string]string{
		"ALTER_ROLE": "worker", "LEGAL_APPROVED": "false", "PRODUCTION_LAUNCH_APPROVED": "false", "LEGAL_OPERATOR_NAME": " ", "LEGAL_OPERATOR_INN": "12345", "SUPPORT_EMAIL": "oops",
		"PLATEGA_ENABLED": "false", "SMTP_ENABLED": "false", "MAX_ENABLED": "true", "PUBLIC_APP_URL": "https://other.invalid",
		"AI_PROVIDER": "fixture", "AI_LIVE_ENABLED": "false", "AI_DAILY_GENERATIONS": "101",
	} {
		t.Run(k, func(t *testing.T) {
			t.Setenv(k, v)
			if _, err := Load(); err == nil {
				t.Fatal("unsafe commercial configuration accepted")
			}
		})
	}
	t.Setenv("ALTER_ROLE", "worker")
	t.Setenv("DEEPSEEK_API_KEY", "synthetic")
	t.Setenv("PLATEGA_SECRET", "")
	t.Setenv("SMTP_ENABLED", "false")
	worker, err := Load()
	if err != nil || !worker.Production || !worker.External || worker.Email || worker.Payment.Enabled {
		t.Fatal("invalid worker isolation", err)
	}
}
