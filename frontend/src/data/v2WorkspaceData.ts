export type TerritoryCode =
  | "hospitalization"
  | "surgery"
  | "actual_expense"
  | "cancer"
  | "critical_illness"
  | "accident"
  | "life"
  | "other";

export type ContractStatus = "active" | "lapsed" | "terminated";

export type ClauseReadinessStatus = "ready" | "draft" | "missing";

export type ClauseSourceType = "pdf_upload" | "official_url" | "agent_lookup";

export interface TerritoryDefinition {
  readonly code: TerritoryCode;
  readonly index: string;
  readonly label: string;
  readonly shortLabel: string;
}

export const COVERAGE_TERRITORIES: readonly TerritoryDefinition[] = [
  { code: "hospitalization", index: "01", label: "住院", shortLabel: "住院" },
  { code: "surgery", index: "02", label: "手術", shortLabel: "手術" },
  { code: "actual_expense", index: "03", label: "實支實付", shortLabel: "實支" },
  { code: "cancer", index: "04", label: "癌症", shortLabel: "癌症" },
  { code: "critical_illness", index: "05", label: "重大傷病", shortLabel: "重傷" },
  { code: "accident", index: "06", label: "意外", shortLabel: "意外" },
  { code: "life", index: "07", label: "壽險", shortLabel: "壽險" },
  { code: "other", index: "08", label: "其他／未分類", shortLabel: "其他" },
] as const;

export const EMPTY_TERRITORY_NOTICE =
  "尚無此分類建檔紀錄，不代表您無相關保障" as const;

export const CLAUSE_PREVIEW_NOTICE =
  "以下條文係依您輸入之情境篩選，僅供參考，不得要求醫師依此改寫診斷書或處置。" as const;

export const COMPARISON_BOUNDARY_NOTICE =
  "僅供參考，不得要求醫師依此改寫診斷書或處置；實際給付認定以保單條款原文及保險公司正式核定為準。" as const;

export const CONTRACT_STATUS_LABELS: Readonly<Record<ContractStatus, string>> = {
  active: "有效",
  lapsed: "停效",
  terminated: "已終止",
};

export const CLAUSE_READINESS_LABELS: Readonly<
  Record<ClauseReadinessStatus, string>
> = {
  ready: "條款已就緒",
  draft: "草稿待核對",
  missing: "尚未補上條款",
};

export interface ClauseExcerptIndexItem {
  readonly id: string;
  readonly sectionNo: string;
  readonly pageNo: number;
  readonly topic: string;
  readonly verbatimText: string;
  readonly waitingPeriodNote: string | null;
  readonly exclusionNote: string | null;
  readonly keywords: readonly string[];
  readonly territories: readonly TerritoryCode[];
}

export interface CoverageV2Item {
  readonly id: string;
  readonly policyId: string;
  readonly insurerName: string;
  readonly policyNumberMasked: string;
  readonly effectiveDate: string;
  readonly role: "main" | "rider";
  readonly displayName: string;
  readonly territories: readonly TerritoryCode[];
  readonly sumInsuredLabel: string;
  readonly paymentStatusLabel: string;
  readonly benefitFocus: string;
  readonly contractStatus: ContractStatus;
  readonly clauseReadiness: ClauseReadinessStatus;
  readonly clauseVisibility: "private_upload" | "public_catalog" | null;
  readonly clauseSourceType: ClauseSourceType | null;
  readonly clauseVersionLabel: string | null;
  readonly pdfSourceUrl: string | null;
  readonly officialClauseUrl: string | null;
  readonly endorsementNote: string | null;
  readonly scanWarningNote: string | null;
  readonly isSynthetic: boolean;
  readonly excerpts: readonly ClauseExcerptIndexItem[];
}

export interface PolicyV2Record {
  readonly id: string;
  readonly insurerName: string;
  readonly policyNumberMasked: string;
  readonly effectiveDate: string;
  readonly status: ContractStatus;
  readonly isSynthetic: boolean;
  readonly coverages: readonly CoverageV2Item[];
}

export type GuidedCause = "accident" | "illness" | "unsure";

export type BodySystemCode =
  | "eye"
  | "musculoskeletal"
  | "dental_oral"
  | "digestive"
  | "circulatory"
  | "respiratory"
  | "nervous"
  | "skin"
  | "breast"
  | "urogenital"
  | "endocrine"
  | "ear"
  | "systemic_other";

export type CareSettingV2 =
  | "outpatient_general"
  | "outpatient_surgery"
  | "emergency"
  | "inpatient"
  | "inpatient_surgery"
  | "unsure";

export interface GuidedContextState {
  readonly keyword: string;
  readonly cause: GuidedCause;
  readonly bodySystems: readonly BodySystemCode[];
  readonly careSettings: readonly CareSettingV2[];
  readonly eventDate: string;
  readonly location: "domestic" | "overseas" | "unsure";
  readonly nhiStatus: "nhi" | "self_pay" | "unsure";
  readonly layer2Answers: Readonly<Record<string, string>>;
}

export interface ClinicalFactV2 {
  readonly id: string;
  readonly categoryLabel: string;
  readonly rawRocDate: string;
  readonly isoDate: string;
  readonly summary: string;
  readonly sourceRef: string;
}

export interface MedicalEventV2 {
  readonly id: string;
  readonly title: string;
  readonly stage: "guiding" | "comparing";
  readonly updatedAt: string;
  readonly isSynthetic: boolean;
  readonly guided: GuidedContextState;
  readonly clinicalFacts: readonly ClinicalFactV2[];
  readonly reviewedClauseIds: readonly string[];
  readonly personalMemo: string;
}

export const QUICK_SYMPTOM_CHIPS: readonly string[] = [
  "青光眼手術",
  "跌倒骨折",
  "門診手術 2-2-7",
  "牙科手術",
  "重大傷病",
  "癌症切片",
] as const;

