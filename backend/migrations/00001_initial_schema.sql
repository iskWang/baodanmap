-- +goose Up
CREATE TABLE app.clause_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    visibility text NOT NULL
        CHECK (visibility IN ('private_upload', 'public_catalog', 'synthetic_demo')),
    owner_id uuid,
    insurer_name text NOT NULL,
    product_name text NOT NULL,
    product_code text,
    approval_doc_no text,
    catalog_metadata_verified boolean NOT NULL DEFAULT false,
    file_sha256 text,
    locator_type text NOT NULL DEFAULT 'page'
        CHECK (locator_type IN ('page', 'paragraph_line')),
    total_pages integer CHECK (total_pages IS NULL OR total_pages > 0),
    current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
    parse_status text NOT NULL DEFAULT 'queued'
        CHECK (parse_status IN (
            'queued', 'processing', 'pending_review',
            'confirmed', 'failed', 'quota_deferred'
        )),
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_clause_versions_visibility_owner CHECK (
        (visibility = 'private_upload' AND owner_id IS NOT NULL)
        OR (visibility IN ('public_catalog', 'synthetic_demo') AND owner_id IS NULL)
    )
);
CREATE INDEX ix_clause_versions_visibility_owner
    ON app.clause_versions (visibility, owner_id);

CREATE TABLE app.clause_page_audits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    clause_version_id uuid NOT NULL
        REFERENCES app.clause_versions(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision >= 1),
    page_no integer NOT NULL CHECK (page_no >= 1),
    parse_completeness text NOT NULL
        CHECK (parse_completeness IN ('complete', 'partial', 'unreadable', 'missing')),
    extractor_used text NOT NULL
        CHECK (extractor_used IN ('pymupdf', 'local_vlm', 'public_vlm', 'manual')),
    affected_section_types text[] NOT NULL DEFAULT '{}'::text[],
    warning_note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_clause_page_audits_version_rev_page
        UNIQUE (clause_version_id, revision, page_no)
);

CREATE TABLE app.clause_sections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    clause_version_id uuid NOT NULL
        REFERENCES app.clause_versions(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision >= 1),
    visibility text NOT NULL
        CHECK (visibility IN ('private_upload', 'public_catalog', 'synthetic_demo')),
    owner_id uuid,
    section_no text,
    section_type text NOT NULL
        CHECK (section_type IN (
            'benefit', 'definition', 'exclusion', 'waiting_period',
            'surgery_table', 'footnote', 'other'
        )),
    page_start integer,
    page_end integer,
    line_start integer,
    line_end integer,
    verbatim_text text NOT NULL,
    embedding vector(768),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_clause_sections_id_ver_rev
        UNIQUE (id, clause_version_id, revision),
    CONSTRAINT ck_clause_sections_visibility_owner CHECK (
        (visibility = 'private_upload' AND owner_id IS NOT NULL)
        OR (visibility IN ('public_catalog', 'synthetic_demo') AND owner_id IS NULL)
    )
);
CREATE INDEX ix_clause_sections_version_rev
    ON app.clause_sections (clause_version_id, revision);

CREATE TABLE app.clause_rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    clause_version_id uuid NOT NULL
        REFERENCES app.clause_versions(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision >= 1),
    section_id uuid,
    visibility text NOT NULL
        CHECK (visibility IN ('private_upload', 'public_catalog', 'synthetic_demo')),
    owner_id uuid,
    rule_type text NOT NULL
        CHECK (rule_type IN (
            'waiting_period', 'hospitalization_required', 'outpatient_surgery',
            'surgery_table_requirement', 'surgery_table_item', 'exclusion',
            'subjective_condition', 'other'
        )),
    rule_spec_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    verbatim_quote text NOT NULL,
    locator_type text NOT NULL
        CHECK (locator_type IN ('page', 'paragraph_line')),
    page_no integer,
    line_start integer,
    line_end integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_clause_rules_identity
        UNIQUE (id, clause_version_id, revision, rule_type),
    CONSTRAINT fk_clause_rules_section_same_rev
        FOREIGN KEY (section_id, clause_version_id, revision)
        REFERENCES app.clause_sections(id, clause_version_id, revision),
    CONSTRAINT ck_clause_rules_visibility_owner CHECK (
        (visibility = 'private_upload' AND owner_id IS NOT NULL)
        OR (visibility IN ('public_catalog', 'synthetic_demo') AND owner_id IS NULL)
    )
);
CREATE INDEX ix_clause_rules_version_rev
    ON app.clause_rules (clause_version_id, revision);

