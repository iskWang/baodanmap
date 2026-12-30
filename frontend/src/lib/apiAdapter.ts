import type {
  BodySystemCode,
  CareSettingV2,
  ClauseExcerptIndexItem,
  ClauseReadinessStatus,
  ClauseSourceType,
  ClinicalFactV2,
  CoverageV2Item,
  GuidedCause,
  GuidedContextState,
  MedicalEventV2,
  PolicyV2Record,
  TerritoryCode,
} from "../data/v2WorkspaceData";
import type {
  ClauseSectionApiResponse,
  ClauseVersionApiResponse,
  ClinicalFactApiResponse,
  CoverageApiResponse,
  EventClauseNoteApiResponse,
  GuidedContextApiResponse,
  PolicyApiResponse,
  SideBySideComparisonApiResponse,
} from "./apiClient";

const MASKED_POLICY_RE = /^\*{2,8}[A-Za-z0-9]{1,4}$/;
const TRAILING_DIGITS_RE = /^[A-Za-z0-9]{1,4}$/;

/**
 * Normalize a user-provided masked policy suffix to match the backend's strict
 * masked-only contract (`****1234`). Returns null if empty; throws if the user
 * appears to have entered a full unmasked policy number.
 */
export function normalizeMaskedPolicyNumber(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (MASKED_POLICY_RE.test(cleaned)) {
    return cleaned;
  }
  if (TRAILING_DIGITS_RE.test(cleaned)) {
    return `****${cleaned}`;
  }
  throw new Error(
    "保單號僅可保留末 4 碼（例如 ****1234 或 1234），請勿輸入完整保單號。",
  );
}

export function mapReadinessFromApi(
  status: ClauseVersionApiResponse["readiness_status"],
): ClauseReadinessStatus {
  if (status === "ready") return "ready";
  if (status === "missing") return "missing";
  return "draft";
}

export function mapSourceTypeFromApi(
  source: ClauseVersionApiResponse["source_type"],
): ClauseSourceType {
  if (source === "uploaded_pdf") return "pdf_upload";
  if (source === "agent_matched") return "agent_lookup";
  return "official_url";
}

export function mapSourceTypeToApi(
  source: ClauseSourceType,
): ClauseVersionApiResponse["source_type"] {
  if (source === "pdf_upload") return "uploaded_pdf";
  if (source === "agent_lookup") return "agent_matched";
  return "official_url";
}

export function mapCauseFromApi(
  cause: GuidedContextApiResponse["cause_type"],
): GuidedCause {
  return cause === "unknown" ? "unsure" : cause;
}

export function mapCauseToApi(
  cause: GuidedCause,
): GuidedContextApiResponse["cause_type"] {
  return cause === "unsure" ? "unknown" : cause;
}

export function mapCareSettingFromApi(
  setting: GuidedContextApiResponse["care_setting"],
): CareSettingV2 {
  switch (setting) {
    case "outpatient_visit":
      return "outpatient_general";
    case "outpatient_surgery_or_procedure":
      return "outpatient_surgery";
    case "emergency":
      return "emergency";
    case "inpatient":
      return "inpatient";
    case "inpatient_surgery":
      return "inpatient_surgery";
    case "unknown":
      return "unsure";
  }
}

const VALID_CARE_SETTINGS: ReadonlySet<string> = new Set<CareSettingV2>([
  "outpatient_general",
  "outpatient_surgery",
  "emergency",
  "inpatient",
  "inpatient_surgery",
  "unsure",
]);

export function parseCareSettingsFromApi(
  ctx: GuidedContextApiResponse,
): CareSettingV2[] {
  const rawList = ctx.domain_requirements_json["_care_settings"];
  if (Array.isArray(rawList)) {
    const parsed = rawList.filter(
      (item): item is CareSettingV2 =>
        typeof item === "string" && VALID_CARE_SETTINGS.has(item),
    );
    if (parsed.length > 0) {
      return Array.from(new Set(parsed));
    }
  }
  return [mapCareSettingFromApi(ctx.care_setting)];
}

