#!/usr/bin/env bash
set -euo pipefail

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${GOTRUE_DB_PASSWORD:?GOTRUE_DB_PASSWORD is required}"
: "${MIGRATOR_DB_PASSWORD:?MIGRATOR_DB_PASSWORD is required}"
: "${API_DB_PASSWORD:?API_DB_PASSWORD is required}"
: "${WORKER_DB_PASSWORD:?WORKER_DB_PASSWORD is required}"

psql \
  -q \
  -v ON_ERROR_STOP=1 \
  -v db_name="$POSTGRES_DB" \
  -v gotrue_pw="$GOTRUE_DB_PASSWORD" \
  -v migrator_pw="$MIGRATOR_DB_PASSWORD" \
  -v api_pw="$API_DB_PASSWORD" \
  -v worker_pw="$WORKER_DB_PASSWORD" \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" <<'SQL'
BEGIN;

-- Required extensions (installed in public; USAGE remains available, CREATE revoked below)
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Lock down public schema against non-superuser object creation
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Pass passwords into transaction-local GUCs silently (never echo plaintext to stdout)
SELECT set_config('init.gotrue_pw', :'gotrue_pw', true) IS NOT NULL \g /dev/null
SELECT set_config('init.migrator_pw', :'migrator_pw', true) IS NOT NULL \g /dev/null
SELECT set_config('init.api_pw', :'api_pw', true) IS NOT NULL \g /dev/null
SELECT set_config('init.worker_pw', :'worker_pw', true) IS NOT NULL \g /dev/null

DO $$
DECLARE
  role_rec RECORD;
BEGIN
  FOR role_rec IN
    SELECT * FROM (
      VALUES
        ('gotrue_role', 'init.gotrue_pw'),
        ('migrator_role', 'init.migrator_pw'),
        ('api_role', 'init.api_pw'),
        ('worker_role', 'init.worker_pw')
    ) AS r(role_name, pw_guc)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_rec.role_name) THEN
      EXECUTE format(
        'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
        role_rec.role_name,
        current_setting(role_rec.pw_guc)
      );
    ELSE
      EXECUTE format(
        'ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
        role_rec.role_name,
        current_setting(role_rec.pw_guc)
      );
    END IF;
  END LOOP;
END
$$;

-- Database connection grants
GRANT CONNECT ON DATABASE :"db_name" TO gotrue_role, migrator_role, api_role, worker_role;

-- auth schema: owned exclusively by gotrue_role; invisible to api_role and worker_role
CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION gotrue_role;
REVOKE ALL ON SCHEMA auth FROM PUBLIC;

-- app schema: owned by migrator_role; minimal USAGE + DML for api_role and worker_role
CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION migrator_role;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO api_role, worker_role;

-- Default privileges for objects created by migrator_role in app schema:
-- Append-only by default (SELECT, INSERT); mutable tables receive explicit UPDATE/DELETE in migrations.
ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
  GRANT SELECT, INSERT ON TABLES TO api_role, worker_role;

ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
  GRANT USAGE, SELECT ON SEQUENCES TO api_role, worker_role;

ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
  GRANT EXECUTE ON FUNCTIONS TO api_role, worker_role;

COMMIT;
SQL
