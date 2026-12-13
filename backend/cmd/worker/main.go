package main

import (
	"alter/internal/analysis"
	"alter/internal/config"
	"alter/internal/jobs"
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	c, err := config.Load()
	if err != nil {
		slog.Error(err.Error())
		os.Exit(1)
	}
	if c.Production && c.Role != "worker" {
		slog.Error("wrong role for worker")
		os.Exit(1)
	}
	pool, err := c.Pool(ctx)
	if err != nil {
		slog.Error("database unavailable")
		os.Exit(1)
	}
	defer pool.Close()
	worker := jobs.Worker{Pool: pool, AI: analysis.Fixture{}, Production: c.Production}
	if c.External {
		worker.External, err = analysis.NewDeepSeek(os.Getenv("DEEPSEEK_API_KEY"), config.Env("DEEPSEEK_MODEL", "deepseek-flash"))
		if err != nil {
			slog.Error("DeepSeek credentials or model missing or invalid")
			os.Exit(1)
		}
		worker.DailyLimit = c.DailyLimit
	}
	slog.Info("worker ready", "external_opt_in", c.External)
	worker.Run(ctx)
}