export function buildDomainRequirementsPayload(
  layer2Answers: Readonly<Record<string, string>>,
  careSettings: readonly CareSettingV2[],
): Record<string, unknown> {
  return {
    ...layer2Answers,
    _care_settings: Array.from(new Set(careSettings)),
  };
}

export function mapCareSettingToApi(
  settings: readonly CareSettingV2[],
): GuidedContextApiResponse["care_setting"] {
  const primary = settings[0] ?? "unsure";
  switch (primary) {
    case "outpatient_general":
      return "outpatient_visit";
    case "outpatient_surgery":
      return "outpatient_surgery_or_procedure";
    case "emergency":
      return "emergency";
    case "inpatient":
      return "inpatient";
    case "inpatient_surgery":
      return "inpatient_surgery";
    case "unsure":
      return "unknown";
  }
}

export function mapSectionToExcerpt(
  sec: ClauseSectionApiResponse,
  territories: readonly TerritoryCode[],
): ClauseExcerptIndexItem {
  return {
    id: sec.id,
    sectionNo: sec.section_no ?? "條文摘錄",
    pageNo: sec.page_start ?? 1,
    topic: sec.section_type,
    verbatimText: sec.verbatim_text,
    waitingPeriodNote:
      sec.section_type === "waiting_period" ? sec.verbatim_text : null,
    exclusionNote: sec.section_type === "exclusion" ? sec.verbatim_text : null,
    keywords: sec.body_system_tags,
    territories: territories.length > 0 ? territories : ["other"],
  };
}

export function buildPoliciesFromApi(params: {
  readonly policies: readonly PolicyApiResponse[];
  readonly coverages: readonly CoverageApiResponse[];
  readonly clausesById: ReadonlyMap<string, ClauseVersionApiResponse>;
  readonly sectionsByClauseId: ReadonlyMap<
    string,
    readonly ClauseSectionApiResponse[]
  >;
}): readonly PolicyV2Record[] {
  const { policies, coverages, clausesById, sectionsByClauseId } = params;
  const covsByPolicy = new Map<string, CoverageV2Item[]>();

  for (const cov of coverages) {
    const policy = policies.find((p) => p.id === cov.policy_id);
    if (!policy) continue;
    const clause = cov.clause_version_id
      ? (clausesById.get(cov.clause_version_id) ?? null)
      : null;
    const sections = cov.clause_version_id
      ? (sectionsByClauseId.get(cov.clause_version_id) ?? [])
      : [];

    const item: CoverageV2Item = {
      id: cov.id,
      policyId: cov.policy_id,
      insurerName: policy.insurer_name,
      policyNumberMasked: policy.policy_number_masked ?? "****",
      effectiveDate: cov.effective_date,
      role: cov.coverage_role,
      displayName: cov.display_name,
      territories: cov.territory_categories,
      sumInsuredLabel: cov.sum_insured_note ?? "依保單首頁載明",
      paymentStatusLabel: "帳號同步",
      benefitFocus: cov.endorsement_note ?? "依條款原文對照",
      contractStatus: cov.status,
      clauseReadiness: mapReadinessFromApi(cov.clause_readiness),
      clauseVisibility:
        clause && clause.visibility !== "synthetic_demo"
          ? clause.visibility
          : null,
      clauseSourceType: clause ? mapSourceTypeFromApi(clause.source_type) : null,
      clauseVersionLabel: clause
        ? `${clause.product_name}${clause.approval_doc_no ? `（${clause.approval_doc_no}）` : ""}`
        : null,
      pdfSourceUrl:
        clause && clause.source_type === "uploaded_pdf"
          ? clause.source_url
          : null,
      officialClauseUrl:
        clause && clause.source_type !== "uploaded_pdf"
          ? clause.source_url
          : null,
      endorsementNote: cov.endorsement_note,
      scanWarningNote:
        clause && clause.parse_warnings_json.length > 0
          ? `偵測到 ${clause.parse_warnings_json.length} 項解析警示，請核對原始條款。`
          : null,
      isSynthetic: false,
      excerpts: sections.map((sec) =>
        mapSectionToExcerpt(sec, cov.territory_categories),
      ),
    };

    const bucket = covsByPolicy.get(policy.id) ?? [];
    bucket.push(item);
    covsByPolicy.set(policy.id, bucket);
  }

  return policies.map((pol) => ({
    id: pol.id,
    insurerName: pol.insurer_name,
    policyNumberMasked: pol.policy_number_masked ?? "****",
    effectiveDate: pol.effective_date,
    status: pol.status,
    isSynthetic: false,
    coverages: covsByPolicy.get(pol.id) ?? [],
  }));
}

