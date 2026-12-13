package main

import (
	"database/sql"
	"fmt"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"log/slog"
	"os"
)

func main() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		slog.Error("DATABASE_URL required")
		os.Exit(1)
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		slog.Error("database configuration error")
		os.Exit(1)
	}
	defer db.Close()
	if err = goose.SetDialect("postgres"); err == nil {
		err = goose.Up(db, "db/migrations")
	}
	if err != nil {
		slog.Error("migration failed", "type", fmt.Sprintf("%T", err))
		os.Exit(1)
	}
}
