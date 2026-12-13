package config

import (
	"errors"
	"net/mail"
	"os"
	"regexp"
	"strings"
)

const SiteOrigin = "https://bostoncrew.ru"
const PublicConsent = "web-1"

func (c *Config) production() error {
	if os.Getenv("PUBLIC_APP_URL") != SiteOrigin || os.Getenv("LEGAL_APPROVED") != "true" || os.Getenv("PRODUCTION_LAUNCH_APPROVED") != "true" {
		return errors.New("production requires the canonical HTTPS origin and both launch approvals")
	}
	if Env("TELEGRAM_ENABLED", "false") != "false" || Env("MAX_ENABLED", "false") != "false" {
		return errors.New("messenger login requires a separate release")
	}
	c.Role = os.Getenv("ALTER_ROLE")
	switch c.Role {
	case "worker":
		if os.Getenv("DEEPSEEK_API_KEY") == "" {
			return errors.New("worker requires a DeepSeek key")
		}
	case "api":
		support := os.Getenv("SUPPORT_EMAIL")
		addr, err := mail.ParseAddress(support)
		if err != nil || support != addr.Address || !strings.Contains(support, ".") ||
			strings.TrimSpace(os.Getenv("LEGAL_OPERATOR_NAME")) == "" || strings.TrimSpace(os.Getenv("LEGAL_OPERATOR_CONTACT")) == "" ||
			!regexp.MustCompile("^[0-9]{10}([0-9]{2})?$").MatchString(os.Getenv("LEGAL_OPERATOR_INN")) {
			return errors.New("configure seller and support contacts")
		}
		c.Email = os.Getenv("SMTP_ENABLED") == "true"
		if !c.Email {
			return errors.New("production web login requires SMTP")
		}
		c.Payment, err = LoadPayment()
		if err != nil {
			return err
		}
		if !c.Payment.Enabled {
			return errors.New("configure Platega for the web API")
		}
	default:
		return errors.New("set ALTER_ROLE to api or worker")
	}
	return nil
}