function mapFactFromApi(fact: ClinicalFactApiResponse): ClinicalFactV2 {
  return {
    id: fact.id,
    categoryLabel: fact.fact_type,
    rawRocDate: fact.raw_date_text ?? fact.event_start_date ?? "",
    isoDate: fact.event_start_date ?? "",
    summary: fact.description,
    sourceRef: fact.source_type === "ephemeral_ocr" ? "一次性 OCR" : "手動建檔",
  };
}

function toStringRecord(
  input: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}

export interface NoteVersionMapEntry {
  readonly coverageId: string;
  readonly version: number;
  readonly reviewed: boolean;
  readonly personalMemo: string;
}

export function buildEventFromComparisonApi(
  comparison: SideBySideComparisonApiResponse,
): {
  readonly event: MedicalEventV2;
  readonly notesByCoverageId: ReadonlyMap<string, NoteVersionMapEntry>;
  readonly primaryMemoCoverageId: string | null;
} {
  const { event: apiEvent, guided_context: ctx, clinical_facts: facts, coverages } =
    comparison;

  const notesByCoverageId = new Map<string, NoteVersionMapEntry>();
  const reviewedClauseIds: string[] = [];
  let primaryMemo = "";
  let primaryMemoCoverageId: string | null = null;
  let firstNoteCoverageId: string | null = null;

  for (const item of coverages) {
    const note: EventClauseNoteApiResponse | null = item.note;
    if (note) {
      if (firstNoteCoverageId === null) {
        firstNoteCoverageId = item.coverage.id;
      }
      notesByCoverageId.set(item.coverage.id, {
        coverageId: item.coverage.id,
        version: note.version,
        reviewed: note.reviewed,
        personalMemo: note.personal_memo,
      });
      if (note.reviewed) {
        // Backend stores reviewed at the (medical_event_id, coverage_id) level;
        // key only by coverage.id so coverages sharing a clause version never collide.
        reviewedClauseIds.push(item.coverage.id);
      }
      if (primaryMemoCoverageId === null && note.personal_memo) {
        primaryMemo = note.personal_memo;
        primaryMemoCoverageId = item.coverage.id;
      }
    }
  }

  const resolvedPrimaryCoverageId =
    primaryMemoCoverageId ?? firstNoteCoverageId ?? coverages[0]?.coverage.id ?? null;

  const guided: GuidedContextState = {
    keyword: apiEvent.keyword_query ?? apiEvent.title,
    cause: ctx ? mapCauseFromApi(ctx.cause_type) : "unsure",
    bodySystems: (ctx?.body_systems ?? []) as BodySystemCode[],
    careSettings: ctx ? parseCareSettingsFromApi(ctx) : ["unsure"],
    eventDate: apiEvent.event_date_start ?? "",
    location:
      ctx && ctx.location_type !== "unknown" ? ctx.location_type : "unsure",
    nhiStatus: ctx && ctx.nhi_status !== "unknown" ? ctx.nhi_status : "unsure",
    layer2Answers: ctx ? toStringRecord(ctx.domain_requirements_json) : {},
  };

  const mappedEvent: MedicalEventV2 = {
    id: apiEvent.id,
    title: apiEvent.title,
    stage: apiEvent.stage === "pre_treatment" ? "guiding" : "comparing",
    updatedAt: (ctx?.updated_at ?? apiEvent.created_at).slice(0, 10),
    isSynthetic: false,
    guided,
    clinicalFacts: facts.map(mapFactFromApi),
    reviewedClauseIds: Array.from(new Set(reviewedClauseIds)),
    personalMemo: primaryMemo,
  };

  return {
    event: mappedEvent,
    notesByCoverageId,
    primaryMemoCoverageId: resolvedPrimaryCoverageId,
  };
}
