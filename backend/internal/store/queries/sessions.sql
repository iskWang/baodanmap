-- name: SetTenantSession :exec
SELECT set_config('app.current_owner_id', sqlc.arg(owner_id)::text, true),
       set_config('app.allow_synthetic_demo', 'off', true);

-- name: SetDemoSession :exec
SELECT set_config('app.current_owner_id', '', true),
       set_config('app.allow_synthetic_demo', 'on', true);

-- name: AcquireOwnerWriteLock :exec
SELECT pg_advisory_xact_lock(hashtextextended('baodanmap:owner_write:' || sqlc.arg(owner_id)::text, 0));
