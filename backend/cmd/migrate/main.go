package main

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"strings"

	"github.com/iskWang/baodanmap/backend/migrations"
	_ "github.com/jackc/pgx/v5/stdlib"
)

func main() {
	if len(os.Args) != 1 {
		fmt.Fprintln(os.Stderr, "usage: migrate")
		os.Exit(2)
	}
	url := os.Getenv("MIGRATOR_DATABASE_URL")
	if strings.TrimSpace(url) == "" {
		fmt.Fprintln(os.Stderr, "MIGRATOR_DATABASE_URL is required")
		os.Exit(1)
	}
	if err := migrate(url); err != nil {
		// Driver errors can contain connection details or rejected row values.
		fmt.Fprintln(os.Stderr, "database migration failed")
		os.Exit(1)
	}
}

func migrate(url string) error {
	db, err := sql.Open("pgx", url)
	if err != nil {
		return err
	}
	defer db.Close()
	return migrations.Up(context.Background(), db)
}
