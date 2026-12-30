-- name: ListMedicalEvents :many
SELECT id, title, keyword_query, event_date_start, event_date_end,
       followup_date, stage, created_at
FROM app.medical_events
WHERE deleted_at IS NULL
ORDER BY created_at DESC;

-- name: GetMedicalEvent :one
SELECT id, title, keyword_query, event_date_start, event_date_end,
       followup_date, stage, created_at
FROM app.medical_events
WHERE id = sqlc.arg(event_id) AND deleted_at IS NULL;

-- name: CreateMedicalEvent :one
INSERT INTO app.medical_events (
    owner_id, title, keyword_query, event_date_start, event_date_end, followup_date, stage
) VALUES (
    sqlc.arg(owner_id), sqlc.arg(title), sqlc.narg(keyword_query), sqlc.narg(event_date_start),
    sqlc.narg(event_date_end), sqlc.narg(followup_date), sqlc.arg(stage)
)
RETURNING id, title, keyword_query, event_date_start, event_date_end,
          followup_date, stage, created_at;

-- name: UpdateMedicalEvent :one
UPDATE app.medical_events
SET title = COALESCE(sqlc.narg(title)::text, title),
    keyword_query = CASE WHEN sqlc.arg(apply_keyword_query)::boolean
        THEN sqlc.narg(keyword_query)::text ELSE keyword_query END,
    event_date_start = CASE WHEN sqlc.arg(apply_event_date_start)::boolean
        THEN sqlc.narg(event_date_start)::date ELSE event_date_start END,
    event_date_end = CASE WHEN sqlc.arg(apply_event_date_end)::boolean
        THEN sqlc.narg(event_date_end)::date ELSE event_date_end END,
    followup_date = CASE WHEN sqlc.arg(apply_followup_date)::boolean
        THEN sqlc.narg(followup_date)::date ELSE followup_date END,
    stage = COALESCE(sqlc.narg(stage)::text, stage)
WHERE id = sqlc.arg(event_id) AND deleted_at IS NULL
RETURNING id, title, keyword_query, event_date_start, event_date_end,
          followup_date, stage, created_at;

-- name: LockMedicalEventForDeletion :one
-- Lock after the owner advisory lock, before scrubbing children under the live parent.
SELECT id
FROM app.medical_events
WHERE id = sqlc.arg(event_id) AND deleted_at IS NULL
FOR UPDATE;

-- name: ScrubEventGuidedContext :exec
UPDATE app.event_guided_contexts
SET cause_type = 'unknown',
    body_systems = '{}'::text[],
    care_setting = 'unknown',
    location_type = 'unknown',
    nhi_status = 'unknown',
    domain_requirements_json = '{}'::jsonb
WHERE medical_event_id = sqlc.arg(event_id);

-- name: ListEventNotesForScrub :many
SELECT n.coverage_id, n.version
FROM app.event_clause_notes AS n
JOIN app.coverages AS c ON c.id = n.coverage_id AND c.deleted_at IS NULL
JOIN app.policies AS p ON p.id = c.policy_id AND p.deleted_at IS NULL
WHERE n.medical_event_id = sqlc.arg(event_id)
  AND (n.personal_memo <> '' OR n.reviewed)
ORDER BY n.coverage_id ASC;

-- name: SoftDeleteEventClinicalFacts :exec
UPDATE app.clinical_facts
SET deleted_at = clock_timestamp()
WHERE medical_event_id = sqlc.arg(event_id) AND deleted_at IS NULL;

-- name: SoftDeleteMedicalEvent :exec
UPDATE app.medical_events
SET deleted_at = clock_timestamp()
WHERE id = sqlc.arg(event_id) AND deleted_at IS NULL;

-- name: GetEventGuidedContext :one
SELECT id, medical_event_id, cause_type, body_systems, care_setting,
       location_type, nhi_status, domain_requirements_json, updated_at
FROM app.event_guided_contexts
WHERE medical_event_id = sqlc.arg(event_id);

