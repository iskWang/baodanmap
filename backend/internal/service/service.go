// Package service implements BaoDanMap use cases without HTTP or unscoped SQL.
package service

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/store"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

//go:embed data/*.json
var dataFiles embed.FS

type Service struct {
	db *store.Store
}

func New(database *store.Store) *Service { return &Service{db: database} }

func tenant[T any](ctx context.Context, s *Service, owner uuid.UUID, work func(*db.Queries) (T, error)) (T, error) {
	if s.db == nil {
		var zero T
		return zero, problem(http.StatusServiceUnavailable, commonMessages["unconfigured"])
	}
	var value T
	err := s.db.Tenant(ctx, owner, func(q *db.Queries) error {
		var err error
		value, err = work(q)
		return err
	})
	return value, err
}

func demo[T any](ctx context.Context, s *Service, work func(*db.Queries) (T, error)) (T, error) {
	if s.db == nil {
		var zero T
		return zero, problem(http.StatusServiceUnavailable, commonMessages["unconfigured"])
	}
	var value T
	err := s.db.Demo(ctx, func(q *db.Queries) error {
		var err error
		value, err = work(q)
		return err
	})
	return value, err
}

// Problem carries only safe, client-facing error details. Never wrap raw SQL
// errors in this type: PostgreSQL diagnostic fields can contain private values.
type Problem struct {
	Status int
	Detail any
}

func (p *Problem) Error() string { return fmt.Sprintf("request failed (%d)", p.Status) }

func problem(status int, detail any) *Problem { return &Problem{Status: status, Detail: detail} }

func notFound(err error, message string) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return problem(http.StatusNotFound, message)
	}
	return err
}

func integrity(err error, conflict, invalid string) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return err
	}
	switch pgErr.Code {
	case "23505": // unique_violation
		return problem(http.StatusConflict, conflict)
	case "23502", "23503", "23514": // not_null, foreign_key, check_violation
		return problem(http.StatusBadRequest, invalid)
	default:
		return err
	}
}

var commonMessages = readData[map[string]string]("common.json")

func readData[T any](name string) T {
	raw, err := dataFiles.ReadFile("data/" + name)
	if err != nil {
		panic(err)
	}
	var value T
	if err := json.Unmarshal(raw, &value); err != nil {
		panic(err)
	}
	return value
}

func mapRows[A, B any](rows []A, f func(A) B) []B {
	out := make([]B, len(rows))
	for i, row := range rows {
		out[i] = f(row)
	}
	return out
}
