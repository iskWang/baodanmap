import { z } from "zod";
import { env } from "./env";
import type { components } from "./apiContract.gen";

type Schemas = components["schemas"];

export const COOKIE_SESSION_TOKEN = "__baodanmap_cookie_session__";

const territoryCodeSchema = z.enum([
  "hospitalization",
  "surgery",
  "actual_expense",
  "cancer",
  "critical_illness",
  "accident",
  "life",
  "other",
]);

const contractStatusSchema = z.enum(["active", "lapsed", "terminated"]);
const coverageRoleSchema = z.enum(["main", "rider"]);
const clauseVisibilitySchema = z.enum([
  "private_upload",
  "public_catalog",
  "synthetic_demo",
]);
const clauseReadinessSchema = z.enum([
  "ready",
  "draft_pending_check",
  "missing",
  "failed",
  "quota_deferred",
]);
const clauseSourceTypeSchema = z.enum([
  "uploaded_pdf",
  "official_url",
  "agent_matched",
]);
const sectionTypeSchema = z.enum([
  "benefit",
  "definition",
  "exclusion",
  "waiting_period",
  "surgery_table",
  "outpatient_procedure",
  "footnote",
  "other",
]);
const medicalEventStageSchema = z.enum([
  "pre_treatment",
  "post_treatment",
  "archived",
]);
const causeTypeSchema = z.enum(["accident", "illness", "unknown"]);
const careSettingSchema = z.enum([
  "outpatient_visit",
  "outpatient_surgery_or_procedure",
  "emergency",
  "inpatient",
  "inpatient_surgery",
  "unknown",
]);
const locationTypeSchema = z.enum(["domestic", "overseas", "unknown"]);
const nhiStatusSchema = z.enum(["nhi", "self_pay", "unknown"]);
const factStageSchema = z.enum(["planned", "documented"]);
const factTypeSchema = z.enum([
  "diagnosis",
  "procedure",
  "hospitalization",
  "outpatient_visit",
  "receipt_item",
]);
const factCareSettingSchema = z.enum([
  "inpatient",
  "outpatient",
  "emergency",
  "unknown",
]);
const factSourceTypeSchema = z.enum([
  "manual",
  "ephemeral_ocr",
  "synthetic_demo",
]);

export const policyApiSchema = z.object({
  id: z.string().uuid(),
  insurer_name: z.string(),
  policy_number_masked: z.string().nullable(),
  effective_date: z.string(),
  status: contractStatusSchema,
  created_at: z.string(),
}) satisfies z.ZodType<Schemas["PolicyResponse"]>;
export type PolicyApiResponse = z.infer<typeof policyApiSchema>;

export const coverageApiSchema = z.object({
  id: z.string().uuid(),
  policy_id: z.string().uuid(),
  clause_version_id: z.string().uuid().nullable(),
  coverage_role: coverageRoleSchema,
  territory_categories: z.array(territoryCodeSchema),
  display_name: z.string(),
  effective_date: z.string(),
  terminated_date: z.string().nullable(),
  sum_insured_note: z.string().nullable(),
  endorsement_note: z.string().nullable(),
  status: contractStatusSchema,
  clause_readiness: clauseReadinessSchema,
  created_at: z.string(),
}) satisfies z.ZodType<Schemas["CoverageResponse"]>;
export type CoverageApiResponse = z.infer<typeof coverageApiSchema>;

export const clauseVersionApiSchema = z.object({
  id: z.string().uuid(),
  visibility: clauseVisibilitySchema,
  insurer_name: z.string(),
  product_name: z.string(),
  product_code: z.string().nullable(),
  approval_doc_no: z.string().nullable(),
  source_type: clauseSourceTypeSchema,
  source_url: z.string().nullable(),
  source_url_is_official: z.boolean(),
  file_sha256: z.string().nullable(),
  total_pages: z.number().int().nullable(),
  current_revision: z.number().int(),
  readiness_status: clauseReadinessSchema,
  parse_warnings_json: z.array(z.unknown()),
  created_at: z.string(),
}) satisfies z.ZodType<Schemas["ClauseVersionResponse"]>;
export type ClauseVersionApiResponse = z.infer<typeof clauseVersionApiSchema>;

