-- +goose Up
-- +goose StatementBegin
DO $$
DECLARE
    legacy_count bigint;
BEGIN
    -- Block concurrent writes until all three V2 constraints are installed.
    LOCK TABLE app.clinical_facts IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE app.clause_sections, app.coverages IN SHARE MODE;
    SELECT count(*) INTO legacy_count FROM app.clinical_facts
     WHERE source_type IN ('trusted_ocr', 'redacted_import');
    IF legacy_count > 0 THEN
        RAISE EXCEPTION
            'V1 trusted_ocr/redacted_import rows (%) do not prove zero-image-retention '
            'ephemeral OCR. Archive or purge them before running 0002_v2_schema.',
            legacy_count USING ERRCODE = 'check_violation';
    END IF;

    SELECT count(*) INTO legacy_count FROM app.clause_sections
     WHERE (page_start IS NOT NULL AND page_start < 1)
        OR (page_end IS NOT NULL AND page_end < 1)
        OR (page_start IS NOT NULL AND page_end IS NOT NULL AND page_end < page_start);
    IF legacy_count > 0 THEN
        RAISE EXCEPTION
            'Repair or remove invalid V1 clause_sections page ranges (%) before running '
            '0002_v2_schema. Page numbers must be positive and page_end >= page_start.',
            legacy_count USING ERRCODE = 'check_violation';
    END IF;

    SELECT count(*) INTO legacy_count FROM app.coverages
     WHERE terminated_date IS NOT NULL AND terminated_date < effective_date;
    IF legacy_count > 0 THEN
        RAISE EXCEPTION
            'Correct invalid V1 coverages dates (%) before running 0002_v2_schema. '
            'terminated_date must not precede effective_date.',
            legacy_count USING ERRCODE = 'check_violation';
    END IF;
END;
$$;
-- +goose StatementEnd

ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
    REVOKE SELECT, INSERT ON TABLES FROM api_role, worker_role;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
    REVOKE USAGE, SELECT ON SEQUENCES FROM api_role, worker_role;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
    REVOKE EXECUTE ON FUNCTIONS FROM api_role, worker_role;
-- Schema defaults are additive: remove PostgreSQL's global PUBLIC default too.
ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator_role IN SCHEMA app
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Validate existing rows: neither legacy import source proves ephemeral OCR.
ALTER TABLE app.clinical_facts
    DROP CONSTRAINT clinical_facts_source_type_check,
    ADD CONSTRAINT ck_clinical_facts_source_type CHECK (
        source_type IN ('manual', 'ephemeral_ocr', 'synthetic_demo')
    );

ALTER TABLE app.clause_versions
    ADD COLUMN readiness_status text NOT NULL DEFAULT 'draft_pending_check'
        CHECK (readiness_status IN (
            'ready', 'draft_pending_check', 'missing', 'failed', 'quota_deferred'
        )),
    ADD COLUMN source_type text NOT NULL DEFAULT 'uploaded_pdf'
        CHECK (source_type IN ('uploaded_pdf', 'official_url', 'agent_matched')),
    ADD COLUMN source_url text,
    ADD COLUMN source_url_is_official boolean NOT NULL DEFAULT false,
    ADD COLUMN parse_warnings_json jsonb NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(parse_warnings_json) = 'array'),
    ADD CONSTRAINT ck_clause_versions_official_url CHECK (
        NOT source_url_is_official OR NULLIF(btrim(source_url), '') IS NOT NULL
    ),
    ADD CONSTRAINT ck_clause_versions_ready_source CHECK (
        readiness_status <> 'ready' OR file_sha256 IS NOT NULL
        OR NULLIF(btrim(source_url), '') IS NOT NULL
    );
UPDATE app.clause_versions
   SET readiness_status = CASE WHEN parse_status = 'confirmed' THEN 'ready'
                               ELSE parse_status END
 WHERE parse_status IN ('failed', 'quota_deferred')
    OR (parse_status = 'confirmed' AND file_sha256 IS NOT NULL);
-- Keep current missing/unreadable page details, not superseded audit history.
UPDATE app.clause_versions AS v SET parse_warnings_json = a.warnings
  FROM (
    SELECT clause_version_id, revision, jsonb_agg(jsonb_build_object(
        'page_no', page_no, 'parse_completeness', parse_completeness,
        'affected_section_types', affected_section_types, 'warning_note', warning_note
    ) ORDER BY page_no) AS warnings
      FROM app.clause_page_audits
     WHERE parse_completeness <> 'complete' OR warning_note IS NOT NULL
     GROUP BY clause_version_id, revision
  ) AS a
 WHERE v.id = a.clause_version_id AND v.current_revision = a.revision;