CREATE TABLE app.user_clause_confirmations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    clause_version_id uuid NOT NULL
        REFERENCES app.clause_versions(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision >= 1),
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'superseded')),
    reviewed_exclusions boolean NOT NULL DEFAULT false,
    acknowledged_missing_pages boolean NOT NULL DEFAULT false,
    confirmed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_user_clause_confirmations_lookup
    ON app.user_clause_confirmations (owner_id, clause_version_id, revision, status);

CREATE TABLE app.policies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    insurer_name text NOT NULL,
    policy_number_masked text,
    effective_date date NOT NULL,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'lapsed', 'terminated')),
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_policies_id_owner UNIQUE (id, owner_id)
);
CREATE INDEX ix_policies_owner ON app.policies (owner_id);

CREATE TABLE app.coverages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    clause_version_id uuid REFERENCES app.clause_versions(id),
    clause_version_verified boolean NOT NULL DEFAULT false,
    clause_version_verified_at timestamptz,
    coverage_role text NOT NULL CHECK (coverage_role IN ('main', 'rider')),
    territory_categories text[] NOT NULL,
    display_name text NOT NULL,
    effective_date date NOT NULL,
    terminated_date date,
    sum_insured_note text,
    endorsement_note text,
    endorsement_resolved boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'lapsed', 'terminated')),
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_coverages_id_owner UNIQUE (id, owner_id),
    CONSTRAINT fk_coverages_policy_owner
        FOREIGN KEY (policy_id, owner_id)
        REFERENCES app.policies(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT ck_coverages_territory_categories CHECK (
        cardinality(territory_categories) >= 1
        AND territory_categories <@ ARRAY[
            'hospitalization', 'surgery', 'actual_expense', 'cancer',
            'critical_illness', 'accident', 'life', 'other'
        ]::text[]
    )
);
CREATE INDEX ix_coverages_owner ON app.coverages (owner_id);
CREATE INDEX ix_coverages_policy ON app.coverages (policy_id);

CREATE TABLE app.coverage_revisions (
    coverage_id uuid NOT NULL,
    version integer NOT NULL CHECK (version >= 1),
    owner_id uuid NOT NULL,
    snapshot_json jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (coverage_id, version),
    CONSTRAINT uq_coverage_revisions_id_ver_owner
        UNIQUE (coverage_id, version, owner_id),
    CONSTRAINT fk_coverage_revisions_coverage_owner
        FOREIGN KEY (coverage_id, owner_id)
        REFERENCES app.coverages(id, owner_id) ON DELETE CASCADE
);

CREATE TABLE app.coverage_effective_periods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    coverage_id uuid NOT NULL,
    period_start date NOT NULL,
    period_end date,
    period_type text NOT NULL
        CHECK (period_type IN ('effective', 'suspended', 'reinstated')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_coverage_periods_coverage_owner
        FOREIGN KEY (coverage_id, owner_id)
        REFERENCES app.coverages(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT ck_coverage_periods_dates
        CHECK (period_end IS NULL OR period_end >= period_start)
);
CREATE INDEX ix_coverage_effective_periods_coverage
    ON app.coverage_effective_periods (coverage_id, period_start);

CREATE TABLE app.medical_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    title text NOT NULL,
    event_date_start date,
    event_date_end date,
    stage text NOT NULL DEFAULT 'post_treatment'
        CHECK (stage IN ('pre_treatment', 'post_treatment', 'closed')),
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_medical_events_id_owner UNIQUE (id, owner_id),
    CONSTRAINT ck_medical_events_dates CHECK (
        event_date_end IS NULL
        OR event_date_start IS NULL
        OR event_date_end >= event_date_start
    )
);
CREATE INDEX ix_medical_events_owner ON app.medical_events (owner_id);