export const clauseSectionApiSchema = z.object({
  id: z.string().uuid(),
  clause_version_id: z.string().uuid(),
  revision: z.number().int(),
  visibility: clauseVisibilitySchema,
  section_no: z.string().nullable(),
  section_type: sectionTypeSchema,
  body_system_tags: z.array(z.string()),
  page_start: z.number().int().nullable(),
  page_end: z.number().int().nullable(),
  verbatim_text: z.string(),
}) satisfies z.ZodType<Schemas["ClauseSectionResponse"]>;
export type ClauseSectionApiResponse = z.infer<typeof clauseSectionApiSchema>;

// Demo D1 uses stable sample IDs, not the UUIDs required by the private API.
const demoVersionSchema = z.object({
  id: z.string().min(1),
  insurer: z.string().min(1),
  product_name: z.string().min(1),
  version_label: z.string().min(1),
  source_type: z.literal("synthetic_demo"),
}).transform((row): ClauseVersionApiResponse => ({
  id: row.id,
  visibility: row.source_type,
  insurer_name: row.insurer,
  product_name: row.product_name,
  product_code: null,
  approval_doc_no: null,
  source_type: "agent_matched",
  source_url: null,
  source_url_is_official: false,
  file_sha256: null,
  total_pages: null,
  current_revision: 1,
  readiness_status: "ready",
  parse_warnings_json: [],
  created_at: "",
}));

const demoSectionSchema = z.object({
  id: z.string().min(1),
  clause_version_id: z.string().min(1),
  article_no: z.string().min(1),
  page_no: z.number().int().positive(),
  excerpt: z.string().min(1),
}).transform((row): ClauseSectionApiResponse => ({
  id: row.id,
  clause_version_id: row.clause_version_id,
  revision: 1,
  visibility: "synthetic_demo",
  section_no: row.article_no,
  section_type: "other",
  body_system_tags: [],
  page_start: row.page_no,
  page_end: row.page_no,
  verbatim_text: row.excerpt,
}));

const demoVersionsSchema = z.array(clauseVersionApiSchema).or(
  z.object({ items: z.array(demoVersionSchema) }).transform(({ items }) => items),
);
const demoSectionsSchema = z.array(clauseSectionApiSchema).or(
  z.object({ items: z.array(demoSectionSchema) }).transform(({ items }) => items),
);

const coverageMapSchema = z.object({
  schema_version: z.number().int().nonnegative(),
  policies: z.array(z.object({
    id: z.string().min(1),
    insurer: z.string().min(1),
    policy_tail: z.string(),
    status: contractStatusSchema,
    effective_date: z.string(),
  })),
  coverages: z.array(z.object({
    id: z.string().min(1),
    policy_id: z.string().min(1),
    name: z.string().min(1),
    categories_json: z.string().transform((json, ctx): unknown => {
      try {
        return JSON.parse(json);
      } catch {
        ctx.addIssue({ code: "custom", message: "保障分類格式不正確。" });
        return z.NEVER;
      }
    }).pipe(z.array(z.preprocess(
      (value) => value === "hospital" ? "hospitalization" : value,
      territoryCodeSchema,
    )).min(1)),
    clause_readiness: z.enum(["ready", "draft", "missing"]),
  })),
});

export const medicalEventApiSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  keyword_query: z.string().nullable(),
  event_date_start: z.string().nullable(),
  event_date_end: z.string().nullable(),
  followup_date: z.string().nullable(),
  stage: medicalEventStageSchema,
  created_at: z.string(),
}) satisfies z.ZodType<Schemas["MedicalEventResponse"]>;
export type MedicalEventApiResponse = z.infer<typeof medicalEventApiSchema>;

