-- name: ListComparisonCoverages :many
SELECT c.id, c.policy_id, c.clause_version_id, c.coverage_role,
       c.territory_categories, c.display_name, c.effective_date,
       c.terminated_date, c.sum_insured_note, c.endorsement_note,
       c.status, c.created_at, p.insurer_name, p.policy_number_masked,
       (CASE WHEN cv.id IS NULL OR cv.deleted_at IS NOT NULL THEN 'missing'
             ELSE cv.readiness_status END)::text AS clause_readiness
FROM app.coverages AS c
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
LEFT JOIN app.clause_versions AS cv ON cv.id = c.clause_version_id
WHERE c.deleted_at IS NULL
ORDER BY c.effective_date DESC, c.created_at DESC;

-- name: ListComparisonCoveragePeriods :many
SELECT coverage_id, period_start, period_end, period_type
FROM app.coverage_effective_periods
WHERE coverage_id = ANY(sqlc.arg(coverage_ids)::uuid[])
ORDER BY period_start ASC;

-- name: ListComparisonClauseVersions :many
SELECT id, visibility, insurer_name, product_name, product_code, approval_doc_no,
       source_type, source_url, source_url_is_official, file_sha256, total_pages,
       current_revision, readiness_status, parse_warnings_json, created_at
FROM app.clause_versions
WHERE id = ANY(sqlc.arg(clause_version_ids)::uuid[]) AND deleted_at IS NULL;

-- name: ListComparisonClauseSections :many
SELECT s.id, s.clause_version_id, s.revision, s.visibility, s.section_no,
       s.section_type, s.body_system_tags, s.page_start, s.page_end, s.verbatim_text
FROM app.clause_sections AS s
JOIN app.clause_versions AS v ON v.id = s.clause_version_id AND v.current_revision = s.revision
WHERE s.clause_version_id = ANY(sqlc.arg(clause_version_ids)::uuid[])
  AND v.deleted_at IS NULL
ORDER BY s.page_start ASC NULLS LAST, s.id ASC;