CREATE TABLE app.clinical_facts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    medical_event_id uuid NOT NULL,
    fact_stage text NOT NULL CHECK (fact_stage IN ('planned', 'documented')),
    fact_type text NOT NULL
        CHECK (fact_type IN (
            'diagnosis', 'procedure', 'hospitalization',
            'outpatient_visit', 'receipt_item'
        )),
    care_setting text NOT NULL DEFAULT 'unknown'
        CHECK (care_setting IN ('inpatient', 'outpatient', 'emergency', 'unknown')),
    event_start_date date,
    event_end_date date,
    clause_date_role text
        CHECK (clause_date_role IS NULL OR clause_date_role IN (
            'accident', 'onset', 'diagnosis', 'procedure',
            'admission', 'discharge', 'visit'
        )),
    raw_date_text text,
    date_ambiguous boolean NOT NULL DEFAULT false,
    description text NOT NULL,
    standard_code_optional text,
    source_type text NOT NULL
        CHECK (source_type IN (
            'manual', 'redacted_import', 'trusted_ocr', 'synthetic_demo'
        )),
    locator_type text
        CHECK (locator_type IS NULL OR locator_type IN ('page', 'paragraph_line')),
    source_ref text,
    version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
    confirmed_by_user boolean NOT NULL DEFAULT false,
    confirmed_at timestamptz,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_clinical_facts_id_owner UNIQUE (id, owner_id),
    CONSTRAINT uq_clinical_facts_id_owner_event UNIQUE (id, owner_id, medical_event_id),
    CONSTRAINT fk_clinical_facts_event_owner
        FOREIGN KEY (medical_event_id, owner_id)
        REFERENCES app.medical_events(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT ck_clinical_facts_dates CHECK (
        event_end_date IS NULL
        OR event_start_date IS NULL
        OR event_end_date >= event_start_date
    )
);
CREATE INDEX ix_clinical_facts_event ON app.clinical_facts (owner_id, medical_event_id);

CREATE TABLE app.clinical_fact_revisions (
    clinical_fact_id uuid NOT NULL,
    version integer NOT NULL CHECK (version >= 1),
    owner_id uuid NOT NULL,
    snapshot_json jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (clinical_fact_id, version),
    CONSTRAINT uq_clinical_fact_revisions_id_ver_owner
        UNIQUE (clinical_fact_id, version, owner_id),
    CONSTRAINT fk_clinical_fact_revisions_fact_owner
        FOREIGN KEY (clinical_fact_id, owner_id)
        REFERENCES app.clinical_facts(id, owner_id) ON DELETE CASCADE
);

CREATE TABLE app.procedure_mappings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    medical_event_id uuid NOT NULL,
    clinical_fact_id uuid NOT NULL,
    clinical_fact_version integer NOT NULL CHECK (clinical_fact_version >= 1),
    coverage_id uuid NOT NULL,
    coverage_version integer NOT NULL CHECK (coverage_version >= 1),
    clause_version_id uuid NOT NULL REFERENCES app.clause_versions(id),
    clause_revision integer NOT NULL CHECK (clause_revision >= 1),
    mapped_clause_rule_id uuid REFERENCES app.clause_rules(id),
    mapping_status text NOT NULL
        CHECK (mapping_status IN ('suggested', 'confirmed', 'rejected', 'no_match')),
    suggested_by text NOT NULL
        CHECK (suggested_by IN (
            'local_keyword', 'local_llm', 'trusted_llm', 'user_manual'
        )),
    rationale text,
    version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
    confirmed_at timestamptz,
    superseded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_procedure_mappings_fact
        FOREIGN KEY (clinical_fact_id, owner_id, medical_event_id)
        REFERENCES app.clinical_facts(id, owner_id, medical_event_id) ON DELETE CASCADE,
    CONSTRAINT fk_procedure_mappings_coverage
        FOREIGN KEY (coverage_id, owner_id)
        REFERENCES app.coverages(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT fk_procedure_mappings_fact_rev
        FOREIGN KEY (clinical_fact_id, clinical_fact_version, owner_id)
        REFERENCES app.clinical_fact_revisions(clinical_fact_id, version, owner_id),
    CONSTRAINT fk_procedure_mappings_cov_rev
        FOREIGN KEY (coverage_id, coverage_version, owner_id)
        REFERENCES app.coverage_revisions(coverage_id, version, owner_id),
    CONSTRAINT uq_procedure_mappings_binding
        UNIQUE (
            id,
            owner_id,
            medical_event_id,
            coverage_id,
            coverage_version,
            clause_version_id,
            clause_revision,
            version
        ),
    CONSTRAINT ck_procedure_mappings_confirmed_rule
        CHECK (mapping_status != 'confirmed' OR mapped_clause_rule_id IS NOT NULL)
);
CREATE UNIQUE INDEX uq_procedure_mappings_active_decision
    ON app.procedure_mappings (
        owner_id,
        medical_event_id,
        clinical_fact_id,
        clinical_fact_version,
        coverage_id,
        coverage_version,
        clause_version_id,
        clause_revision
    )
    WHERE superseded_at IS NULL AND mapping_status IN ('confirmed', 'no_match');