export const guidedContextApiSchema = z.object({
  id: z.string().uuid(),
  medical_event_id: z.string().uuid(),
  cause_type: causeTypeSchema,
  body_systems: z.array(z.string()),
  care_setting: careSettingSchema,
  location_type: locationTypeSchema,
  nhi_status: nhiStatusSchema,
  domain_requirements_json: z.record(z.string(), z.unknown()),
  updated_at: z.string(),
}) satisfies z.ZodType<Schemas["GuidedContextResponse"]>;
export type GuidedContextApiResponse = z.infer<typeof guidedContextApiSchema>;

export const clinicalFactApiSchema = z.object({
  id: z.string().uuid(),
  medical_event_id: z.string().uuid(),
  fact_stage: factStageSchema,
  fact_type: factTypeSchema,
  care_setting: factCareSettingSchema,
  event_start_date: z.string().nullable(),
  event_end_date: z.string().nullable(),
  raw_date_text: z.string().nullable(),
  date_ambiguous: z.boolean(),
  description: z.string(),
  standard_code_optional: z.string().nullable(),
  source_type: factSourceTypeSchema,
  created_at: z.string(),
}) satisfies z.ZodType<Schemas["ClinicalFactResponse"]>;
export type ClinicalFactApiResponse = z.infer<typeof clinicalFactApiSchema>;

export const eventClauseNoteApiSchema = z.object({
  id: z.string().uuid(),
  medical_event_id: z.string().uuid(),
  coverage_id: z.string().uuid(),
  reviewed: z.boolean(),
  personal_memo: z.string(),
  version: z.number().int().min(1),
  updated_at: z.string(),
}) satisfies z.ZodType<Schemas["EventClauseNoteResponse"]>;
export type EventClauseNoteApiResponse = z.infer<
  typeof eventClauseNoteApiSchema
>;

export const comparisonCoverageApiSchema = z.object({
  coverage: coverageApiSchema,
  insurer_name: z.string(),
  policy_number_masked: z.string().nullable(),
  clause_version: clauseVersionApiSchema.nullable(),
  excerpts: z.array(clauseSectionApiSchema),
  note: eventClauseNoteApiSchema.nullable(),
  effective_at_event_notice: z.string().nullable(),
}) satisfies z.ZodType<Schemas["ComparisonCoverageItem"]>;

export const sideBySideComparisonApiSchema = z.object({
  boundary_notice: z.string(),
  event: medicalEventApiSchema,
  guided_context: guidedContextApiSchema.nullable(),
  clinical_facts: z.array(clinicalFactApiSchema),
  coverages: z.array(comparisonCoverageApiSchema),
}) satisfies z.ZodType<Schemas["SideBySideComparisonResponse"]>;
export type SideBySideComparisonApiResponse = z.infer<
  typeof sideBySideComparisonApiSchema
>;

const conflictDetailSchema = z.object({
  message: z.string(),
  current_version: z.number().int().min(1),
});

export class ApiError extends Error {
  readonly status: number;
  readonly currentVersion: number | null;

  constructor(
    status: number,
    message: string,
    currentVersion: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.currentVersion = currentVersion;
  }
}

export interface ApiClientOptions {
  readonly baseUrl?: string;
  readonly fetchFn?: typeof fetch;
}

