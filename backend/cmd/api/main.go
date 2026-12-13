package main

import (
	"alter/internal/config"
	"alter/internal/httpapi"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	c, err := config.Load()
	if err != nil {
		slog.Error(err.Error())
		os.Exit(1)
	}
	p, err := c.Pool(ctx)
	if err != nil {
		slog.Error("database unavailable")
		os.Exit(1)
	}
	defer p.Close()
	srv := http.Server{Addr: c.Listen, Handler: httpapi.New(c, p), ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 16 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	go func() {
		slog.Info("api listening", "address", c.Listen)
		if e := srv.ListenAndServe(); !errors.Is(e, http.ErrServerClosed) {
			slog.Error("http failed")
			cancel()
		}
	}()
	<-ctx.Done()
	stop, done := context.WithTimeout(context.Background(), 10*time.Second)
	defer done()
	if err = srv.Shutdown(stop); err != nil {
		slog.Warn("shutdown timeout")
	}
}