CREATE TABLE app.evidence_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL,
    medical_event_id uuid NOT NULL,
    coverage_id uuid NOT NULL,
    coverage_version integer NOT NULL CHECK (coverage_version >= 1),
    clause_version_id uuid NOT NULL REFERENCES app.clause_versions(id),
    clause_revision integer NOT NULL CHECK (clause_revision >= 1),
    clause_rule_id uuid NOT NULL REFERENCES app.clause_rules(id),
    procedure_mapping_id uuid,
    procedure_mapping_version integer,
    status text NOT NULL CHECK (status IN ('supports', 'contradicts', 'insufficient')),
    reason text NOT NULL,
    clause_locator_type text NOT NULL
        CHECK (clause_locator_type IN ('page', 'paragraph_line')),
    clause_page_no integer,
    clause_line_start integer,
    clause_line_end integer,
    clause_verbatim_quote text NOT NULL,
    rule_engine_version text NOT NULL,
    is_superseded boolean NOT NULL DEFAULT false,
    user_acknowledged boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_evidence_links_id_owner_event
        UNIQUE (id, owner_id, medical_event_id),
    CONSTRAINT ck_evidence_links_mapping_pair
        CHECK (
            (procedure_mapping_id IS NULL AND procedure_mapping_version IS NULL)
            OR (procedure_mapping_id IS NOT NULL AND procedure_mapping_version IS NOT NULL)
        ),
    CONSTRAINT fk_evidence_links_event_owner
        FOREIGN KEY (medical_event_id, owner_id)
        REFERENCES app.medical_events(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT fk_evidence_links_coverage_owner
        FOREIGN KEY (coverage_id, owner_id)
        REFERENCES app.coverages(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT fk_evidence_links_cov_rev
        FOREIGN KEY (coverage_id, coverage_version, owner_id)
        REFERENCES app.coverage_revisions(coverage_id, version, owner_id),
    CONSTRAINT fk_evidence_links_procedure_mapping
        FOREIGN KEY (
            procedure_mapping_id,
            owner_id,
            medical_event_id,
            coverage_id,
            coverage_version,
            clause_version_id,
            clause_revision,
            procedure_mapping_version
        )
        REFERENCES app.procedure_mappings(
            id,
            owner_id,
            medical_event_id,
            coverage_id,
            coverage_version,
            clause_version_id,
            clause_revision,
            version
        )
);
CREATE INDEX ix_evidence_links_event_coverage
    ON app.evidence_links (owner_id, medical_event_id, coverage_id, is_superseded);

CREATE TABLE app.evidence_link_facts (
    evidence_link_id uuid NOT NULL,
    clinical_fact_id uuid NOT NULL,
    clinical_fact_version integer NOT NULL CHECK (clinical_fact_version >= 1),
    owner_id uuid NOT NULL,
    medical_event_id uuid NOT NULL,
    PRIMARY KEY (evidence_link_id, clinical_fact_id),
    CONSTRAINT fk_evidence_link_facts_link
        FOREIGN KEY (evidence_link_id, owner_id, medical_event_id)
        REFERENCES app.evidence_links(id, owner_id, medical_event_id) ON DELETE CASCADE,
    CONSTRAINT fk_evidence_link_facts_fact
        FOREIGN KEY (clinical_fact_id, owner_id, medical_event_id)
        REFERENCES app.clinical_facts(id, owner_id, medical_event_id) ON DELETE CASCADE,
    CONSTRAINT fk_evidence_link_facts_fact_rev
        FOREIGN KEY (clinical_fact_id, clinical_fact_version, owner_id)
        REFERENCES app.clinical_fact_revisions(clinical_fact_id, version, owner_id)
);

-- Runtime roles (api_role, worker_role) use soft-delete (deleted_at) on business
-- entities and NEVER receive DELETE on tables with immutable/historical children
-- or on immutable tables themselves. Hard purge is restricted to migrator_role.
GRANT UPDATE, DELETE ON TABLE
    app.clause_page_audits,
    app.user_clause_confirmations,
    app.coverage_effective_periods
TO api_role, worker_role;

GRANT UPDATE ON TABLE
    app.clause_versions,
    app.policies,
    app.coverages,
    app.medical_events,
    app.clinical_facts,
    app.procedure_mappings,
    app.evidence_links
TO api_role, worker_role;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_forbid_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    -- Controlled hard-purge is permitted ONLY for migrator_role inside
    -- app.purge_owner_data() (which resets the flag before returning).
    IF TG_OP = 'DELETE'
       AND current_user = 'migrator_role'
       AND current_setting('app.allow_purge_delete', true) = 'on'
    THEN
        RETURN OLD;
    END IF;

    RAISE EXCEPTION 'Table %.% is immutable; % is forbidden',
        TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'check_violation';
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_clause_sections_immutable
    BEFORE UPDATE OR DELETE ON app.clause_sections
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

CREATE TRIGGER trg_clause_rules_immutable
    BEFORE UPDATE OR DELETE ON app.clause_rules
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

CREATE TRIGGER trg_coverage_revisions_immutable
    BEFORE UPDATE OR DELETE ON app.coverage_revisions
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

CREATE TRIGGER trg_clinical_fact_revisions_immutable
    BEFORE UPDATE OR DELETE ON app.clinical_fact_revisions
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

CREATE TRIGGER trg_procedure_mappings_no_delete
    BEFORE DELETE ON app.procedure_mappings
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

CREATE TRIGGER trg_evidence_links_no_delete
    BEFORE DELETE ON app.evidence_links
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

CREATE TRIGGER trg_evidence_link_facts_immutable
    BEFORE UPDATE OR DELETE ON app.evidence_link_facts
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_forbid_immutable_mutation();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.purge_owner_data(p_owner_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = app, pg_temp
AS $$
BEGIN
    IF current_user <> 'migrator_role' THEN
        RAISE EXCEPTION 'Only migrator_role may invoke app.purge_owner_data'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_owner_id IS NULL THEN
        RAISE EXCEPTION 'p_owner_id is required'
            USING ERRCODE = 'null_value_not_allowed';
    END IF;

    PERFORM set_config('app.allow_purge_delete', 'on', true);
    BEGIN
        DELETE FROM app.evidence_link_facts WHERE owner_id = p_owner_id;
        DELETE FROM app.evidence_links WHERE owner_id = p_owner_id;
        DELETE FROM app.procedure_mappings WHERE owner_id = p_owner_id;
        DELETE FROM app.clinical_fact_revisions WHERE owner_id = p_owner_id;
        DELETE FROM app.clinical_facts WHERE owner_id = p_owner_id;
        DELETE FROM app.medical_events WHERE owner_id = p_owner_id;
        DELETE FROM app.coverage_effective_periods WHERE owner_id = p_owner_id;
        DELETE FROM app.coverage_revisions WHERE owner_id = p_owner_id;
        DELETE FROM app.coverages WHERE owner_id = p_owner_id;
        DELETE FROM app.policies WHERE owner_id = p_owner_id;
        DELETE FROM app.user_clause_confirmations WHERE owner_id = p_owner_id;
        DELETE FROM app.clause_versions
         WHERE visibility = 'private_upload' AND owner_id = p_owner_id;
    EXCEPTION
        WHEN OTHERS THEN
            PERFORM set_config('app.allow_purge_delete', 'off', true);
            RAISE;
    END;
    PERFORM set_config('app.allow_purge_delete', 'off', true);
END;
$$;
-- +goose StatementEnd

REVOKE ALL ON FUNCTION app.purge_owner_data(uuid) FROM PUBLIC, api_role, worker_role;
GRANT EXECUTE ON FUNCTION app.purge_owner_data(uuid) TO migrator_role;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_clause_versions_identity_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.visibility IS DISTINCT FROM OLD.visibility
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
    THEN
        RAISE EXCEPTION
            'clause_versions.visibility and owner_id are immutable after creation'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_clause_versions_identity_guard
    BEFORE UPDATE ON app.clause_versions
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_clause_versions_identity_guard();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_clause_child_visibility_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_visibility text;
    v_owner_id uuid;
BEGIN
    SELECT visibility, owner_id
      INTO v_visibility, v_owner_id
      FROM app.clause_versions
     WHERE id = NEW.clause_version_id
       FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Referenced clause_version_id % does not exist',
            NEW.clause_version_id
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF NEW.visibility IS DISTINCT FROM v_visibility
       OR NEW.owner_id IS DISTINCT FROM v_owner_id
    THEN
        RAISE EXCEPTION
            '%.% visibility/owner_id must inherit from parent clause_versions row',
            TG_TABLE_SCHEMA, TG_TABLE_NAME
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_clause_sections_visibility_guard
    BEFORE INSERT ON app.clause_sections
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_clause_child_visibility_guard();

CREATE TRIGGER trg_clause_rules_visibility_guard
    BEFORE INSERT ON app.clause_rules
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_clause_child_visibility_guard();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_user_clause_confirmations_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_visibility text;
    v_owner_id uuid;
    v_deleted_at timestamptz;
BEGIN
    SELECT visibility, owner_id, deleted_at
      INTO v_visibility, v_owner_id, v_deleted_at
      FROM app.clause_versions
     WHERE id = NEW.clause_version_id
       FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Referenced clause_version_id % does not exist',
            NEW.clause_version_id
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_deleted_at IS NOT NULL OR v_visibility = 'synthetic_demo' OR NOT (
        v_visibility = 'public_catalog'
        OR (v_visibility = 'private_upload' AND v_owner_id = NEW.owner_id)
    ) THEN
        RAISE EXCEPTION
            'user_clause_confirmations owner % cannot confirm clause_version_id %',
            NEW.owner_id, NEW.clause_version_id
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_user_clause_confirmations_guard
    BEFORE INSERT OR UPDATE ON app.user_clause_confirmations
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_user_clause_confirmations_guard();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_coverages_clause_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_visibility text;
    v_owner_id uuid;
    v_deleted_at timestamptz;
BEGIN
    IF NEW.clause_version_id IS NOT NULL THEN
        SELECT visibility, owner_id, deleted_at
          INTO v_visibility, v_owner_id, v_deleted_at
          FROM app.clause_versions
         WHERE id = NEW.clause_version_id
           FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Referenced clause_version_id % does not exist',
                NEW.clause_version_id
                USING ERRCODE = 'foreign_key_violation';
        END IF;

        IF v_deleted_at IS NOT NULL THEN
            RAISE EXCEPTION 'Cannot bind deleted clause_version_id % to coverage',
                NEW.clause_version_id
                USING ERRCODE = 'check_violation';
        END IF;

        IF v_visibility = 'synthetic_demo' THEN
            RAISE EXCEPTION
                'Formal coverage cannot bind synthetic_demo clause_version_id %',
                NEW.clause_version_id
                USING ERRCODE = 'check_violation';
        END IF;

        IF NOT (
            v_visibility = 'public_catalog'
            OR (v_visibility = 'private_upload' AND v_owner_id = NEW.owner_id)
        ) THEN
            RAISE EXCEPTION 'Coverage owner % cannot bind clause_version_id %',
                NEW.owner_id, NEW.clause_version_id
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.clause_version_id IS DISTINCT FROM OLD.clause_version_id
    THEN
        NEW.clause_version_verified := false;
        NEW.clause_version_verified_at := NULL;
    END IF;

    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_coverages_clause_guard
    BEFORE INSERT OR UPDATE ON app.coverages
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_coverages_clause_guard();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_procedure_mappings_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_cov_clause_version_id uuid;
    v_visibility text;
    v_owner_id uuid;
    v_deleted_at timestamptz;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
           OR NEW.medical_event_id IS DISTINCT FROM OLD.medical_event_id
           OR NEW.clinical_fact_id IS DISTINCT FROM OLD.clinical_fact_id
           OR NEW.clinical_fact_version IS DISTINCT FROM OLD.clinical_fact_version
           OR NEW.coverage_id IS DISTINCT FROM OLD.coverage_id
           OR NEW.coverage_version IS DISTINCT FROM OLD.coverage_version
           OR NEW.clause_version_id IS DISTINCT FROM OLD.clause_version_id
           OR NEW.clause_revision IS DISTINCT FROM OLD.clause_revision
           OR NEW.mapped_clause_rule_id IS DISTINCT FROM OLD.mapped_clause_rule_id
           OR NEW.mapping_status IS DISTINCT FROM OLD.mapping_status
           OR NEW.suggested_by IS DISTINCT FROM OLD.suggested_by
           OR NEW.rationale IS DISTINCT FROM OLD.rationale
           OR NEW.version IS DISTINCT FROM OLD.version
           OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
        THEN
            RAISE EXCEPTION
                'procedure_mappings rows are immutable except for write-once superseded_at'
                USING ERRCODE = 'check_violation';
        END IF;

        IF OLD.superseded_at IS NOT NULL THEN
            RAISE EXCEPTION
                'procedure_mappings.superseded_at is write-once and cannot be altered'
                USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.superseded_at IS NULL THEN
            RAISE EXCEPTION
                'procedure_mappings UPDATE must set superseded_at to a non-NULL timestamp'
                USING ERRCODE = 'check_violation';
        END IF;

        RETURN NEW;
    END IF;

    -- TG_OP = 'INSERT'
    SELECT clause_version_id
      INTO v_cov_clause_version_id
      FROM app.coverages
     WHERE id = NEW.coverage_id AND owner_id = NEW.owner_id
       FOR SHARE;

    IF NOT FOUND
       OR v_cov_clause_version_id IS NULL
       OR v_cov_clause_version_id IS DISTINCT FROM NEW.clause_version_id
    THEN
        RAISE EXCEPTION
            'procedure_mappings.clause_version_id must match coverage clause_version_id'
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT visibility, owner_id, deleted_at
      INTO v_visibility, v_owner_id, v_deleted_at
      FROM app.clause_versions
     WHERE id = NEW.clause_version_id
       FOR SHARE;

    IF NOT FOUND OR v_deleted_at IS NOT NULL OR v_visibility = 'synthetic_demo' OR NOT (
        v_visibility = 'public_catalog'
        OR (v_visibility = 'private_upload' AND v_owner_id = NEW.owner_id)
    ) THEN
        RAISE EXCEPTION
            'procedure_mappings references an unauthorized or invalid clause_version_id %',
            NEW.clause_version_id
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.mapped_clause_rule_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
              FROM app.clause_rules
             WHERE id = NEW.mapped_clause_rule_id
               AND clause_version_id = NEW.clause_version_id
               AND revision = NEW.clause_revision
               AND rule_type = 'surgery_table_item'
        ) THEN
            RAISE EXCEPTION
                'mapped_clause_rule_id must reference a surgery_table_item in matching '
                'clause_version_id and clause_revision'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_procedure_mappings_guard
    BEFORE INSERT OR UPDATE ON app.procedure_mappings
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_procedure_mappings_guard();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.fn_evidence_links_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_cov_clause_version_id uuid;
    v_visibility text;
    v_owner_id uuid;
    v_deleted_at timestamptz;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
           OR NEW.medical_event_id IS DISTINCT FROM OLD.medical_event_id
           OR NEW.coverage_id IS DISTINCT FROM OLD.coverage_id
           OR NEW.coverage_version IS DISTINCT FROM OLD.coverage_version
           OR NEW.clause_version_id IS DISTINCT FROM OLD.clause_version_id
           OR NEW.clause_revision IS DISTINCT FROM OLD.clause_revision
           OR NEW.clause_rule_id IS DISTINCT FROM OLD.clause_rule_id
           OR NEW.procedure_mapping_id IS DISTINCT FROM OLD.procedure_mapping_id
           OR NEW.procedure_mapping_version IS DISTINCT FROM OLD.procedure_mapping_version
           OR NEW.status IS DISTINCT FROM OLD.status
           OR NEW.reason IS DISTINCT FROM OLD.reason
           OR NEW.clause_locator_type IS DISTINCT FROM OLD.clause_locator_type
           OR NEW.clause_page_no IS DISTINCT FROM OLD.clause_page_no
           OR NEW.clause_line_start IS DISTINCT FROM OLD.clause_line_start
           OR NEW.clause_line_end IS DISTINCT FROM OLD.clause_line_end
           OR NEW.clause_verbatim_quote IS DISTINCT FROM OLD.clause_verbatim_quote
           OR NEW.rule_engine_version IS DISTINCT FROM OLD.rule_engine_version
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
        THEN
            RAISE EXCEPTION
                'evidence_links rows are immutable except is_superseded and '
                'user_acknowledged'
                USING ERRCODE = 'check_violation';
        END IF;
        IF OLD.is_superseded = true AND NEW.is_superseded = false THEN
            RAISE EXCEPTION
                'evidence_links.is_superseded is write-once and cannot be reverted to false'
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    -- TG_OP = 'INSERT'
    SELECT clause_version_id
      INTO v_cov_clause_version_id
      FROM app.coverages
     WHERE id = NEW.coverage_id AND owner_id = NEW.owner_id
       FOR SHARE;

    IF NOT FOUND
       OR v_cov_clause_version_id IS NULL
       OR v_cov_clause_version_id IS DISTINCT FROM NEW.clause_version_id
    THEN
        RAISE EXCEPTION
            'evidence_links.clause_version_id must match coverage clause_version_id'
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT visibility, owner_id, deleted_at
      INTO v_visibility, v_owner_id, v_deleted_at
      FROM app.clause_versions
     WHERE id = NEW.clause_version_id
       FOR SHARE;

    IF NOT FOUND OR v_deleted_at IS NOT NULL OR v_visibility = 'synthetic_demo' OR NOT (
        v_visibility = 'public_catalog'
        OR (v_visibility = 'private_upload' AND v_owner_id = NEW.owner_id)
    ) THEN
        RAISE EXCEPTION
            'evidence_links references an unauthorized or invalid clause_version_id %',
            NEW.clause_version_id
            USING ERRCODE = 'check_violation';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM app.clause_rules
         WHERE id = NEW.clause_rule_id
           AND clause_version_id = NEW.clause_version_id
           AND revision = NEW.clause_revision
    ) THEN
        RAISE EXCEPTION
            'evidence_links.clause_rule_id must match clause_version_id and clause_revision'
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER trg_evidence_links_guard
    BEFORE INSERT OR UPDATE ON app.evidence_links
    FOR EACH ROW
    EXECUTE FUNCTION app.fn_evidence_links_guard();