export const BODY_SYSTEM_OPTIONS: readonly {
  readonly code: BodySystemCode;
  readonly label: string;
}[] = [
  { code: "eye", label: "眼（視器）" },
  { code: "musculoskeletal", label: "筋骨（骨骼／關節／脊椎）" },
  { code: "dental_oral", label: "口腔與牙科" },
  { code: "digestive", label: "消化（胃腸／肝膽）" },
  { code: "circulatory", label: "循環（心臟／血管）" },
  { code: "respiratory", label: "呼吸（鼻／咽喉／肺）" },
  { code: "nervous", label: "神經（腦／脊髓）" },
  { code: "skin", label: "皮膚" },
  { code: "breast", label: "乳房" },
  { code: "urogenital", label: "泌尿及生殖（含婦產）" },
  { code: "endocrine", label: "內分泌（甲狀腺等）" },
  { code: "ear", label: "耳（聽器）" },
  { code: "systemic_other", label: "其他／全身" },
] as const;

export const CARE_SETTING_OPTIONS: readonly {
  readonly code: CareSettingV2;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    code: "outpatient_general",
    label: "一般門診／複診",
    hint: "看診領藥或急診後回診追蹤",
  },
  {
    code: "outpatient_surgery",
    label: "門診手術／處置",
    hint: "需留意條款對「手術 2-2-7」與「處置 2-2-6」的區分",
  },
  {
    code: "emergency",
    label: "急診（含留觀）",
    hint: "急診留觀時數與是否轉住院依各條款原文為準",
  },
  {
    code: "inpatient",
    label: "正式住院",
    hint: "含一般病房或加護病房，未施行手術",
  },
  {
    code: "inpatient_surgery",
    label: "住院手術",
    hint: "同時辦理正式住院並接受手術治療",
  },
  {
    code: "unsure",
    label: "尚未確定",
    hint: "可先看近似條文，就醫後再補選",
  },
] as const;

export interface Layer2QuestionDef {
  readonly id: string;
  readonly triggerLabel: string;
  readonly question: string;
  readonly hint: string;
  readonly options: readonly string[];
  readonly checklistDocs: readonly string[];
  readonly matches: (g: GuidedContextState) => boolean;
}

export const LAYER2_QUESTIONS: readonly Layer2QuestionDef[] = [
  {
    id: "eye_condition",
    triggerLabel: "眼（視器）部位要件",
    question:
      "是否屬眼科疾病治療（如白內障、青光眼）而非一般視力矯正？投保前是否有眼部體況除外批註？",
    hint: "一般近視雷射矯正多屬除外，但白內障、青光眼等疾病治療須對照條款手術與門診手術章節。",
    options: [
      "疾病治療・無眼部除外批註",
      "疾病治療・不確定有無批註",
      "視力矯正／其他",
      "不確定",
    ],
    checklistDocs: [
      "眼科診斷證明書（載明診斷與手術術式）",
      "自費人工水晶體或醫材明細表",
      "保單批註書（若投保前有眼部體況）",
    ],
    matches: (g) =>
      g.bodySystems.includes("eye") ||
      g.keyword.includes("青光眼") ||
      g.keyword.includes("白內障"),
  },
  {
    id: "dental_scope",
    triggerLabel: "口腔與牙科要件（含 3-3-4-3 差異）",
    question:
      "涉及位置是「牙齒本身」或「牙齦／齒槽骨／口腔顎面」？是否在開刀房（3-3-4-3）或住院執行？",
    hint: "舊版「牙齒手術」除外（如部分 HNRB）與新版「牙科手術」除外（如部分 HNRC）文字差異大，系統會並排除外與手術章節原文供核對。",
    options: [
      "牙齒本身・門診處置",
      "牙齦／齒槽骨／口腔顎面・門診或開刀房 3-3-4-3",
      "意外撞斷所致",
      "住院牙科手術",
      "不確定",
    ],
    checklistDocs: [
      "牙科／口腔顎面診斷證明書（載明部位與是否住院）",
      "事故證明（若因意外撞斷）",
      "完整費用明細表與收據",
    ],
    matches: (g) =>
      g.bodySystems.includes("dental_oral") || g.keyword.includes("牙"),
  },
  {
    id: "accident_fracture",
    triggerLabel: "意外／骨骼部位要件",
    question:
      "是否有骨折（完全骨折／不完全骨折／骨骼龜裂）且未住院或住院天數較短？是否留有事故證明？",
    hint: "部分意外險針對骨折未住院設有換算日額條文，且意外事故須符合外來、突發、非疾病三要件。",
    options: [
      "有骨折且未住院（門診追蹤）",
      "有骨折且已住院",
      "無骨折（扭挫傷／外傷縫合）",
      "不確定",
    ],
    checklistDocs: [
      "診斷證明書（載明骨折部位與程度）",
      "X 光片或影像報告",
      "交通事故登記聯單或事故證明（如有）",
    ],
    matches: (g) =>
      g.cause === "accident" ||
      g.bodySystems.includes("musculoskeletal") ||
      g.keyword.includes("跌倒") ||
      g.keyword.includes("骨折"),
  },
  {
    id: "expense_receipt",
    triggerLabel: "實支實付／收據正副本要件",
    question:
      "手邊醫療費用收據預計為正本或副本？是否有自費醫材或病房差額？",
    hint: "正本收據由醫院開立唯一一份；副本收據須加蓋醫院與正本相符章，依各實支實付條款約定為準。",
    options: [
      "正本收據・有自費項目",
      "副本收據・有自費項目",
      "尚在治療前・未領收據",
      "不確定",
    ],
    checklistDocs: [
      "醫療費用收據（正本或加蓋院章之副本）",
      "醫療費用明細表（含自費醫材／藥品細項）",
      "診斷證明書",
    ],
    matches: (g) =>
      g.careSettings.includes("outpatient_surgery") ||
      g.careSettings.includes("inpatient") ||
      g.careSettings.includes("inpatient_surgery") ||
      g.careSettings.includes("emergency") ||
      g.keyword.includes("手術") ||
      g.keyword.includes("住院") ||
      g.keyword.includes("實支"),
  },
  {
    id: "critical_illness_card",
    triggerLabel: "重大傷病證明要件",
    question:
      "是否已取得健保署「重大傷病證明（卡）」或區域醫院（含）以上診斷書與病歷摘要？",
    hint: "多數重大傷病險以健保署核發之重大傷病證明範圍（並扣除條款除外項目）為核心依據。",
    options: [
      "已取得重大傷病證明",
      "申請中／待領取",
      "僅有診斷書・尚未申請",
      "不確定",
    ],
    checklistDocs: [
      "健保署重大傷病證明（紙本或健保快易通截圖）",
      "區域醫院以上診斷證明書與病歷摘要",
    ],
    matches: (g) =>
      g.keyword.includes("重大傷病") || g.keyword.includes("重傷"),
  },
  {
    id: "cancer_pathology",
    triggerLabel: "癌症病理確診要件",
    question: "是否已有病理組織切片或確診報告？目前預計或已進行哪些療程？",
    hint: "防癌險條款常依初期（原位癌）、輕度與重度分級，通常須檢附病理組織切片報告。",
    options: [
      "已有病理切片確診報告",
      "等待切片報告中",
      "已規劃手術／化療／標靶",
      "不確定",
    ],
    checklistDocs: [
      "診斷證明書",
      "病理組織切片檢查報告",
      "化療／放療／標靶治療紀錄",
    ],
    matches: (g) =>
      g.keyword.includes("癌") ||
      g.keyword.includes("化療") ||
      g.keyword.includes("切片"),
  },
] as const;

