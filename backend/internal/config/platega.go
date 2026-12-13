package config

import (
	"errors"
	"os"
	"strconv"
	"strings"

	"github.com/google/uuid"
)

type PaymentConfig struct {
	Enabled                                  bool
	BaseURL, MerchantID, Secret, CallbackURL string
	Method                                   int
}

var errPaymentConfig = errors.New("invalid Platega configuration")

// Validate only. Never contact an external service at startup.
func LoadPayment() (PaymentConfig, error) {
	var c PaymentConfig
	switch Env("PLATEGA_ENABLED", "false") {
	case "false":
		return c, nil
	case "true":
		c.Enabled = true
	default:
		return c, errPaymentConfig
	}
	c.BaseURL = Env("PLATEGA_BASE_URL", "https://api.payplatform.cc")
	c.MerchantID = os.Getenv("PLATEGA_MERCHANT_ID")
	c.Secret = os.Getenv("PLATEGA_SECRET")
	c.CallbackURL = Env("PLATEGA_CALLBACK_URL", "https://bostoncrew.ru/webhooks/platega")
	id, err := uuid.Parse(c.MerchantID)
	if err != nil || id == uuid.Nil || id.String() != strings.ToLower(c.MerchantID) || c.Secret == "" || strings.IndexFunc(c.Secret, func(r rune) bool { return r < 33 || r > 126 }) >= 0 ||
		(c.BaseURL != "https://api.payplatform.cc" && c.BaseURL != "https://api.eu.payplatform.cc") || c.CallbackURL != "https://bostoncrew.ru/webhooks/platega" {
		return PaymentConfig{}, errPaymentConfig
	}
	c.Method, err = strconv.Atoi(os.Getenv("PLATEGA_PAYMENT_METHOD"))
	if err != nil {
		return PaymentConfig{}, errPaymentConfig
	}
	switch c.Method {
	case 2, 3, 5, 11, 12, 13, 14:
		return c, nil
	default:
		return PaymentConfig{}, errPaymentConfig
	}
}