DROP TABLE app.evidence_link_facts;
DROP TABLE app.evidence_links;
DROP TABLE app.procedure_mappings;
DROP TABLE app.clinical_fact_revisions;
DROP TABLE app.coverage_revisions;
DROP TABLE app.user_clause_confirmations;
DROP TABLE app.clause_rules;
DROP TABLE app.clause_page_audits;
DROP FUNCTION app.fn_evidence_links_guard();
DROP FUNCTION app.fn_procedure_mappings_guard();
DROP FUNCTION app.fn_user_clause_confirmations_guard();

ALTER TABLE app.clause_versions DROP COLUMN parse_status;
ALTER TABLE app.clause_sections
    ADD COLUMN body_system_tags text[] NOT NULL DEFAULT '{}'::text[],
    DROP CONSTRAINT clause_sections_section_type_check,
    ADD CONSTRAINT ck_clause_sections_type CHECK (section_type IN (
        'benefit', 'definition', 'exclusion', 'waiting_period', 'surgery_table',
        'outpatient_procedure', 'footnote', 'other'
    )),
    ADD CONSTRAINT ck_clause_sections_pages CHECK (
        page_start > 0 AND page_end > 0 AND page_start <= page_end
    );
ALTER TABLE app.coverages
    DROP COLUMN endorsement_resolved,
    ADD CONSTRAINT ck_coverages_dates CHECK (
        terminated_date IS NULL OR terminated_date >= effective_date
    );
ALTER TABLE app.medical_events
    ADD COLUMN keyword_query text,
    ADD COLUMN followup_date date,
    DROP CONSTRAINT medical_events_stage_check;
UPDATE app.medical_events SET stage = 'archived' WHERE stage = 'closed';
ALTER TABLE app.medical_events ADD CONSTRAINT ck_medical_events_stage CHECK (
    stage IN ('pre_treatment', 'post_treatment', 'archived')
);
ALTER TABLE app.clinical_facts
    DROP COLUMN clause_date_role,
    DROP COLUMN confirmed_by_user,
    DROP COLUMN confirmed_at,
    DROP COLUMN locator_type,
    DROP COLUMN source_ref;

CREATE TABLE app.event_guided_contexts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    medical_event_id uuid NOT NULL UNIQUE,
    cause_type text NOT NULL DEFAULT 'unknown'
        CHECK (cause_type IN ('accident', 'illness', 'unknown')),
    body_systems text[] NOT NULL DEFAULT '{}'::text[],
    care_setting text NOT NULL DEFAULT 'unknown' CHECK (care_setting IN (
        'outpatient_visit', 'outpatient_surgery_or_procedure', 'emergency',
        'inpatient', 'inpatient_surgery', 'unknown'
    )),
    location_type text NOT NULL DEFAULT 'unknown'
        CHECK (location_type IN ('domestic', 'overseas', 'unknown')),
    nhi_status text NOT NULL DEFAULT 'unknown'
        CHECK (nhi_status IN ('nhi', 'self_pay', 'unknown')),
    domain_requirements_json jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(domain_requirements_json) = 'object'),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT fk_contexts_event_owner FOREIGN KEY (medical_event_id, owner_id)
        REFERENCES app.medical_events(id, owner_id) ON DELETE CASCADE
);
CREATE TABLE app.event_clause_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    medical_event_id uuid NOT NULL,
    coverage_id uuid NOT NULL,
    reviewed boolean NOT NULL DEFAULT false,
    personal_memo text NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (medical_event_id, coverage_id),
    CONSTRAINT fk_notes_event_owner FOREIGN KEY (medical_event_id, owner_id)
        REFERENCES app.medical_events(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT fk_notes_coverage_owner FOREIGN KEY (coverage_id, owner_id)
        REFERENCES app.coverages(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX ix_event_clause_notes_coverage_owner
    ON app.event_clause_notes (coverage_id, owner_id);

-- +goose StatementBegin
CREATE FUNCTION app.fn_reject_deleted_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Cannot update a deleted row' USING ERRCODE = 'check_violation';
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER trg_block_deleted BEFORE UPDATE ON app.policies
    FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL)
    EXECUTE FUNCTION app.fn_reject_deleted_update();
CREATE TRIGGER trg_block_deleted BEFORE UPDATE ON app.coverages
    FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL)
    EXECUTE FUNCTION app.fn_reject_deleted_update();
