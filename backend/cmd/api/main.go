package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/iskWang/baodanmap/backend/internal/auth"
	"github.com/iskWang/baodanmap/backend/internal/handler"
	"github.com/iskWang/baodanmap/backend/internal/service"
	"github.com/iskWang/baodanmap/backend/internal/store"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if err := run(); err != nil {
		// Never print DSNs, tokens, or driver diagnostics.
		log.Fatal("API startup or serving failed")
	}
}

func run() error {
	verifier, err := auth.NewVerifier(os.Getenv("GOTRUE_JWKS_URL"), os.Getenv("GOTRUE_JWT_ISSUER"), os.Getenv("GOTRUE_JWT_AUDIENCE"))
	if err != nil {
		return err
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL is required")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return err
	}
	cfg.AfterConnect = store.RegisterTypes
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return err
	}
	defer pool.Close()
	var safe bool
	if err := pool.QueryRow(ctx, `SELECT current_user = 'api_role' AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname = current_user`).Scan(&safe); err != nil || !safe {
		return errors.New("invalid runtime database role")
	}
	routes, err := handler.New(service.New(store.New(pool)), verifier, os.Getenv("FRONTEND_URL"))
	if err != nil {
		return err
	}
	server := http.Server{Addr: ":8000", Handler: routes, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 90 * time.Second}
	return server.ListenAndServe()
}