export const STATIC_GENERAL_CHECKLIST: readonly string[] = [
  "先確認就醫紀錄之實際場域（一般門診、門診處置 2-2-6、門診手術 2-2-7、急診或正式住院）。",
  "保留完整診斷證明書、醫療費用收據與自費項目明細表。",
  "核對保單生效日、停復效紀錄與投保前是否附有體況除外批註書。",
  "若有條文用語疑義（例如牙科 3-3-4-3 或副本收據），記下備忘直接向保險公司確認。",
] as const;

export interface PublicClauseCandidate {
  readonly id: string;
  readonly insurerName: string;
  readonly productKeywords: readonly string[];
  readonly versionLabel: string;
  readonly approvalDocNo: string;
  readonly effectiveWindow: string;
  readonly effectiveStartYear: number;
  readonly effectiveEndYear: number | null;
  readonly officialClauseUrl: string;
  readonly summaryNote: string;
  readonly excerpts: readonly ClauseExcerptIndexItem[];
}

export const PUBLIC_CLAUSE_CATALOG: readonly PublicClauseCandidate[] = [
  {
    id: "pub-twlife-hnrb-109",
    insurerName: "台灣人壽",
    productKeywords: ["hnrb", "新住院醫療", "住院醫療", "實支"],
    versionLabel: "HNRB 109.01 核准版",
    approvalDocNo: "109.01.01 台壽數字第1090000123號（公開目錄範例）",
    effectiveWindow: "2020–2021 投保適用",
    effectiveStartYear: 2020,
    effectiveEndYear: 2021,
    officialClauseUrl: "https://www.taiwanlife.com/",
    summaryNote: "含門診手術 2-2-7 條文、第 16 條牙齒手術除外。",
    excerpts: [
      {
        id: "ex-pub-hnrb-10",
        sectionNo: "第 10 條",
        pageNo: 4,
        topic: "門診手術費用限額（健保 2-2-7）",
        verbatimText:
          "被保險人因疾病或傷害接受門診手術治療時，其屬全民健康保險醫療服務給付項目及支付標準第二部第二章第七節（2-2-7）所列舉之手術項目者，本公司按門診手術費用限額核對。",
        waitingPeriodNote: "一般疾病等待期 30 日（續保免重算）。",
        exclusionNote: "第 16 條：非因事故治療之牙齒手術除外。",
        keywords: ["手術", "門診手術", "2-2-7", "實支實付"],
        territories: ["surgery", "actual_expense"],
      },
    ],
  },
  {
    id: "pub-twlife-hnrc-111",
    insurerName: "台灣人壽",
    productKeywords: ["hnrc", "新住院醫療", "住院醫療", "實支"],
    versionLabel: "HNRC 111.01 改版",
    approvalDocNo: "111.01.01 台壽數字第1110000456號（公開目錄範例）",
    effectiveWindow: "2022–2024 投保適用",
    effectiveStartYear: 2022,
    effectiveEndYear: 2024,
    officialClauseUrl: "https://www.taiwanlife.com/",
    summaryNote: "牙科除外文字改為「牙科手術」，含門診處置 2-2-6 部分列舉。",
    excerpts: [
      {
        id: "ex-pub-hnrc-10",
        sectionNo: "第 10 條",
        pageNo: 4,
        topic: "門診手術與特定處置費用限額",
        verbatimText:
          "被保險人接受門診手術或條款附表所列特定診療處置者，依計畫別限額檢具收據與明細核對。",
        waitingPeriodNote: "一般疾病等待期 30 日。",
        exclusionNote: "第 16 條：非因當次住院事故治療目的之牙科手術除外。",
        keywords: ["手術", "門診手術", "2-2-7", "2-2-6", "牙", "實支實付"],
        territories: ["surgery", "actual_expense"],
      },
    ],
  },
  {
    id: "pub-cathay-cancer-105",
    insurerName: "國泰人壽",
    productKeywords: ["防癌", "癌症", "終身", "國泰"],
    versionLabel: "防癌終身附約 105.05 核准版",
    approvalDocNo: "105.05.12 國壽字第105050088號（公開目錄範例）",
    effectiveWindow: "2016–2019 投保適用",
    effectiveStartYear: 2016,
    effectiveEndYear: 2019,
    officialClauseUrl: "https://www.cathaylife.com.tw/",
    summaryNote: "涵蓋初次罹癌、癌症住院日額與癌症手術項目。",
    excerpts: [
      {
        id: "ex-pub-cty-cancer-6",
        sectionNo: "第 6 條",
        pageNo: 3,
        topic: "癌症定義與病理切片確診要件",
        verbatimText:
          "本附約所稱癌症係指經醫院病理組織切片檢查確定為惡性腫瘤者，依初期、輕度或重度癌症定義核對給付項目。",
        waitingPeriodNote: "癌症等待期 90 日。",
        exclusionNote: "第 13 條：契約生效前已確診或等待期內發生者除外。",
        keywords: ["癌", "化療", "切片", "腫瘤"],
        territories: ["cancer"],
      },
    ],
  },
  {
    id: "pub-cathay-cv1-105",
    insurerName: "國泰人壽",
    productKeywords: ["cv1", "實全心意", "住院醫療", "實支"],
    versionLabel: "實全心意住院醫療 CV1 105.05 核准版",
    approvalDocNo: "105.05.01 國壽字第105050021號（公開目錄範例）",
    effectiveWindow: "2016–2020 投保適用",
    effectiveStartYear: 2016,
    effectiveEndYear: 2020,
    officialClauseUrl: "https://www.cathaylife.com.tw/",
    summaryNote: "住院雜費須正式住院；附表一載明手術比率。",
    excerpts: [
      {
        id: "ex-pub-cv1-7",
        sectionNo: "第 7 條",
        pageNo: 3,
        topic: "住院醫療費用（須正式住院）",
        verbatimText:
          "被保險人因疾病或傷害而正式住院診療時，本公司按住院期間內各項健保自負額及自費費用限額核對。",
        waitingPeriodNote: "一般疾病等待期 30 日。",
        exclusionNote: "第 14 條：美容整型、非事故住院之牙科手術除外。",
        keywords: ["住院", "雜費", "實支實付", "手術"],
        territories: ["hospitalization", "surgery", "actual_expense"],
      },
    ],
  },
  {
    id: "pub-fubon-hs-112",
    insurerName: "富邦人壽",
    productKeywords: ["富邦", "實支", "住院醫療", "hs", "醫療"],
    versionLabel: "富邦住院醫療實支附約 112.06 公開版",
    approvalDocNo: "112.06.01 富壽商精字第112000192號（公開目錄範例）",
    effectiveWindow: "2023–2026 投保適用",
    effectiveStartYear: 2023,
    effectiveEndYear: null,
    officialClauseUrl: "https://www.fubon.com/life/",
    summaryNote: "住院醫療雜費與門診手術 2-2-7 條款索引。",
    excerpts: [
      {
        id: "ex-pub-fubon-8",
        sectionNo: "第 8 條",
        pageNo: 4,
        topic: "住院與門診手術醫療費用",
        verbatimText:
          "被保險人於本附約有效期間內因疾病或傷害住院診療或接受健保 2-2-7 門診手術者，依各計畫別限額核對。",
        waitingPeriodNote: "一般疾病等待期 30 日。",
        exclusionNote: "第 15 條：美容整型與非必要醫療除外。",
        keywords: ["住院", "手術", "門診手術", "2-2-7", "實支實付"],
        territories: ["hospitalization", "surgery", "actual_expense"],
      },
    ],
  },
  {
    id: "pub-transglobe-xhr-108",
    insurerName: "全球人壽",
    productKeywords: ["xhr", "醫療費用", "實支", "全球"],
    versionLabel: "XHR 108.11 核准版",
    approvalDocNo: "108.11.01 全球壽（商研）字第10811001號（公開目錄範例）",
    effectiveWindow: "2019–2021 投保適用",
    effectiveStartYear: 2019,
    effectiveEndYear: 2021,
    officialClauseUrl: "https://www.transglobe.com.tw/",
    summaryNote: "含住院雜費、門診手術比率表與副本收據約定。",
    excerpts: [
      {
        id: "ex-pub-xhr-9",
        sectionNo: "第 9 條",
        pageNo: 5,
        topic: "手術費用保險金（含門診手術）",
        verbatimText:
          "被保險人因疾病或傷害接受住院或門診手術治療時，按手術名稱及費用表所載比率乘以手術限額核對。",
        waitingPeriodNote: "一般疾病等待期 30 日。",
        exclusionNote: "第 14 條：非因當次住院事故治療目的之牙科手術除外。",
        keywords: ["手術", "門診手術", "實支實付"],
        territories: ["surgery", "actual_expense"],
      },
    ],
  },
] as const;