CREATE TRIGGER trg_block_deleted BEFORE UPDATE ON app.medical_events
    FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL)
    EXECUTE FUNCTION app.fn_reject_deleted_update();
CREATE TRIGGER trg_block_deleted BEFORE UPDATE ON app.clinical_facts
    FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL)
    EXECUTE FUNCTION app.fn_reject_deleted_update();
CREATE TRIGGER trg_block_deleted BEFORE UPDATE ON app.clause_versions
    FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL)
    EXECUTE FUNCTION app.fn_reject_deleted_update();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_clause_versions_identity_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.current_revision < OLD.current_revision THEN
        RAISE EXCEPTION 'clause_versions.current_revision cannot decrease'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.visibility IS DISTINCT FROM OLD.visibility
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
        RAISE EXCEPTION 'Clause visibility and owner are immutable'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.deleted_at IS NOT NULL AND
       (NEW.readiness_status, NEW.parse_warnings_json, NEW.total_pages,
        NEW.current_revision) IS DISTINCT FROM
       (OLD.readiness_status, OLD.parse_warnings_json, OLD.total_pages,
        OLD.current_revision) THEN
        RAISE EXCEPTION 'Cannot parse a deleted clause version'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

-- Workers cannot UPDATE the parent, even for a row lock.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_clause_child_visibility_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
    parent record;
BEGIN
    SELECT visibility, owner_id, current_revision, deleted_at INTO parent
      FROM app.clause_versions WHERE id = NEW.clause_version_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Missing clause version' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF parent.deleted_at IS NOT NULL OR NEW.revision <> parent.current_revision
       OR NEW.visibility IS DISTINCT FROM parent.visibility
       OR NEW.owner_id IS DISTINCT FROM parent.owner_id THEN
        RAISE EXCEPTION 'Section must match the live clause version and revision'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

-- FOR SHARE also applies UPDATE policies. Lock read-only catalog clauses
-- as the owner and enforce the binding rules below, independent of RLS.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_coverages_clause_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
    clause record;
    policy_deleted_at timestamptz;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.clause_version_id IS DISTINCT FROM OLD.clause_version_id THEN
            NEW.clause_version_verified := false;
            NEW.clause_version_verified_at := NULL;
        ELSIF NEW.deleted_at IS NOT NULL AND NEW.policy_id = OLD.policy_id
              AND NEW.owner_id = OLD.owner_id THEN
            -- Propagate deletion even after the original parents were deleted.
            RETURN NEW;
        END IF;
    END IF;
    SELECT deleted_at INTO policy_deleted_at FROM app.policies
     WHERE id = NEW.policy_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Missing policy' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF policy_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Deleted policy' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.clause_version_id IS NOT NULL THEN
        SELECT visibility, owner_id, deleted_at INTO clause
          FROM app.clause_versions WHERE id = NEW.clause_version_id FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Missing clause version'
                USING ERRCODE = 'foreign_key_violation';
        END IF;
        IF clause.deleted_at IS NOT NULL OR clause.visibility = 'synthetic_demo'
           OR (clause.visibility = 'private_upload'
               AND clause.owner_id IS DISTINCT FROM NEW.owner_id) THEN
            RAISE EXCEPTION 'Invalid clause binding' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

-- Trigger names order locks: event, then coverage, then its policy. The
-- composite FKs enforce owner equality; a deleted matching row is not live.
-- +goose StatementBegin
CREATE FUNCTION app.fn_event_parent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    parent_deleted_at timestamptz;
BEGIN
    SELECT deleted_at INTO parent_deleted_at FROM app.medical_events
     WHERE id = NEW.medical_event_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Missing medical event' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF parent_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Deleted medical event' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER trg_event_parent BEFORE INSERT OR UPDATE ON app.event_guided_contexts
    FOR EACH ROW EXECUTE FUNCTION app.fn_event_parent_guard();
CREATE TRIGGER trg_event_parent BEFORE INSERT OR UPDATE ON app.event_clause_notes
    FOR EACH ROW EXECUTE FUNCTION app.fn_event_parent_guard();