function buildUrl(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

async function parseErrorResponse(res: Response, onAccountChanged?: () => void): Promise<ApiError> {
  let message = `API request failed with status ${res.status}`;
  let currentVersion: number | null = null;
  try {
    const body = (await res.json()) as { detail?: unknown; error?: unknown };
    if (res.status === 409 && body.error === "conflict: active session account changed") {
      message = "登入帳號已變更，請重新確認登入狀態。";
      onAccountChanged?.();
    } else if (typeof body.detail === "string" && body.detail.trim()) {
      message = body.detail;
    } else {
      const parsedConflict = conflictDetailSchema.safeParse(body.detail);
      if (parsedConflict.success) {
        message = parsedConflict.data.message;
        currentVersion = parsedConflict.data.current_version;
      }
    }
  } catch {
    // Ignore non-JSON error payloads.
  }
  return new ApiError(res.status, message, currentVersion);
}

export function createApiClient(options: ApiClientOptions = {}) {
  // Every request retains the identity it was created for, even after a cookie switch.
  return Object.assign(createRequests(options), {
    forUser: (userId: string, onAccountChanged?: () => void) =>
      createRequests(options, userId, onAccountChanged),
  });
}

function createRequests(options: ApiClientOptions, expectedUserId?: string, onAccountChanged?: () => void) {
  const baseUrl = options.baseUrl ?? env.VITE_API_BASE_URL;
  const fetchFn = options.fetchFn ?? fetch;

  function requestHeaders(path: string, token?: string | null): Record<string, string> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (!token || path.startsWith("/api/v1/demo/")) return headers;
    if (token !== COOKIE_SESSION_TOKEN) {
      headers.Authorization = `Bearer ${token}`;
    } else if (expectedUserId) {
      headers["X-Expected-User-Id"] = expectedUserId;
    }
    return headers;
  }

  async function requestJson<T>(
    path: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    init: {
      readonly method?: string;
      readonly token?: string | null;
      readonly body?: unknown;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<T> {
    const headers = requestHeaders(path, init.token);
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetchFn(buildUrl(baseUrl, path), {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res, init.token === COOKIE_SESSION_TOKEN ? onAccountChanged : undefined);
    }
    const raw: unknown = await res.json();
    return schema.parse(raw);
  }

  async function requestNoContent(
    path: string,
    init: {
      readonly method: string;
      readonly token: string;
      readonly signal?: AbortSignal;
    },
  ): Promise<void> {
    const res = await fetchFn(buildUrl(baseUrl, path), {
      method: init.method,
      credentials: "same-origin",
      headers: { ...requestHeaders(path, init.token), "Content-Type": "application/json" },
      signal: init.signal,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res, init.token === COOKIE_SESSION_TOKEN ? onAccountChanged : undefined);
    }
  }

  return {
    getCoverageMap: (token: string, signal?: AbortSignal) =>
      requestJson("/api/v1/coverage-map", coverageMapSchema, { token, signal }),

    listPolicies: (token: string, signal?: AbortSignal) =>
      requestJson("/api/v1/policies", z.array(policyApiSchema), {
        token,
        signal,
      }),

    createPolicy: (token: string, payload: Schemas["PolicyCreate"]) =>
      requestJson("/api/v1/policies", policyApiSchema, {
        method: "POST",
        token,
        body: payload,
      }),

    deletePolicy: (token: string, policyId: string) =>
      requestNoContent(`/api/v1/policies/${encodeURIComponent(policyId)}`, {
        method: "DELETE",
        token,
      }),

    listCoverages: (token: string, signal?: AbortSignal) =>
      requestJson("/api/v1/coverages", z.array(coverageApiSchema), {
        token,
        signal,
      }),

    createCoverage: (token: string, payload: Schemas["CoverageCreate"]) =>
      requestJson("/api/v1/coverages", coverageApiSchema, {
        method: "POST",
        token,
        body: payload,
      }),

    updateCoverage: (
      token: string,
      coverageId: string,
      payload: Schemas["CoverageUpdate"],
    ) =>
      requestJson(
        `/api/v1/coverages/${encodeURIComponent(coverageId)}`,
        coverageApiSchema,
        { method: "PATCH", token, body: payload },
      ),

    listClauseVersions: (token: string, signal?: AbortSignal) =>
      requestJson("/api/v1/clause-versions", z.array(clauseVersionApiSchema), {
        token,
        signal,
      }),

    createClauseVersion: (
      token: string,
      payload: Schemas["ClauseVersionCreate"],
    ) =>
      requestJson("/api/v1/clause-versions", clauseVersionApiSchema, {
        method: "POST",
        token,
        body: payload,
      }),

    updateClauseVersion: (
      token: string,
      clauseVersionId: string,
      payload: Schemas["ClauseVersionUpdate"],
    ) =>
      requestJson(
        `/api/v1/clause-versions/${encodeURIComponent(clauseVersionId)}`,
        clauseVersionApiSchema,
        { method: "PATCH", token, body: payload },
      ),

    listClauseSections: (
      token: string,
      clauseVersionId: string,
      signal?: AbortSignal,
    ) =>
      requestJson(
        `/api/v1/clause-versions/${encodeURIComponent(clauseVersionId)}/sections`,
        z.array(clauseSectionApiSchema),
        { token, signal },
      ),

    listMedicalEvents: (token: string, signal?: AbortSignal) =>
      requestJson("/api/v1/medical-events", z.array(medicalEventApiSchema), {
        token,
        signal,
      }),

    createMedicalEvent: (
      token: string,
      payload: Schemas["MedicalEventCreate"],
    ) =>
      requestJson("/api/v1/medical-events", medicalEventApiSchema, {
        method: "POST",
        token,
        body: payload,
      }),

    updateMedicalEvent: (
      token: string,
      eventId: string,
      payload: Schemas["MedicalEventUpdate"],
    ) =>
      requestJson(
        `/api/v1/medical-events/${encodeURIComponent(eventId)}`,
        medicalEventApiSchema,
        { method: "PATCH", token, body: payload },
      ),

    upsertGuidedContext: (
      token: string,
      eventId: string,
      payload: Schemas["GuidedContextUpsert"],
    ) =>
      requestJson(
        `/api/v1/medical-events/${encodeURIComponent(eventId)}/guided-context`,
        guidedContextApiSchema,
        { method: "PUT", token, body: payload },
      ),

    createClinicalFact: (
      token: string,
      eventId: string,
      payload: Schemas["ClinicalFactCreate"],
    ) =>
      requestJson(
        `/api/v1/medical-events/${encodeURIComponent(eventId)}/clinical-facts`,
        clinicalFactApiSchema,
        { method: "POST", token, body: payload },
      ),

    getSideBySideComparison: (
      token: string,
      eventId: string,
      signal?: AbortSignal,
    ) =>
      requestJson(
        `/api/v1/medical-events/${encodeURIComponent(eventId)}/comparison`,
        sideBySideComparisonApiSchema,
        { token, signal },
      ),

    createEventClauseNote: (
      token: string,
      eventId: string,
      payload: Schemas["EventClauseNoteCreate"],
    ) =>
      requestJson(
        `/api/v1/medical-events/${encodeURIComponent(eventId)}/notes`,
        eventClauseNoteApiSchema,
        { method: "POST", token, body: payload },
      ),

    updateEventClauseNote: (
      token: string,
      eventId: string,
      coverageId: string,
      payload: Schemas["EventClauseNoteUpdate"],
    ) =>
      requestJson(
        `/api/v1/medical-events/${encodeURIComponent(eventId)}/notes/${encodeURIComponent(coverageId)}`,
        eventClauseNoteApiSchema,
        { method: "PUT", token, body: payload },
      ),

    // Public read-only synthetic demo routes (never send Authorization header).
    listDemoClauseVersions: (signal?: AbortSignal) =>
      requestJson(
        "/api/v1/demo/clause-versions",
        demoVersionsSchema,
        { signal },
      ),

    listDemoClauseSections: (clauseVersionId: string, signal?: AbortSignal) =>
      requestJson(
        `/api/v1/demo/clause-versions/${encodeURIComponent(clauseVersionId)}/sections`,
        demoSectionsSchema,
        { signal },
      ),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
