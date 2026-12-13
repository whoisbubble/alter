package config

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/url"
	"os"
	"strconv"
	"time"
)

const ExternalVersion = "deepseek-v1"

type Config struct {
	Production, Email                  bool
	Role                               string
	Payment                            PaymentConfig
	External                           bool
	DailyLimit                         int
	ReportMinor, NewYearMinor          int64
	Origin, Listen, DSN, Telegram, Max string
	TTL                                time.Duration
}

func Env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
func Load() (Config, error) {
	var c Config
	mode := os.Getenv("APP_ENV")
	if mode != "production" && mode != "development" && mode != "test" {
		return c, errors.New("set APP_ENV explicitly")
	}
	c.Production = mode == "production"
	if c.Production {
		if err := c.production(); err != nil {
			return c, err
		}
	} else if Env("PLATEGA_ENABLED", "false") != "false" || Env("PRODUCTION_LAUNCH_APPROVED", "false") != "false" {
		return c, errors.New("commercial services disabled in this mode")
	}
	for _, gate := range []string{"TELEGRAM_STARS_ENABLED", "MAX_PAYMENTS_ENABLED", "VISION_ENABLED", "LIVE_CONTEXT_ENABLED"} {
		if Env(gate, "false") != "false" {
			return c, errors.New("unsupported integration")
		}
	}
	provider := Env("AI_PROVIDER", "fixture")
	live := Env("AI_LIVE_ENABLED", "false")
	switch {
	case provider == "fixture" && live == "false" && !c.Production:
	case provider == "deepseek" && live == "true" && mode != "test":
		if Env("DEEPSEEK_BASE_URL", "https://api.deepseek.com") != "https://api.deepseek.com" || Env("DEEPSEEK_MODEL", "deepseek-flash") != "deepseek-flash" {
			return c, errors.New("invalid DeepSeek origin or model")
		}
		n, e := strconv.Atoi(Env("AI_DAILY_GENERATIONS", "10"))
		if e != nil || n < 1 || n > 100 {
			return c, errors.New("invalid daily generation limit")
		}
		c.External, c.DailyLimit = true, n
	default:
		return c, errors.New("invalid AI_PROVIDER or AI_LIVE_ENABLED")
	}
	price, e := strconv.ParseInt(Env("FULL_PRICE_RUB_MINOR", "20000"), 10, 64)
	if e != nil || price < 1 || price > 100000000 {
		return c, errors.New("invalid report price")
	}
	c.ReportMinor = price
	// Keep operators' custom tariffs unchanged unless a lower price is explicit.
	fallback := "0"
	if price == 20000 {
		fallback = "15000"
	}
	c.NewYearMinor, e = strconv.ParseInt(Env("NEW_YEAR_PRICE_RUB_MINOR", fallback), 10, 64)
	if e != nil || c.NewYearMinor < 0 || c.NewYearMinor >= price {
		return c, errors.New("invalid New Year price")
	}
	c.DSN = os.Getenv("DATABASE_URL")
	c.Origin = Env("PUBLIC_APP_URL", "http://localhost:3000")
	u, err := url.Parse(c.Origin)
	if c.DSN == "" || err != nil {
		return c, errors.New("database and origin required")
	}
	if !c.Production && (u.Scheme != "http" || (u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1") || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "") {
		return c, errors.New("local origin and database required")
	}
	c.Listen = Env("LISTEN_ADDR", "127.0.0.1:8080")
	c.TTL, err = time.ParseDuration(Env("SESSION_TTL_HOURS", "168") + "h")
	if err != nil || c.TTL < time.Hour || c.TTL > 30*24*time.Hour {
		return c, errors.New("invalid session TTL")
	}
	if os.Getenv("TELEGRAM_ENABLED") == "true" {
		c.Telegram = os.Getenv("TELEGRAM_BOT_TOKEN")
		if c.Telegram == "" {
			return c, errors.New("telegram token missing")
		}
	}
	if os.Getenv("MAX_ENABLED") == "true" {
		c.Max = os.Getenv("MAX_BOT_TOKEN")
		if c.Max == "" {
			return c, errors.New("max token missing")
		}
	}
	return c, nil
}
func (c Config) Pool(ctx context.Context) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(c.DSN)
	if err != nil {
		return nil, errors.New("invalid database config")
	}
	cfg.MaxConns = 8
	cfg.MaxConnIdleTime = 5 * time.Minute
	cfg.MaxConnLifetime = time.Hour
	cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err = pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return pool, nil
}
