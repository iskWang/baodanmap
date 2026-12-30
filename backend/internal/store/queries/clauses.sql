-- name: ListClauseVersions :many
SELECT id, visibility, insurer_name, product_name, product_code,
       approval_doc_no, source_type, source_url, source_url_is_official,
       file_sha256, total_pages, current_revision, readiness_status,
       parse_warnings_json, created_at
FROM app.clause_versions
WHERE visibility IN ('private_upload', 'public_catalog') AND deleted_at IS NULL
ORDER BY created_at DESC;

-- name: CreateClauseVersion :one
INSERT INTO app.clause_versions (
    visibility, owner_id, insurer_name, product_name, product_code,
    approval_doc_no, source_type, source_url, source_url_is_official,
    file_sha256, total_pages, readiness_status, parse_warnings_json
) VALUES (
    'private_upload', sqlc.arg(owner_id), sqlc.arg(insurer_name),
    sqlc.arg(product_name), sqlc.narg(product_code), sqlc.narg(approval_doc_no),
    sqlc.arg(source_type), sqlc.narg(source_url), sqlc.arg(source_url_is_official),
    sqlc.narg(file_sha256), sqlc.narg(total_pages), sqlc.arg(readiness_status),
    sqlc.arg(parse_warnings_json)::jsonb
)
RETURNING id, visibility, insurer_name, product_name, product_code,
          approval_doc_no, source_type, source_url, source_url_is_official,
          file_sha256, total_pages, current_revision, readiness_status,
          parse_warnings_json, created_at;

-- name: GetClauseVersion :one
SELECT id, visibility, insurer_name, product_name, product_code,
       approval_doc_no, source_type, source_url, source_url_is_official,
       file_sha256, total_pages, current_revision, readiness_status,
       parse_warnings_json, created_at
FROM app.clause_versions
WHERE id = sqlc.arg(clause_version_id)
  AND visibility IN ('private_upload', 'public_catalog') AND deleted_at IS NULL;

-- name: UpdateClauseVersion :one
UPDATE app.clause_versions
SET insurer_name = COALESCE(sqlc.narg(insurer_name)::text, insurer_name),
    product_name = COALESCE(sqlc.narg(product_name)::text, product_name),
    product_code = CASE WHEN sqlc.arg(apply_product_code)::boolean
        THEN sqlc.narg(product_code)::text ELSE product_code END,
    approval_doc_no = CASE WHEN sqlc.arg(apply_approval_doc_no)::boolean
        THEN sqlc.narg(approval_doc_no)::text ELSE approval_doc_no END,
    source_type = COALESCE(sqlc.narg(source_type)::text, source_type),
    source_url = CASE WHEN sqlc.arg(apply_source_url)::boolean
        THEN sqlc.narg(source_url)::text ELSE source_url END,
    source_url_is_official = COALESCE(sqlc.narg(source_url_is_official)::boolean, source_url_is_official),
    file_sha256 = CASE WHEN sqlc.arg(apply_file_sha256)::boolean
        THEN sqlc.narg(file_sha256)::text ELSE file_sha256 END,
    total_pages = CASE WHEN sqlc.arg(apply_total_pages)::boolean
        THEN sqlc.narg(total_pages)::integer ELSE total_pages END,
    readiness_status = COALESCE(sqlc.narg(readiness_status)::text, readiness_status),
    parse_warnings_json = COALESCE(sqlc.narg(parse_warnings_json)::jsonb, parse_warnings_json)
WHERE id = sqlc.arg(clause_version_id)
  AND visibility = 'private_upload' AND deleted_at IS NULL
RETURNING id, visibility, insurer_name, product_name, product_code,
          approval_doc_no, source_type, source_url, source_url_is_official,
          file_sha256, total_pages, current_revision, readiness_status,
          parse_warnings_json, created_at;

-- name: SoftDeleteClauseVersion :one
-- Live coverages keep their binding; coverage reads report the deleted clause as missing.
UPDATE app.clause_versions
SET deleted_at = clock_timestamp()
WHERE id = sqlc.arg(clause_version_id)
  AND visibility = 'private_upload' AND deleted_at IS NULL
RETURNING id;

-- name: GetLiveClauseVersionID :one
SELECT id
FROM app.clause_versions
WHERE id = sqlc.arg(clause_version_id)
  AND visibility IN ('private_upload', 'public_catalog') AND deleted_at IS NULL;

-- name: ListClauseSections :many
SELECT s.id, s.clause_version_id, s.revision, s.visibility, s.section_no,
       s.section_type, s.body_system_tags, s.page_start, s.page_end, s.verbatim_text
FROM app.clause_sections AS s
JOIN app.clause_versions AS v ON v.id = s.clause_version_id
    AND v.current_revision = s.revision AND v.visibility = s.visibility
WHERE v.id = sqlc.arg(clause_version_id) AND v.deleted_at IS NULL
  AND v.visibility IN ('private_upload', 'public_catalog')
  AND (sqlc.narg(section_type)::text IS NULL OR s.section_type = sqlc.narg(section_type)::text)
  AND (sqlc.narg(body_system)::text IS NULL OR sqlc.narg(body_system)::text = ANY(s.body_system_tags))
  AND (sqlc.narg(keyword_pattern)::text IS NULL
       OR s.verbatim_text ILIKE sqlc.narg(keyword_pattern)::text ESCAPE E'\\'
       OR COALESCE(s.section_no, '') ILIKE sqlc.narg(keyword_pattern)::text ESCAPE E'\\')
ORDER BY s.page_start ASC NULLS LAST, s.id ASC;

-- name: ListDemoClauseVersions :many
SELECT id, visibility, insurer_name, product_name, product_code,
       approval_doc_no, source_type, source_url, source_url_is_official,
       file_sha256, total_pages, current_revision, readiness_status,
       parse_warnings_json, created_at
FROM app.clause_versions
WHERE visibility = 'synthetic_demo' AND deleted_at IS NULL
ORDER BY created_at DESC;

-- name: GetLiveDemoClauseVersionID :one
SELECT id
FROM app.clause_versions
WHERE id = sqlc.arg(clause_version_id)
  AND visibility = 'synthetic_demo' AND deleted_at IS NULL;

-- name: ListDemoClauseSections :many
SELECT s.id, s.clause_version_id, s.revision, s.visibility, s.section_no,
       s.section_type, s.body_system_tags, s.page_start, s.page_end, s.verbatim_text
FROM app.clause_sections AS s
JOIN app.clause_versions AS v ON v.id = s.clause_version_id
    AND v.current_revision = s.revision
WHERE v.id = sqlc.arg(clause_version_id) AND v.deleted_at IS NULL
  AND v.visibility = 'synthetic_demo' AND s.visibility = 'synthetic_demo'
ORDER BY s.page_start ASC NULLS LAST, s.id ASC;
