package config

import (
	"github.com/google/uuid"
	"testing"
)

func TestPlategaConfiguration(t *testing.T) {
	id := uuid.NewString()
	for key, value := range map[string]string{
		"PLATEGA_BASE_URL": "https://api.payplatform.cc", "PLATEGA_ENABLED": "true", "PLATEGA_MERCHANT_ID": id,
		"PLATEGA_SECRET": "synthetic-secret", "PLATEGA_PAYMENT_METHOD": "2", "PLATEGA_CALLBACK_URL": "https://bostoncrew.ru/webhooks/platega",
	} {
		t.Setenv(key, value)
	}
	p, e := LoadPayment()
	if e != nil || !p.Enabled || p.MerchantID != id || p.Method != 2 {
		t.Fatal("valid merchant refused")
	}
	for key, value := range map[string]string{
		"PLATEGA_BASE_URL": "https://api.payplatform.cc.example.invalid", "PLATEGA_ENABLED": "yes", "PLATEGA_MERCHANT_ID": uuid.Nil.String(),
		"PLATEGA_SECRET": "unsafe\r\nheader", "PLATEGA_PAYMENT_METHOD": "1", "PLATEGA_CALLBACK_URL": "https://other.invalid/webhooks/platega",
	} {
		t.Run(key, func(t *testing.T) {
			t.Setenv(key, value)
			if _, err := LoadPayment(); err == nil {
				t.Error("accepted invalid field")
			}
		})
	}
	t.Setenv("PLATEGA_ENABLED", "false")
	t.Setenv("PLATEGA_SECRET", "")
	if p, err := LoadPayment(); p.Enabled || err != nil {
		t.Fatal("cannot disable checkout")
	}
}
