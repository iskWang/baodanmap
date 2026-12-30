-- name: ListPolicies :many
SELECT id, insurer_name, policy_number_masked, effective_date, status, created_at
FROM app.policies
WHERE deleted_at IS NULL
ORDER BY effective_date DESC, created_at DESC;

-- name: GetPolicy :one
SELECT id, insurer_name, policy_number_masked, effective_date, status, created_at
FROM app.policies
WHERE id = sqlc.arg(policy_id) AND deleted_at IS NULL;

-- name: CreatePolicy :one
INSERT INTO app.policies (owner_id, insurer_name, policy_number_masked, effective_date, status)
VALUES (sqlc.arg(owner_id), sqlc.arg(insurer_name), sqlc.narg(policy_number_masked),
        sqlc.arg(effective_date), sqlc.arg(status))
RETURNING id, insurer_name, policy_number_masked, effective_date, status, created_at;

-- name: UpdatePolicy :one
UPDATE app.policies
SET insurer_name = COALESCE(sqlc.narg(insurer_name)::text, insurer_name),
    policy_number_masked = CASE WHEN sqlc.arg(apply_policy_number_masked)::boolean
        THEN sqlc.narg(policy_number_masked)::text ELSE policy_number_masked END,
    effective_date = COALESCE(sqlc.narg(effective_date)::date, effective_date),
    status = COALESCE(sqlc.narg(status)::text, status)
WHERE id = sqlc.arg(policy_id) AND deleted_at IS NULL
RETURNING id, insurer_name, policy_number_masked, effective_date, status, created_at;

-- name: LockPolicyForDeletion :one
SELECT id FROM app.policies
WHERE id = sqlc.arg(policy_id) AND deleted_at IS NULL
FOR UPDATE;

-- name: SoftDeletePolicy :exec
UPDATE app.policies
SET deleted_at = clock_timestamp()
WHERE id = sqlc.arg(policy_id) AND deleted_at IS NULL;