export interface ClauseLookupResult {
  readonly candidate: PublicClauseCandidate;
  readonly fitsEffectiveDate: boolean;
}

export const INSURER_NICKNAME_ALIASES: Readonly<
  Record<string, readonly string[]>
> = {
  國泰人壽: ["大樹人壽", "大樹"],
  全球人壽: ["球球人壽", "球球"],
  台灣人壽: ["高山人壽", "高山", "台壽"],
  南山人壽: ["高山人壽", "高山", "南山"],
  富邦人壽: ["邦邦", "富邦"],
};

export function lookupPublicClauseCandidates(
  insurerName: string,
  productName: string,
  effectiveDate: string,
  extraHint: string,
): readonly ClauseLookupResult[] {
  const ins = insurerName.trim().toLowerCase();
  const prod = `${productName} ${extraHint}`.trim().toLowerCase();
  const year = Number(effectiveDate.slice(0, 4));
  const validYear = Number.isFinite(year) && year >= 1990 ? year : null;

  const scored: {
    readonly candidate: PublicClauseCandidate;
    readonly score: number;
    readonly fitsEffectiveDate: boolean;
  }[] = [];

  for (const cand of PUBLIC_CLAUSE_CATALOG) {
    let score = 0;
    const candIns = cand.insurerName.toLowerCase();
    const aliases = INSURER_NICKNAME_ALIASES[cand.insurerName] ?? [];
    const aliasHit =
      ins.length > 0 &&
      aliases.some(
        (alias) =>
          alias.toLowerCase().includes(ins) || ins.includes(alias.toLowerCase()),
      );
    if (ins && (candIns.includes(ins) || ins.includes(candIns) || aliasHit)) {
      score += 4;
    }
    if (
      prod &&
      cand.productKeywords.some(
        (kw) => prod.includes(kw.toLowerCase()) || kw.toLowerCase().includes(prod),
      )
    ) {
      score += 4;
    }
    if (extraHint.trim() && cand.versionLabel.toLowerCase().includes(extraHint.trim().toLowerCase())) {
      score += 3;
    }
    if (score === 0) continue;

    const fitsEffectiveDate =
      validYear !== null &&
      validYear >= cand.effectiveStartYear &&
      (cand.effectiveEndYear === null || validYear <= cand.effectiveEndYear);

    scored.push({
      candidate: cand,
      score: score + (fitsEffectiveDate ? 2 : 0),
      fitsEffectiveDate,
    });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .map(({ candidate, fitsEffectiveDate }) => ({
      candidate,
      fitsEffectiveDate,
    }));
}

export const SYNTHETIC_POLICIES_V2: readonly PolicyV2Record[] = [
  {
    id: "pol-twlife-demo",
    insurerName: "高山人壽",
    policyNumberMasked: "GSM-****-8821（合成）",
    effectiveDate: "2020-08-27",
    status: "active",
    isSynthetic: true,
    coverages: [
      {
        id: "demo-twlife-hnrb",
        policyId: "pol-twlife-demo",
        insurerName: "高山人壽",
        policyNumberMasked: "GSM-****-8821（合成）",
        effectiveDate: "2020-08-27",
        role: "rider",
        displayName: "新住院醫療附約 HNRB（合成）",
        territories: ["hospitalization", "surgery", "actual_expense"],
        sumInsuredLabel: "計畫三 · 雜費限額 15 萬",
        paymentStatusLabel: "一年期續保",
        benefitFocus: "住院雜費、病房費、住院與門診手術（對照健保 2-2-7）",
        contractStatus: "active",
        clauseReadiness: "ready",
        clauseVisibility: "public_catalog",
        clauseSourceType: "official_url",
        clauseVersionLabel: "HNRB 109.01 核准範例版",
        pdfSourceUrl:
          "https://example.invalid/baodanmap-demo/twlife-hnrb-10901.pdf#page=4",
        officialClauseUrl: "https://www.taiwanlife.com/",
        endorsementNote: null,
        scanWarningNote: null,
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-hnrb-10",
            sectionNo: "第 10 條",
            pageNo: 4,
            topic: "門診手術費用限額（健保 2-2-7）",
            verbatimText:
              "被保險人因疾病或傷害接受門診手術治療時，其屬全民健康保險醫療服務給付項目及支付標準第二部第二章第七節（2-2-7）所列舉之手術項目者，本公司按門診手術費用限額核對。",
            waitingPeriodNote: "一般疾病等待期 30 日（續保免重算）；意外無等待期。",
            exclusionNote:
              "第 16 條：美容手術、非因事故治療之牙齒手術與非必要性處置除外。",
            keywords: [
              "青光眼",
              "白內障",
              "手術",
              "門診手術",
              "2-2-7",
              "眼",
              "實支實付",
              "牙",
            ],
            territories: ["surgery", "actual_expense"],
          },
          {
            id: "ex-hnrb-7",
            sectionNo: "第 7 條",
            pageNo: 3,
            topic: "住院醫療費用（雜費與醫材）",
            verbatimText:
              "被保險人因疾病或傷害而住院診療時，於住院期間內所發生之自費藥品、特殊材料及診療費用，依計畫別限額檢具收據核對。",
            waitingPeriodNote:
              "一般疾病等待期 30 日；非健保身分就醫可能依條款比例折算。",
            exclusionNote: "第 16 條：健康檢查、靜養與非直接診治目的除外。",
            keywords: ["住院", "雜費", "收據", "實支實付", "跌倒", "骨折"],
            territories: ["hospitalization", "actual_expense"],
          },
        ],
      },
      {
        id: "demo-twlife-ycc",
        policyId: "pol-twlife-demo",
        insurerName: "高山人壽",
        policyNumberMasked: "GSM-****-8821（合成）",
        effectiveDate: "2020-08-27",
        role: "rider",
        displayName: "一年定期防癌附約 YCC（合成）",
        territories: ["cancer"],
        sumInsuredLabel: "保額 100 萬",
        paymentStatusLabel: "一年期續保",
        benefitFocus: "初期／輕度／重度癌症一次金",
        contractStatus: "active",
        clauseReadiness: "ready",
        clauseVisibility: "public_catalog",
        clauseSourceType: "official_url",
        clauseVersionLabel: "YCC 109.01 核准範例版",
        pdfSourceUrl:
          "https://example.invalid/baodanmap-demo/twlife-ycc-10901.pdf#page=2",
        officialClauseUrl: "https://www.taiwanlife.com/",
        endorsementNote: null,
        scanWarningNote: null,
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-ycc-5",
            sectionNo: "第 5 條",
            pageNo: 2,
            topic: "癌症分級與病理切片確診定義",
            verbatimText:
              "本附約所稱癌症係指組織細胞有惡性細胞不斷生長、擴張及對組織侵害特性之惡性腫瘤，並經醫院病理組織切片或血液學檢驗確診者。",
            waitingPeriodNote: "癌症等待期 90 日（自首次生效日起算）。",
            exclusionNote: "原位癌與第一期部分癌別依初期／輕度比例對照。",
            keywords: ["癌", "化療", "切片", "腫瘤"],
            territories: ["cancer"],
          },
        ],
      },
      {
        id: "demo-twlife-t02h1",
        policyId: "pol-twlife-demo",
        insurerName: "高山人壽",
        policyNumberMasked: "GSM-****-8821（合成）",
        effectiveDate: "2020-08-27",
        role: "main",
        displayName: "終身壽險主約 T02H1（合成）",
        territories: ["life"],
        sumInsuredLabel: "原保額 30 萬（已減額繳清）",
        paymentStatusLabel: "已減額繳清",
        benefitFocus: "主約壽險（維持附約延續資格）",
        contractStatus: "lapsed",
        clauseReadiness: "ready",
        clauseVisibility: "public_catalog",
        clauseSourceType: "agent_lookup",
        clauseVersionLabel: "T02H1 109.01 核准版",
        pdfSourceUrl: null,
        officialClauseUrl: "https://www.taiwanlife.com/",
        endorsementNote: "已辦理減額繳清，實際剩餘保額請對照保單批註頁。",
        scanWarningNote: null,
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-t02h1-12",
            sectionNo: "第 12 條",
            pageNo: 6,
            topic: "身故與完全失能保障範圍",
            verbatimText:
              "被保險人於本契約有效期間內身故或致成附表所列完全失能程度之一者，依契約保額及批註約定核對。",
            waitingPeriodNote: "無疾病等待期；減額繳清後保額依批註頁計算。",
            exclusionNote: "除外責任依第 18 條規定辦理。",
            keywords: ["壽險", "身故", "失能"],
            territories: ["life"],
          },
        ],
      },
    ],
  },
  {
    id: "pol-transglobe-demo",
    insurerName: "球球人壽",
    policyNumberMasked: "QQI-****-3104（合成）",
    effectiveDate: "2019-11-04",
    status: "active",
    isSynthetic: true,
    coverages: [
      {
        id: "demo-transglobe-xhr",
        policyId: "pol-transglobe-demo",
        insurerName: "球球人壽",
        policyNumberMasked: "QQI-****-3104（合成）",
        effectiveDate: "2019-11-04",
        role: "rider",
        displayName: "醫療費用健康附約 XHR（合成）",
        territories: ["hospitalization", "surgery", "actual_expense"],
        sumInsuredLabel: "計畫五 · 雜費限額 12 萬",
        paymentStatusLabel: "一年期續保",
        benefitFocus: "病房費、雜費、手術費用與副本收據",
        contractStatus: "active",
        clauseReadiness: "ready",
        clauseVisibility: "private_upload",
        clauseSourceType: "pdf_upload",
        clauseVersionLabel: "XHR 個人上傳 PDF（第 1 版）",
        pdfSourceUrl: "https://example.invalid/baodanmap-demo/tgl-xhr.pdf#page=5",
        officialClauseUrl: "https://www.transglobe.com.tw/",
        endorsementNote: null,
        scanWarningNote: null,
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-xhr-9",
            sectionNo: "第 9 條",
            pageNo: 5,
            topic: "手術費用保險金（含門診手術）",
            verbatimText:
              "被保險人因疾病或傷害接受住院或門診手術治療時，按手術名稱及費用表所載比率乘以計畫五手術限額，於限額內實支實付。",
            waitingPeriodNote: "一般疾病等待期 30 日。",
            exclusionNote:
              "第 14 條：非因當次住院事故治療目的所進行之牙科手術除外。",
            keywords: [
              "青光眼",
              "白內障",
              "手術",
              "門診手術",
              "2-2-7",
              "牙",
              "實支實付",
            ],
            territories: ["surgery", "actual_expense"],
          },
        ],
      },
      {
        id: "demo-transglobe-xdc",
        policyId: "pol-transglobe-demo",
        insurerName: "球球人壽",
        policyNumberMasked: "QQI-****-3104（合成）",
        effectiveDate: "2019-11-04",
        role: "rider",
        displayName: "醫卡照重大傷病 XDC（合成）",
        territories: ["critical_illness"],
        sumInsuredLabel: "保額 100 萬",
        paymentStatusLabel: "一年期續保",
        benefitFocus: "依健保署重大傷病證明項目一次金",
        contractStatus: "active",
        clauseReadiness: "ready",
        clauseVisibility: "public_catalog",
        clauseSourceType: "official_url",
        clauseVersionLabel: "XDC 108.11 核准版",
        pdfSourceUrl: "https://example.invalid/baodanmap-demo/tgl-xdc.pdf#page=3",
        officialClauseUrl: "https://www.transglobe.com.tw/",
        endorsementNote: null,
        scanWarningNote: null,
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-xdc-4",
            sectionNo: "第 4 條",
            pageNo: 3,
            topic: "重大傷病證明範圍與應備文件",
            verbatimText:
              "被保險人經醫院醫師初次診斷確定罹患全民健康保險重大傷病範圍（不含先天性及職業病除外項目）並取得健保署核發之重大傷病證明者，檢附證明與診斷書核對。",
            waitingPeriodNote: "依條款約定自生效日起算 30 日等待期。",
            exclusionNote: "第 11 條：職業病、先天性疾病與特定項目除外。",
            keywords: ["重大傷病", "重傷", "重大傷病卡", "癌"],
            territories: ["critical_illness"],
          },
        ],
      },
      {
        id: "demo-transglobe-xar",
        policyId: "pol-transglobe-demo",
        insurerName: "球球人壽",
        policyNumberMasked: "QQI-****-3104（合成）",
        effectiveDate: "2019-11-04",
        role: "rider",
        displayName: "傷害保險暨醫療附約 XAR/XMR（合成）",
        territories: ["accident"],
        sumInsuredLabel: "意外失能 30 萬 · 意外實支 3 萬",
        paymentStatusLabel: "一年期續保",
        benefitFocus: "意外門診／住院醫療與骨折未住院換算",
        contractStatus: "active",
        clauseReadiness: "draft",
        clauseVisibility: "public_catalog",
        clauseSourceType: "agent_lookup",
        clauseVersionLabel: "XAR/XMR 108.11（草稿待核對）",
        pdfSourceUrl: "https://example.invalid/baodanmap-demo/tgl-xar.pdf#page=6",
        officialClauseUrl: "https://www.transglobe.com.tw/",
        endorsementNote: null,
        scanWarningNote:
          "AI 已索引意外傷害與骨折換算表頁碼，請核對版本年度後轉為就緒。",
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-xar-8",
            sectionNo: "第 8 條",
            pageNo: 6,
            topic: "意外傷害醫療與骨折未住院換算",
            verbatimText:
              "被保險人遭受外來、突發且非由疾病引起之意外傷害事故，於合格醫院或診所治療者，實際醫療費用於限額內核對；骨折未住院者依附表骨折別日數核算。",
            waitingPeriodNote: "意外事故無等待期。",
            exclusionNote: "第 12 條：酒駕、犯罪行為與競技賽車等除外。",
            keywords: ["跌倒", "骨折", "意外", "撞斷", "牙", "急診", "門診"],
            territories: ["accident"],
          },
        ],
      },
    ],
  },
  {
    id: "pol-cathay-demo",
    insurerName: "大樹人壽",
    policyNumberMasked: "TRE-****-5092（合成）",
    effectiveDate: "2016-05-12",
    status: "active",
    isSynthetic: true,
    coverages: [
      {
        id: "demo-cathay-cv1",
        policyId: "pol-cathay-demo",
        insurerName: "大樹人壽",
        policyNumberMasked: "TRE-****-5092（合成）",
        effectiveDate: "2016-05-12",
        role: "rider",
        displayName: "實全心意住院醫療 CV1（合成）",
        territories: ["hospitalization", "surgery", "actual_expense"],
        sumInsuredLabel: "M10 計畫 · 雜費限額 10 萬",
        paymentStatusLabel: "一年期續保",
        benefitFocus: "住院雜費、病房差額與附表一手術限額",
        contractStatus: "active",
        clauseReadiness: "draft",
        clauseVisibility: "private_upload",
        clauseSourceType: "pdf_upload",
        clauseVersionLabel: "CV1 個人上傳 PDF（第 8 頁模糊）",
        pdfSourceUrl: "https://example.invalid/baodanmap-demo/cty-cv1.pdf#page=8",
        officialClauseUrl: "https://www.cathaylife.com.tw/",
        endorsementNote: "尚未核對保單首頁確認適用年度版本。",
        scanWarningNote:
          "第 8 頁手術附表掃描較模糊，建議搭配紙本正本或官方網址查閱。",
        isSynthetic: true,
        excerpts: [
          {
            id: "ex-cv1-7",
            sectionNo: "第 7 條",
            pageNo: 3,
            topic: "住院醫療費用（須正式住院）",
            verbatimText:
              "被保險人因疾病或傷害而正式住院診療時，本公司按住院期間內依健保規定應自行負擔及不屬健保給付範圍之各項費用核對。",
            waitingPeriodNote: "一般疾病等待期 30 日。",
            exclusionNote: "第 14 條：美容整型、非事故住院之牙科手術除外。",
            keywords: ["住院", "雜費", "實支實付", "手術", "牙"],
            territories: ["hospitalization", "surgery", "actual_expense"],
          },
        ],
      },
      {
        id: "demo-cathay-cancer",
        policyId: "pol-cathay-demo",
        insurerName: "大樹人壽",
        policyNumberMasked: "TRE-****-5092（合成）",
        effectiveDate: "2016-05-12",
        role: "rider",
        displayName: "防癌終身附約（合成）",
        territories: ["cancer"],
        sumInsuredLabel: "4 單位（已繳費滿期）",
        paymentStatusLabel: "已繳費滿期",
        benefitFocus: "癌症住院、癌症手術與化療項目",
        contractStatus: "active",
        clauseReadiness: "missing",
        clauseVisibility: null,
        clauseSourceType: null,
        clauseVersionLabel: null,
        pdfSourceUrl: null,
        officialClauseUrl: null,
        endorsementNote: null,
        scanWarningNote: null,
        isSynthetic: true,
        excerpts: [],
      },
    ],
  },
] as const;

