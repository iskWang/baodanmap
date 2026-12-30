// Package migrations owns the forward-only PostgreSQL migration history.
package migrations

import (
	"context"
	"database/sql"
	"embed"
	"errors"

	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/database"
	"github.com/pressly/goose/v3/lock"
)

//go:embed *.sql
var files embed.FS

const history = "app.goose_db_version"

func Up(ctx context.Context, db *sql.DB) error {
	if err := adopt(ctx, db); err != nil {
		return err
	}
	locker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return err
	}
	provider, err := goose.NewProvider(goose.DialectPostgres, db, files, goose.WithTableName(history), goose.WithSessionLocker(locker))
	if err != nil {
		return err
	}
	_, err = provider.Up(ctx)
	return err
}

// Seed goose once, before it can run any DDL. Bootstrap grants API and worker
// roles INSERT on new tables, so revoke access before publishing the history.
func adopt(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('baodanmap:adopt', 0))`); err != nil {
		return err
	}
	var migrator, exists bool
	if err = tx.QueryRowContext(ctx, `SELECT current_user = 'migrator_role', to_regclass('app.goose_db_version') IS NOT NULL`).Scan(&migrator, &exists); err != nil {
		return err
	}
	if !migrator {
		return errors.New("expected migrator_role")
	}
	s, err := database.NewStore(database.DialectPostgres, history)
	if err != nil {
		return err
	}
	if exists {
		rows, err := s.ListMigrations(ctx, tx)
		if err != nil {
			return err
		}
		if len(rows) == 0 || len(rows) > 3 {
			return errors.New("unknown goose history")
		}
		for i, row := range rows {
			if !row.IsApplied || row.Version != int64(len(rows)-1-i) {
				return errors.New("inconsistent goose history")
			}
		}
		return tx.Commit()
	}
	var fresh bool
	if err = tx.QueryRowContext(ctx, `SELECT NOT EXISTS (
		SELECT 1 FROM pg_catalog.pg_class c
		JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
	)`).Scan(&fresh); err != nil {
		return err
	}
	if !fresh {
		return errors.New("schema does not match migration history")
	}
	if err = s.CreateVersionTable(ctx, tx); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `REVOKE ALL ON app.goose_db_version FROM PUBLIC, api_role, worker_role;
		REVOKE ALL ON SEQUENCE app.goose_db_version_id_seq FROM PUBLIC, api_role, worker_role`); err != nil {
		return err
	}
	if err = s.Insert(ctx, tx, database.InsertRequest{Version: 0}); err != nil {
		return err
	}
	return tx.Commit()
}
