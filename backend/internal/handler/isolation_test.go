package handler_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/handler"
	"github.com/iskWang/baodanmap/backend/internal/service"
	"github.com/iskWang/baodanmap/backend/internal/store"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

func testPool(t *testing.T, env, role string) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv(env)
	if url == "" {
		t.Fatalf("missing %s", env)
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil || cfg.ConnConfig.User != role || !strings.HasSuffix(cfg.ConnConfig.Database, "_test") {
		t.Fatalf("%s must use %s and an isolated *_test database", env, role)
	}
	cfg.MaxConns = 1
	cfg.AfterConnect = store.RegisterTypes
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func assertClean(t *testing.T, pool *pgxpool.Pool, pid int) {
	t.Helper()
	var clean bool
	err := pool.QueryRow(t.Context(), `SELECT pg_backend_pid() = $1
		AND coalesce(current_setting('app.current_owner_id', true),'') = ''
		AND coalesce(current_setting('app.allow_synthetic_demo', true),'') IN ('','off')`, pid).Scan(&clean)
	if err != nil || !clean {
		t.Fatalf("connection replaced or session privilege retained: %v", err)
	}
}

func TestPostgresIsolation(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" && os.Getenv("TEST_MIGRATOR_DATABASE_URL") == "" {
		t.Skip("requires isolated PostgreSQL; see backend README")
	}
	ctx := t.Context()
	pool := testPool(t, "TEST_DATABASE_URL", "api_role")
	seed := testPool(t, "TEST_MIGRATOR_DATABASE_URL", "migrator_role")
	s := store.New(pool)
	var pid int
	if err := pool.QueryRow(ctx, `SELECT pg_backend_pid() WHERE current_user = 'api_role' AND NOT has_table_privilege('app.goose_db_version','INSERT')`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	a, b := uuid.New(), uuid.New()
	args := db.CreatePolicyParams{OwnerID: b, InsurerName: "fixture", EffectiveDate: pgtype.Date{Time: time.Now(), Valid: true}, Status: "active"}
	var policy uuid.UUID
	err := s.Tenant(ctx, b, func(q *db.Queries) error {
		row, err := q.CreatePolicy(ctx, args)
		policy = row.ID
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := seed.Exec(context.Background(), `DELETE FROM app.policies WHERE id=$1`, policy); err != nil {
			t.Error(err)
		}
	})
	assertClean(t, pool, pid)
	t.Run("tenant", func(t *testing.T) {
		err := s.Tenant(ctx, a, func(q *db.Queries) error {
			if _, err := q.GetPolicy(ctx, policy); !errors.Is(err, pgx.ErrNoRows) {
				t.Fatalf("cross-owner read: %v", err)
			}
			return q.SoftDeletePolicy(ctx, policy)
		})
		if err != nil {
			t.Fatal(err)
		}
		assertClean(t, pool, pid)
		err = s.Tenant(ctx, a, func(q *db.Queries) error {
			_, err := q.CreatePolicy(ctx, args)
			return err
		})
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "42501" {
			t.Fatalf("expected RLS refusal, got %v", err)
		}
		assertClean(t, pool, pid)
	})
	t.Run("demo", func(t *testing.T) {
		routes, err := handler.New(service.New(s), nil, "")
		if err != nil {
			t.Fatal(err)
		}
		checkDemo(t, routes, seed)
		assertClean(t, pool, pid)
		err = s.Demo(ctx, func(q *db.Queries) error {
			_, err := q.CreatePolicy(ctx, args)
			return err
		})
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "25006" {
			t.Fatalf("expected read-only transaction, got %v", err)
		}
		assertClean(t, pool, pid)
	})
	err = s.Tenant(ctx, b, func(q *db.Queries) error {
		if _, err := q.GetPolicy(ctx, policy); err != nil {
			return err
		}
		rows, err := q.ListDemoClauseVersions(ctx)
		if len(rows) != 0 {
			t.Fatal("tenant retained demo access")
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	assertClean(t, pool, pid)
}

func checkDemo(t *testing.T, routes http.Handler, seed *pgxpool.Pool) {
	t.Helper()
	// Section rows are immutable. Reuse stable synthetic fixtures in the test
	// database instead of bypassing the database's delete guard.
	ids := map[string]uuid.UUID{}
	for _, visibility := range []string{"synthetic_demo", "public_catalog", "private_upload"} {
		id := uuid.NewSHA1(uuid.NameSpaceOID, []byte("baodanmap/test/"+visibility))
		ids[visibility] = id
		err := pgx.BeginFunc(t.Context(), seed, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `INSERT INTO app.clause_versions(id,visibility,owner_id,insurer_name,product_name)
				VALUES ($1,$2,CASE WHEN $2='private_upload' THEN $1::uuid END,'fixture','fixture') ON CONFLICT (id) DO NOTHING`, id, visibility)
			if err != nil {
				return err
			}
			_, err = tx.Exec(t.Context(), `INSERT INTO app.clause_sections(id,clause_version_id,revision,visibility,owner_id,section_type,verbatim_text)
				SELECT id,id,1,visibility,owner_id,'benefit',visibility FROM app.clause_versions WHERE id=$1 ON CONFLICT (id) DO NOTHING`, id)
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	const path = "/api/v1/demo/clause-versions"
	call := func(method, url string, status int) []byte {
		t.Helper()
		w := httptest.NewRecorder()
		routes.ServeHTTP(w, httptest.NewRequest(method, url, nil))
		if w.Code != status {
			t.Fatalf("%s %s: got %d want %d", method, url, w.Code, status)
		}
		return w.Body.Bytes()
	}
	var rows []struct {
		ID         uuid.UUID
		Visibility string
	}
	if err := json.Unmarshal(call("GET", path, 200), &rows); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, row := range rows {
		if row.Visibility != "synthetic_demo" {
			t.Fatal("non-demo version exposed")
		}
		found = found || row.ID == ids["synthetic_demo"]
	}
	if !found {
		t.Fatal("missing demo fixture")
	}
	for visibility, id := range ids {
		url := path + "/" + id.String() + "/sections"
		if visibility != "synthetic_demo" {
			call("GET", url, 404)
			continue
		}
		var sections []struct {
			Text string `json:"verbatim_text"`
		}
		if err := json.Unmarshal(call("GET", url, 200), &sections); err != nil || len(sections) != 1 || sections[0].Text != visibility {
			t.Fatal("unexpected demo sections")
		}
		call("POST", url, 405)
	}
	call("POST", path, 405)
}