export const SYNTHETIC_EVENTS_V2: readonly MedicalEventV2[] = [
  {
    id: "ev-glaucoma-demo",
    title: "右眼青光眼小樑切除術",
    stage: "comparing",
    updatedAt: "2026-12-28",
    isSynthetic: true,
    guided: {
      keyword: "青光眼手術",
      cause: "illness",
      bodySystems: ["eye"],
      careSettings: ["outpatient_surgery", "outpatient_general"],
      eventDate: "2026-12-22",
      location: "domestic",
      nhiStatus: "nhi",
      layer2Answers: {
        eye_condition: "疾病治療・無眼部除外批註",
        expense_receipt: "正本收據・有自費項目",
      },
    },
    clinicalFacts: [
      {
        id: "cf-1",
        categoryLabel: "診斷重點",
        rawRocDate: "民國 115 年 12 月 22 日",
        isoDate: "2026-12-22",
        summary: "右側隅角開放性青光眼（去識別化合成診斷）",
        sourceRef: "診斷證明書第 1 頁",
      },
      {
        id: "cf-2",
        categoryLabel: "手術／處置",
        rawRocDate: "民國 115 年 12 月 22 日",
        isoDate: "2026-12-22",
        summary: "右眼門診小樑切除術（健保 2-2-7 手術碼）",
        sourceRef: "手術紀錄摘要第 1 頁",
      },
      {
        id: "cf-3",
        categoryLabel: "費用收據",
        rawRocDate: "民國 115 年 12 月 22 日",
        isoDate: "2026-12-22",
        summary: "健保身分門診手術，含自費抗纖維化醫材（正本收據＋明細表）",
        sourceRef: "醫療費用收據第 1 頁",
      },
    ],
    reviewedClauseIds: ["ex-hnrb-10"],
    personalMemo:
      "待向台灣人壽與全球人壽窗口確認：1) 副本收據是否需加蓋與正本相符章；2) 門診手術自費醫材歸類於手術費或雜費項目。",
  },
  {
    id: "ev-fall-wrist-demo",
    title: "騎車跌倒右腕骨裂",
    stage: "guiding",
    updatedAt: "2026-12-29",
    isSynthetic: true,
    guided: {
      keyword: "跌倒骨折",
      cause: "accident",
      bodySystems: ["musculoskeletal", "skin"],
      careSettings: ["emergency", "outpatient_general"],
      eventDate: "2026-12-29",
      location: "domestic",
      nhiStatus: "nhi",
      layer2Answers: {
        accident_fracture: "有骨折且未住院（門診追蹤）",
      },
    },
    clinicalFacts: [],
    reviewedClauseIds: [],
    personalMemo:
      "回診時記得向急診／骨科領取 X 光報告與完整診斷證明書（載明骨折程度）。",
  },
] as const;