-- +goose Down
DROP TRIGGER IF EXISTS trg_evidence_links_guard ON app.evidence_links;
DROP FUNCTION IF EXISTS app.fn_evidence_links_guard();
DROP TRIGGER IF EXISTS trg_procedure_mappings_guard ON app.procedure_mappings;
DROP FUNCTION IF EXISTS app.fn_procedure_mappings_guard();
DROP TRIGGER IF EXISTS trg_coverages_clause_guard ON app.coverages;
DROP FUNCTION IF EXISTS app.fn_coverages_clause_guard();
DROP TRIGGER IF EXISTS trg_user_clause_confirmations_guard ON app.user_clause_confirmations;
DROP FUNCTION IF EXISTS app.fn_user_clause_confirmations_guard();
DROP TRIGGER IF EXISTS trg_clause_rules_visibility_guard ON app.clause_rules;
DROP TRIGGER IF EXISTS trg_clause_sections_visibility_guard ON app.clause_sections;
DROP FUNCTION IF EXISTS app.fn_clause_child_visibility_guard();
DROP TRIGGER IF EXISTS trg_clause_versions_identity_guard ON app.clause_versions;
DROP FUNCTION IF EXISTS app.fn_clause_versions_identity_guard();
DROP FUNCTION IF EXISTS app.purge_owner_data(uuid);
DROP TRIGGER IF EXISTS trg_evidence_link_facts_immutable ON app.evidence_link_facts;
DROP TRIGGER IF EXISTS trg_evidence_links_no_delete ON app.evidence_links;
DROP TRIGGER IF EXISTS trg_procedure_mappings_no_delete ON app.procedure_mappings;
DROP TRIGGER IF EXISTS trg_clinical_fact_revisions_immutable ON app.clinical_fact_revisions;
DROP TRIGGER IF EXISTS trg_coverage_revisions_immutable ON app.coverage_revisions;
DROP TRIGGER IF EXISTS trg_clause_rules_immutable ON app.clause_rules;
DROP TRIGGER IF EXISTS trg_clause_sections_immutable ON app.clause_sections;
DROP FUNCTION IF EXISTS app.fn_forbid_immutable_mutation();
DROP TABLE IF EXISTS app.evidence_link_facts;
DROP TABLE IF EXISTS app.evidence_links;
DROP TABLE IF EXISTS app.procedure_mappings;
DROP TABLE IF EXISTS app.clinical_fact_revisions;
DROP TABLE IF EXISTS app.clinical_facts;
DROP TABLE IF EXISTS app.medical_events;
DROP TABLE IF EXISTS app.coverage_effective_periods;
DROP TABLE IF EXISTS app.coverage_revisions;
DROP TABLE IF EXISTS app.coverages;
DROP TABLE IF EXISTS app.policies;
DROP TABLE IF EXISTS app.user_clause_confirmations;
DROP TABLE IF EXISTS app.clause_rules;
DROP TABLE IF EXISTS app.clause_sections;
DROP TABLE IF EXISTS app.clause_page_audits;
DROP TABLE IF EXISTS app.clause_versions;