CREATE TRIGGER trg_event_parent BEFORE INSERT OR UPDATE ON app.clinical_facts
    FOR EACH ROW WHEN (NEW.deleted_at IS NULL)
    EXECUTE FUNCTION app.fn_event_parent_guard();

-- +goose StatementBegin
CREATE FUNCTION app.fn_coverage_parent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    parent record;
    policy_deleted_at timestamptz;
BEGIN
    SELECT policy_id, deleted_at INTO parent FROM app.coverages
     WHERE id = NEW.coverage_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Missing coverage' USING ERRCODE = 'foreign_key_violation';
    END IF;
    SELECT deleted_at INTO policy_deleted_at FROM app.policies
     WHERE id = parent.policy_id FOR SHARE;
    IF parent.deleted_at IS NOT NULL OR policy_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Deleted coverage or policy' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER trg_parent_coverage
    BEFORE INSERT OR UPDATE ON app.coverage_effective_periods
    FOR EACH ROW EXECUTE FUNCTION app.fn_coverage_parent_guard();
CREATE TRIGGER trg_parent_coverage BEFORE INSERT OR UPDATE ON app.event_clause_notes
    FOR EACH ROW EXECUTE FUNCTION app.fn_coverage_parent_guard();

-- +goose StatementBegin
CREATE FUNCTION app.fn_event_edit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.id, NEW.owner_id, NEW.medical_event_id) IS DISTINCT FROM
       (OLD.id, OLD.owner_id, OLD.medical_event_id) THEN
        RAISE EXCEPTION 'Event row identity is immutable'
            USING ERRCODE = 'check_violation';
    END IF;
    IF TG_TABLE_NAME = 'event_clause_notes' THEN
        IF NEW.coverage_id IS DISTINCT FROM OLD.coverage_id THEN
            RAISE EXCEPTION 'Note coverage is immutable' USING ERRCODE = 'check_violation';
        END IF;
        -- Only the compare-and-swap function may update notes at runtime.
        IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
            RAISE EXCEPTION 'Expected the next note version'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER trg_edit_guard BEFORE UPDATE ON app.event_guided_contexts
    FOR EACH ROW EXECUTE FUNCTION app.fn_event_edit_guard();
CREATE TRIGGER trg_edit_guard BEFORE UPDATE ON app.event_clause_notes
    FOR EACH ROW EXECUTE FUNCTION app.fn_event_edit_guard();