-- name: UpsertEventGuidedContext :one
INSERT INTO app.event_guided_contexts (
    owner_id, medical_event_id, cause_type, body_systems, care_setting,
    location_type, nhi_status, domain_requirements_json
) VALUES (
    sqlc.arg(owner_id), sqlc.arg(event_id), sqlc.arg(cause_type), sqlc.arg(body_systems)::text[],
    sqlc.arg(care_setting), sqlc.arg(location_type), sqlc.arg(nhi_status),
    sqlc.arg(domain_requirements_json)::jsonb
)
ON CONFLICT (medical_event_id) DO UPDATE
SET cause_type = EXCLUDED.cause_type,
    body_systems = EXCLUDED.body_systems,
    care_setting = EXCLUDED.care_setting,
    location_type = EXCLUDED.location_type,
    nhi_status = EXCLUDED.nhi_status,
    domain_requirements_json = EXCLUDED.domain_requirements_json
RETURNING id, medical_event_id, cause_type, body_systems, care_setting,
          location_type, nhi_status, domain_requirements_json, updated_at;

-- name: ListClinicalFacts :many
SELECT id, medical_event_id, fact_stage, fact_type, care_setting,
       event_start_date, event_end_date, raw_date_text, date_ambiguous,
       description, standard_code_optional, source_type, created_at
FROM app.clinical_facts
WHERE medical_event_id = sqlc.arg(event_id) AND deleted_at IS NULL
ORDER BY event_start_date ASC NULLS LAST, created_at ASC;

-- name: CreateClinicalFact :one
INSERT INTO app.clinical_facts (
    owner_id, medical_event_id, fact_stage, fact_type, care_setting,
    event_start_date, event_end_date, raw_date_text, date_ambiguous,
    description, standard_code_optional, source_type
) VALUES (
    sqlc.arg(owner_id), sqlc.arg(event_id), sqlc.arg(fact_stage), sqlc.arg(fact_type),
    sqlc.arg(care_setting), sqlc.narg(event_start_date), sqlc.narg(event_end_date),
    sqlc.narg(raw_date_text), sqlc.arg(date_ambiguous), sqlc.arg(description),
    sqlc.narg(standard_code_optional), sqlc.arg(source_type)
)
RETURNING id, medical_event_id, fact_stage, fact_type, care_setting,
          event_start_date, event_end_date, raw_date_text, date_ambiguous,
          description, standard_code_optional, source_type, created_at;

-- name: SoftDeleteClinicalFact :one
UPDATE app.clinical_facts
SET deleted_at = clock_timestamp()
WHERE id = sqlc.arg(fact_id) AND medical_event_id = sqlc.arg(event_id) AND deleted_at IS NULL
RETURNING id;

-- name: ListEventClauseNotes :many
SELECT id, medical_event_id, coverage_id, reviewed, personal_memo, version, updated_at
FROM app.event_clause_notes
WHERE medical_event_id = sqlc.arg(event_id)
ORDER BY updated_at DESC;

-- name: CreateEventClauseNote :one
INSERT INTO app.event_clause_notes (owner_id, medical_event_id, coverage_id, reviewed, personal_memo)
VALUES (sqlc.arg(owner_id), sqlc.arg(event_id), sqlc.arg(coverage_id),
        sqlc.arg(reviewed), sqlc.arg(personal_memo))
RETURNING id, medical_event_id, coverage_id, reviewed, personal_memo, version, updated_at;

-- name: UpdateEventClauseNote :one
-- No result means stale or missing; distinguish via GetEventClauseNoteVersion in the same transaction.
-- Name and cast the RETURNS TABLE columns for sqlc's static analyzer.
SELECT result.version::integer AS version, result.updated_at::timestamptz AS updated_at
FROM app.update_event_clause_note(
    sqlc.arg(owner_id)::uuid, sqlc.arg(event_id)::uuid, sqlc.arg(coverage_id)::uuid,
    sqlc.arg(expected_version)::integer, sqlc.arg(reviewed)::boolean, sqlc.arg(personal_memo)::text
) AS result(version, updated_at);

-- name: GetEventClauseNoteVersion :one
SELECT version
FROM app.event_clause_notes
WHERE medical_event_id = sqlc.arg(event_id) AND coverage_id = sqlc.arg(coverage_id);

-- name: GetEventClauseNote :one
SELECT id, medical_event_id, coverage_id, reviewed, personal_memo, version, updated_at
FROM app.event_clause_notes
WHERE medical_event_id = sqlc.arg(event_id) AND coverage_id = sqlc.arg(coverage_id);
