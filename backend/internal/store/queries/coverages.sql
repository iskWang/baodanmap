-- name: ListCoverages :many
SELECT c.id, c.policy_id, c.clause_version_id, c.coverage_role,
       c.territory_categories, c.display_name, c.effective_date,
       c.terminated_date, c.sum_insured_note, c.endorsement_note,
       c.status, c.created_at,
       (CASE WHEN cv.id IS NULL OR cv.deleted_at IS NOT NULL THEN 'missing'
             ELSE cv.readiness_status END)::text AS clause_readiness
FROM app.coverages AS c
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
LEFT JOIN app.clause_versions AS cv ON cv.id = c.clause_version_id
WHERE c.deleted_at IS NULL
  AND (sqlc.narg(policy_id)::uuid IS NULL OR c.policy_id = sqlc.narg(policy_id)::uuid)
ORDER BY c.effective_date DESC, c.created_at DESC;

-- name: GetCoverage :one
SELECT c.id, c.policy_id, c.clause_version_id, c.coverage_role,
       c.territory_categories, c.display_name, c.effective_date,
       c.terminated_date, c.sum_insured_note, c.endorsement_note,
       c.status, c.created_at,
       (CASE WHEN cv.id IS NULL OR cv.deleted_at IS NOT NULL THEN 'missing'
             ELSE cv.readiness_status END)::text AS clause_readiness
FROM app.coverages AS c
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
LEFT JOIN app.clause_versions AS cv ON cv.id = c.clause_version_id
WHERE c.id = sqlc.arg(coverage_id) AND c.deleted_at IS NULL;

-- name: ListCoverageMap :many
-- Keywords mark territories in the service; they never remove coverage rows.
SELECT c.id, c.policy_id, c.clause_version_id, c.coverage_role,
       c.territory_categories, c.display_name, c.effective_date,
       c.terminated_date, c.sum_insured_note, c.endorsement_note,
       c.status, c.created_at, p.insurer_name,
       (CASE WHEN cv.id IS NULL OR cv.deleted_at IS NOT NULL THEN 'missing'
             ELSE cv.readiness_status END)::text AS clause_readiness
FROM app.coverages AS c
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
LEFT JOIN app.clause_versions AS cv ON cv.id = c.clause_version_id
WHERE c.deleted_at IS NULL
ORDER BY c.effective_date DESC, c.created_at DESC;

-- name: CreateCoverage :one
INSERT INTO app.coverages (
    owner_id, policy_id, clause_version_id, coverage_role, territory_categories,
    display_name, effective_date, terminated_date, sum_insured_note, endorsement_note, status
) VALUES (
    sqlc.arg(owner_id), sqlc.arg(policy_id), sqlc.narg(clause_version_id),
    sqlc.arg(coverage_role), sqlc.arg(territory_categories), sqlc.arg(display_name),
    sqlc.arg(effective_date), sqlc.narg(terminated_date), sqlc.narg(sum_insured_note),
    sqlc.narg(endorsement_note), sqlc.arg(status)
)
RETURNING id;

-- name: UpdateCoverage :execrows
UPDATE app.coverages
SET clause_version_id = CASE WHEN sqlc.arg(apply_clause_version_id)::boolean
        THEN sqlc.narg(clause_version_id)::uuid ELSE clause_version_id END,
    coverage_role = COALESCE(sqlc.narg(coverage_role)::text, coverage_role),
    territory_categories = COALESCE(sqlc.narg(territory_categories)::text[], territory_categories),
    display_name = COALESCE(sqlc.narg(display_name)::text, display_name),
    effective_date = COALESCE(sqlc.narg(effective_date)::date, effective_date),
    terminated_date = CASE WHEN sqlc.arg(apply_terminated_date)::boolean
        THEN sqlc.narg(terminated_date)::date ELSE terminated_date END,
    sum_insured_note = CASE WHEN sqlc.arg(apply_sum_insured_note)::boolean
        THEN sqlc.narg(sum_insured_note)::text ELSE sum_insured_note END,
    endorsement_note = CASE WHEN sqlc.arg(apply_endorsement_note)::boolean
        THEN sqlc.narg(endorsement_note)::text ELSE endorsement_note END,
    status = COALESCE(sqlc.narg(status)::text, status)
WHERE id = sqlc.arg(coverage_id) AND deleted_at IS NULL;

-- name: LockCoverageForDeletion :one
SELECT c.id
FROM app.coverages AS c
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
WHERE c.id = sqlc.arg(coverage_id) AND c.deleted_at IS NULL
FOR UPDATE OF c;

-- name: LockPolicyCoveragesForDeletion :many
SELECT id FROM app.coverages
WHERE policy_id = sqlc.arg(policy_id) AND deleted_at IS NULL
ORDER BY id ASC
FOR UPDATE;

-- name: CountLivePolicyCoverages :one
SELECT count(*) FROM app.coverages
WHERE policy_id = sqlc.arg(policy_id) AND deleted_at IS NULL;

-- name: ListCoverageNotesForScrub :many
SELECT n.medical_event_id, n.coverage_id, n.version
FROM app.event_clause_notes AS n
JOIN app.medical_events AS e ON e.id = n.medical_event_id AND e.deleted_at IS NULL
WHERE n.coverage_id = ANY(sqlc.arg(coverage_ids)::uuid[])
  AND (n.personal_memo <> '' OR n.reviewed)
ORDER BY n.medical_event_id ASC, n.coverage_id ASC;

-- name: ScrubCoverageNote :one
SELECT 1::integer AS scrubbed
FROM app.update_event_clause_note(
    sqlc.arg(owner_id)::uuid, sqlc.arg(event_id)::uuid, sqlc.arg(coverage_id)::uuid,
    sqlc.arg(expected_version)::integer, false, ''
);

-- name: SoftDeleteCoverage :exec
UPDATE app.coverages
SET deleted_at = clock_timestamp()
WHERE id = sqlc.arg(coverage_id) AND deleted_at IS NULL;

-- name: SoftDeletePolicyCoverages :exec
UPDATE app.coverages
SET deleted_at = clock_timestamp()
WHERE policy_id = sqlc.arg(policy_id) AND deleted_at IS NULL;

-- name: DeleteCoveragePeriodsForCoverages :exec
DELETE FROM app.coverage_effective_periods
WHERE coverage_id = ANY(sqlc.arg(coverage_ids)::uuid[]);

-- name: GetLiveCoverageID :one
SELECT c.id
FROM app.coverages AS c
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
WHERE c.id = sqlc.arg(coverage_id) AND c.deleted_at IS NULL;

-- name: ListCoveragePeriods :many
SELECT id, coverage_id, period_start, period_end, period_type, created_at
FROM app.coverage_effective_periods
WHERE coverage_id = sqlc.arg(coverage_id)
ORDER BY period_start ASC, created_at ASC;

-- name: CreateCoveragePeriod :one
INSERT INTO app.coverage_effective_periods (owner_id, coverage_id, period_start, period_end, period_type)
VALUES (sqlc.arg(owner_id), sqlc.arg(coverage_id), sqlc.arg(period_start),
        sqlc.narg(period_end), sqlc.arg(period_type))
RETURNING id, coverage_id, period_start, period_end, period_type, created_at;

-- name: DeleteCoveragePeriod :one
DELETE FROM app.coverage_effective_periods
WHERE id = sqlc.arg(period_id) AND coverage_id = sqlc.arg(coverage_id)
RETURNING id;