-- +goose StatementBegin
CREATE FUNCTION app.worker_complete_clause_parse(
    p_clause_version_id uuid, p_expected_revision integer, p_readiness_status text,
    p_parse_warnings_json jsonb, p_total_pages integer
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
    PERFORM 1 FROM app.clause_versions
     WHERE id = p_clause_version_id AND deleted_at IS NULL
       AND current_revision = p_expected_revision FOR UPDATE;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    UPDATE app.clause_versions
       SET readiness_status = p_readiness_status,
           parse_warnings_json = p_parse_warnings_json,
           total_pages = p_total_pages
     WHERE id = p_clause_version_id;
    RETURN true;
END;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.update_event_clause_note(
    p_owner_id uuid, p_medical_event_id uuid, p_coverage_id uuid,
    p_expected_version integer, p_reviewed boolean, p_personal_memo text
) RETURNS TABLE(version integer, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
    IF p_owner_id IS NULL OR p_owner_id IS DISTINCT FROM
       NULLIF(current_setting('app.current_owner_id', true), '')::uuid THEN
        RAISE EXCEPTION 'Owner context required' USING ERRCODE = 'insufficient_privilege';
    END IF;
    -- BEFORE UPDATE locks and validates event -> coverage -> policy FOR SHARE
    -- and stamps updated_at once. A stale or missing note fires no triggers.
    RETURN QUERY
    UPDATE app.event_clause_notes AS n
       SET reviewed = p_reviewed, personal_memo = p_personal_memo,
           version = n.version + 1
     WHERE n.owner_id = p_owner_id AND n.medical_event_id = p_medical_event_id
       AND n.coverage_id = p_coverage_id AND n.version = p_expected_version
    RETURNING n.version, n.updated_at;
END;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.purge_owner_data(p_owner_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = app, pg_temp AS $$
BEGIN
    IF current_user <> 'migrator_role' THEN
        RAISE EXCEPTION 'Only migrator_role may invoke app.purge_owner_data'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF p_owner_id IS NULL THEN
        RAISE EXCEPTION 'p_owner_id is required' USING ERRCODE = 'null_value_not_allowed';
    END IF;
    PERFORM set_config('app.allow_purge_delete', 'on', true);
    BEGIN
        DELETE FROM app.event_clause_notes WHERE owner_id = p_owner_id;
        DELETE FROM app.event_guided_contexts WHERE owner_id = p_owner_id;
        DELETE FROM app.clinical_facts WHERE owner_id = p_owner_id;
        DELETE FROM app.medical_events WHERE owner_id = p_owner_id;
        DELETE FROM app.coverage_effective_periods WHERE owner_id = p_owner_id;
        DELETE FROM app.coverages WHERE owner_id = p_owner_id;
        DELETE FROM app.policies WHERE owner_id = p_owner_id;
        DELETE FROM app.clause_versions
         WHERE visibility = 'private_upload' AND owner_id = p_owner_id;
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('app.allow_purge_delete', 'off', true);
        RAISE;
    END;
    PERFORM set_config('app.allow_purge_delete', 'off', true);
END;
$$;
-- +goose StatementEnd

REVOKE ALL ON TABLE app.clause_versions, app.clause_sections, app.policies,
    app.coverages, app.coverage_effective_periods, app.medical_events,
    app.event_guided_contexts, app.clinical_facts, app.event_clause_notes
    FROM PUBLIC, gotrue_role, api_role, worker_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC, gotrue_role, api_role, worker_role;
GRANT EXECUTE ON FUNCTION app.purge_owner_data(uuid) TO migrator_role;

GRANT EXECUTE ON FUNCTION app.worker_complete_clause_parse(uuid, integer, text, jsonb,
    integer) TO worker_role;
GRANT EXECUTE ON FUNCTION app.update_event_clause_note(uuid, uuid, uuid, integer,
    boolean, text) TO api_role;

GRANT SELECT, INSERT, UPDATE ON TABLE app.policies, app.coverages,
    app.coverage_effective_periods, app.medical_events, app.event_guided_contexts,
    app.clinical_facts, app.clause_versions TO api_role;
GRANT SELECT, INSERT ON app.event_clause_notes TO api_role;
GRANT SELECT ON app.clause_sections TO api_role;
GRANT DELETE ON app.coverage_effective_periods TO api_role;

GRANT SELECT ON app.clause_versions TO worker_role;
GRANT SELECT, INSERT ON app.clause_sections TO worker_role;

ALTER TABLE app.policies ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.policies FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.coverages ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.coverages FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.coverage_effective_periods ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.coverage_effective_periods FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.medical_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.medical_events FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.event_guided_contexts ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.event_guided_contexts FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.clinical_facts ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.clinical_facts FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.event_clause_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_owner ON app.event_clause_notes FOR ALL TO api_role
    USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);

ALTER TABLE app.clause_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_visible ON app.clause_versions FOR SELECT TO api_role USING (
    visibility = 'public_catalog' OR (visibility = 'private_upload' AND owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid)
    OR (visibility = 'synthetic_demo'
        AND current_setting('app.allow_synthetic_demo', true) = 'on')
);
CREATE POLICY worker_read ON app.clause_versions FOR SELECT TO worker_role USING (true);

ALTER TABLE app.clause_sections ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_visible ON app.clause_sections FOR SELECT TO api_role USING (
    visibility = 'public_catalog' OR (visibility = 'private_upload' AND owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid)
    OR (visibility = 'synthetic_demo'
        AND current_setting('app.allow_synthetic_demo', true) = 'on')
);
CREATE POLICY worker_read ON app.clause_sections FOR SELECT TO worker_role USING (true);

CREATE POLICY api_create ON app.clause_versions FOR INSERT TO api_role
    WITH CHECK (visibility = 'private_upload' AND owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);
CREATE POLICY api_edit ON app.clause_versions FOR UPDATE TO api_role
    USING (visibility = 'private_upload' AND owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid) WITH CHECK (visibility = 'private_upload' AND owner_id = NULLIF(current_setting('app.current_owner_id', true), '')::uuid);
CREATE POLICY worker_index ON app.clause_sections FOR INSERT TO worker_role
    WITH CHECK (true);

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
    RAISE EXCEPTION '0002_v2_schema is an irreversible destructive migration; restore from backup instead.';
END;
$$;
-- +goose StatementEnd