const KEYWORD_TERRITORY_HINTS: readonly {
  readonly terms: readonly string[];
  readonly territories: readonly TerritoryCode[];
}[] = [
  {
    terms: [
      "青光眼",
      "白內障",
      "手術",
      "2-2-7",
      "2-2-6",
      "3-3-4-3",
      "開刀",
      "門診手術",
      "牙",
    ],
    territories: ["surgery", "actual_expense"],
  },
  {
    terms: ["住院", "病房", "雜費", "自費", "醫材", "收據", "實支"],
    territories: ["hospitalization", "actual_expense"],
  },
  {
    terms: ["跌倒", "骨折", "骨裂", "車禍", "意外", "扭傷", "撞斷", "急診"],
    territories: ["accident", "actual_expense", "surgery"],
  },
  {
    terms: ["癌", "化療", "放療", "標靶", "切片", "腫瘤"],
    territories: ["cancer", "critical_illness", "actual_expense"],
  },
  {
    terms: ["重大傷病", "重傷", "洗腎", "中風", "心肌梗塞"],
    territories: ["critical_illness", "hospitalization"],
  },
  {
    terms: ["壽險", "身故", "失能"],
    territories: ["life", "other"],
  },
];

export function matchKeywordToTerritories(
  keyword: string,
  coverages: readonly CoverageV2Item[],
): ReadonlySet<TerritoryCode> {
  const q = keyword.trim().toLowerCase();
  if (!q) {
    return new Set<TerritoryCode>();
  }
  const matched = new Set<TerritoryCode>();

  for (const hint of KEYWORD_TERRITORY_HINTS) {
    if (
      hint.terms.some(
        (term) =>
          q.includes(term.toLowerCase()) || term.toLowerCase().includes(q),
      )
    ) {
      for (const t of hint.territories) {
        matched.add(t);
      }
    }
  }

  for (const cov of coverages) {
    const hay =
      `${cov.displayName} ${cov.insurerName} ${cov.benefitFocus} ${cov.excerpts.map((e) => `${e.topic} ${e.keywords.join(" ")}`).join(" ")}`.toLowerCase();
    if (hay.includes(q)) {
      for (const t of cov.territories) {
        matched.add(t);
      }
    }
  }

  return matched;
}

export function filterExcerptsForGuidedContext(
  coverages: readonly CoverageV2Item[],
  guided: GuidedContextState,
): readonly {
  readonly coverage: CoverageV2Item;
  readonly excerpts: readonly ClauseExcerptIndexItem[];
}[] {
  const q = guided.keyword.trim().toLowerCase();
  const hintedTerritories = matchKeywordToTerritories(guided.keyword, coverages);

  const inferred = new Set<TerritoryCode>(hintedTerritories);
  if (guided.cause === "accident") inferred.add("accident");
  if (
    guided.careSettings.includes("outpatient_surgery") ||
    guided.careSettings.includes("inpatient_surgery")
  ) {
    inferred.add("surgery");
    inferred.add("actual_expense");
  }
  if (
    guided.careSettings.includes("inpatient") ||
    guided.careSettings.includes("inpatient_surgery")
  ) {
    inferred.add("hospitalization");
    inferred.add("actual_expense");
  }
  if (guided.careSettings.includes("emergency")) {
    inferred.add("accident");
    inferred.add("actual_expense");
  }
  if (
    guided.bodySystems.includes("eye") ||
    guided.bodySystems.includes("dental_oral")
  ) {
    inferred.add("surgery");
    inferred.add("actual_expense");
  }

  const results: {
    readonly coverage: CoverageV2Item;
    readonly excerpts: readonly ClauseExcerptIndexItem[];
  }[] = [];

  for (const cov of coverages) {
    const territoryMatch =
      inferred.size === 0 || cov.territories.some((t) => inferred.has(t));
    const matchingExcerpts = cov.excerpts.filter((ex) => {
      if (
        q &&
        ex.keywords.some(
          (kw) => q.includes(kw.toLowerCase()) || kw.toLowerCase().includes(q),
        )
      ) {
        return true;
      }
      if (inferred.size > 0 && ex.territories.some((t) => inferred.has(t))) {
        return true;
      }
      return inferred.size === 0 && !q;
    });

    if (territoryMatch || matchingExcerpts.length > 0) {
      results.push({
        coverage: cov,
        excerpts: matchingExcerpts.length > 0 ? matchingExcerpts : cov.excerpts,
      });
    }
  }

  return results;
}
