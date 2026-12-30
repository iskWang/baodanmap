import gsap from "gsap";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../components/AppShell";
import {
  CameraIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileTextIcon,
  PlusIcon,
  SearchIcon,
} from "../components/Icons";
import {
  ClauseReadinessBadge,
  ContractStatusBadge,
} from "../components/StatusBadges";
import {
  COVERAGE_TERRITORIES,
  lookupPublicClauseCandidates,
  type ClauseLookupResult,
  type ClauseSourceType,
  type ContractStatus,
  type CoverageV2Item,
  type PublicClauseCandidate,
  type TerritoryCode,
} from "../data/v2WorkspaceData";
import { animateHeightReveal, animateStaggerItems } from "../lib/motion";
import { useV2Workspace } from "../state/v2WorkspaceState";

export function PoliciesPage() {
  const {
    isDemoMode,
    policies,
    addPersonalPolicy,
    attachClauseToCoverage,
    markCoverageClauseReady,
  } = useV2Workspace();

  const [selectedInsurer, setSelectedInsurer] = useState<string>("all");
  const [showAddDrawer, setShowAddDrawer] = useState(false);
  const [isSubmittingPolicy, setIsSubmittingPolicy] = useState(false);
  const [inputMode, setInputMode] = useState<"ocr" | "manual">("manual");
  const [ocrFeedback, setOcrFeedback] = useState<string | null>(null);

  // Add policy form state
  const [insurerName, setInsurerName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [policyMasked, setPolicyMasked] = useState("");
  const [effectiveDate, setEffectiveDate] = useState("2020-08-27");
  const [contractStatus, setContractStatus] =
    useState<ContractStatus>("active");
  const [role, setRole] = useState<"main" | "rider">("rider");
  const [sumInsuredLabel, setSumInsuredLabel] = useState("");
  const [selectedTerritories, setSelectedTerritories] = useState<
    readonly TerritoryCode[]
  >(["hospitalization"]);
  const [clauseSourceType, setClauseSourceType] =
    useState<ClauseSourceType | null>("agent_lookup");
  const [clauseSourceValue, setClauseSourceValue] = useState("");

  // Agent lookup state for new policy form
  const [agentHasSearched, setAgentHasSearched] = useState(false);
  const [agentCandidates, setAgentCandidates] = useState<
    readonly ClauseLookupResult[]
  >([]);
  const [selectedCandidate, setSelectedCandidate] =
    useState<PublicClauseCandidate | null>(null);

  // Inline clause attachment state for existing "missing" coverages
  const [attachingCoverageId, setAttachingCoverageId] = useState<string | null>(
    null,
  );
  const [attachSourceType, setAttachSourceType] =
    useState<ClauseSourceType>("agent_lookup");
  const [attachInputValue, setAttachInputValue] = useState("");
  const [attachHasSearched, setAttachHasSearched] = useState(false);
  const [attachCandidates, setAttachCandidates] = useState<
    readonly ClauseLookupResult[]
  >([]);
  const [attachSelectedCandidate, setAttachSelectedCandidate] =
    useState<PublicClauseCandidate | null>(null);
  const addDrawerRef = useRef<HTMLElement | null>(null);
  const candidateListRef = useRef<HTMLDivElement | null>(null);
  const attachPanelRef = useRef<HTMLDivElement | null>(null);
  const libraryListRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!showAddDrawer || !addDrawerRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      animateHeightReveal(addDrawerRef.current, 0.38);
    }, addDrawerRef);
    return () => ctx.revert();
  }, [showAddDrawer]);

  useLayoutEffect(() => {
    if (
      !agentHasSearched ||
      agentCandidates.length === 0 ||
      !candidateListRef.current
    ) {
      return;
    }
    const ctx = gsap.context(() => {
      animateStaggerItems(candidateListRef.current, ".v2-candidate-card", {
        y: 16,
        scale: 0.97,
        stagger: 0.065,
        duration: 0.38,
        ease: "back.out(1.25)",
      });
    }, candidateListRef);
    return () => ctx.revert();
  }, [agentHasSearched, agentCandidates]);

  useLayoutEffect(() => {
    if (!attachingCoverageId || !attachPanelRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      animateHeightReveal(attachPanelRef.current, 0.36);
    }, attachPanelRef);
    return () => ctx.revert();
  }, [attachingCoverageId]);

  useLayoutEffect(() => {
    if (!libraryListRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      animateStaggerItems(libraryListRef.current, ".v2-policy-group", {
        y: 20,
        scale: 0.98,
        stagger: 0.06,
        duration: 0.42,
      });
    }, libraryListRef);
    return () => ctx.revert();
  }, [selectedInsurer, isDemoMode, policies.length]);

  const insurers = useMemo(
    () => Array.from(new Set(policies.map((p) => p.insurerName))),
    [policies],
  );

  const filteredPolicies = useMemo(
    () =>
      selectedInsurer === "all"
        ? policies
        : policies.filter((p) => p.insurerName === selectedInsurer),
    [policies, selectedInsurer],
  );

  const toggleTerritory = (code: TerritoryCode) => {
    setSelectedTerritories((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const handleSimulateOcrPolicy = () => {
    if (isDemoMode) return;
    setInsurerName("富邦人壽");
    setDisplayName("住院醫療實支實付附約（OCR 擷取草稿）");
    setPolicyMasked("****4092");
    setEffectiveDate("2024-06-15");
    setSumInsuredLabel("計畫二 · 雜費限額 12 萬");
    setSelectedTerritories(["hospitalization", "surgery", "actual_expense"]);
    setAgentHasSearched(false);
    setSelectedCandidate(null);
    setOcrFeedback(
      "已完成一次性 OCR 擷取並即刻丟棄原圖（已自動略過姓名、身分證與完整保單號）。請核對欄位後可直接使用下方 Agent 查找條款版本。",
    );
  };

  const handleRunAgentLookup = () => {
    const results = lookupPublicClauseCandidates(
      insurerName,
      displayName,
      effectiveDate,
      clauseSourceValue,
    );
    setAgentCandidates(results);
    setAgentHasSearched(true);
    setSelectedCandidate(results[0]?.candidate ?? null);
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingPolicy) return;
    if (!insurerName.trim() || !displayName.trim()) return;
    setIsSubmittingPolicy(true);
    try {
      const effectiveSourceType =
        clauseSourceType === "agent_lookup"
          ? selectedCandidate
            ? "agent_lookup"
            : null
          : clauseSourceType === "official_url" ||
              clauseSourceType === "pdf_upload"
            ? clauseSourceValue.trim()
              ? clauseSourceType
              : null
            : null;
      const saved = await addPersonalPolicy({
        insurerName,
        policyNumberMasked: policyMasked,
        effectiveDate,
        contractStatus,
        role,
        displayName,
        territories: selectedTerritories,
        sumInsuredLabel,
        benefitFocus: `${displayName.trim()}（個人建檔）`,
        clauseSourceType: effectiveSourceType,
        clauseSourceValue,
        selectedPublicCandidate: selectedCandidate,
      });
      if (!saved) return;
      setInsurerName("");
      setDisplayName("");
      setPolicyMasked("");
      setSumInsuredLabel("");
      setClauseSourceValue("");
      setOcrFeedback(null);
      setAgentHasSearched(false);
      setAgentCandidates([]);
      setSelectedCandidate(null);
      setShowAddDrawer(false);
    } finally {
      setIsSubmittingPolicy(false);
    }
  };

  const openAttachForCoverage = (cov: CoverageV2Item) => {
    if (attachingCoverageId === cov.id) {
      setAttachingCoverageId(null);
      return;
    }
    setAttachingCoverageId(cov.id);
    setAttachSourceType("agent_lookup");
    setAttachInputValue("");
    const results = lookupPublicClauseCandidates(
      cov.insurerName,
      cov.displayName,
      cov.effectiveDate,
      "",
    );
    setAttachCandidates(results);
    setAttachHasSearched(true);
    setAttachSelectedCandidate(results[0]?.candidate ?? null);
  };

  const handleRunInlineLookup = (cov: CoverageV2Item) => {
    const results = lookupPublicClauseCandidates(
      cov.insurerName,
      cov.displayName,
      cov.effectiveDate,
      attachInputValue,
    );
    setAttachCandidates(results);
    setAttachHasSearched(true);
    setAttachSelectedCandidate(results[0]?.candidate ?? null);
  };

  const handleConfirmAttach = (covId: string) => {
    if (attachSourceType === "agent_lookup" && !attachSelectedCandidate) {
      return;
    }
    if (
      (attachSourceType === "official_url" ||
        attachSourceType === "pdf_upload") &&
      !attachInputValue.trim()
    ) {
      return;
    }
    attachClauseToCoverage(covId, {
      sourceType: attachSourceType,
      sourceValue: attachInputValue.trim(),
      selectedCandidate: attachSelectedCandidate,
    });
    setAttachingCoverageId(null);
    setAttachSelectedCandidate(null);
  };

  return (
    <AppShell>
      <div className="v2-page">
        <section className="v2-subbar" aria-label="保單與條款庫工具列">
          <div className="v2-chip-row" role="group" aria-label="依保險公司篩選">
            <button
              type="button"
              className={`v2-chip ${selectedInsurer === "all" ? "is-active" : ""}`}
              aria-pressed={selectedInsurer === "all"}
              onClick={() => setSelectedInsurer("all")}
            >
              全部保單（{policies.length}）
            </button>
            {insurers.map((name) => (
              <button
                key={name}
                type="button"
                className={`v2-chip ${selectedInsurer === name ? "is-active" : ""}`}
                aria-pressed={selectedInsurer === name}
                onClick={() => setSelectedInsurer(name)}
              >
                {name}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="v2-btn v2-btn--primary"
            aria-expanded={showAddDrawer}
            onClick={() => setShowAddDrawer((v) => !v)}
          >
            <PlusIcon size={15} />
            <span>{showAddDrawer ? "收合新增保單" : "新增保單與條款"}</span>
          </button>
        </section>

        {showAddDrawer && (
          <section
            ref={addDrawerRef}
            className="v2-pane v2-add-panel"
            aria-label="新增保單表單"
          >
            <div className="v2-pane-header">
              <h2 className="v2-pane-title">新增保單契約與條款來源</h2>
              <div
                className="v2-stage-switch"
                role="group"
                aria-label="建檔方式切換"
              >
                <button
                  type="button"
                  className={`v2-seg-btn ${inputMode === "ocr" ? "is-active" : ""}`}
                  aria-pressed={inputMode === "ocr"}
                  onClick={() => setInputMode("ocr")}
                >
                  拍照一次性 OCR（不留原圖）
                </button>
                <button
                  type="button"
                  className={`v2-seg-btn ${inputMode === "manual" ? "is-active" : ""}`}
                  aria-pressed={inputMode === "manual"}
                  onClick={() => setInputMode("manual")}
                >
                  手動輸入（不拍照）
                </button>
              </div>
            </div>

            {inputMode === "ocr" && (
              <div className="v2-ocr-box">
                <p className="v2-privacy-note">
                  拍照僅在安全邊界內做一次性 OCR
                  擷取欄位（自動略過姓名、身分證與完整保單號），辨識完即刻丟棄原圖、絕不保存任何保單圖片。
                </p>
                {isDemoMode ? (
                  <p className="v2-note-callout">
                    隔離合成範例模式不開放真實檔案
                    OCR，請先於右上角切換至「個人空間」或改用手動輸入。
                  </p>
                ) : (
                  <button
                    type="button"
                    className="v2-btn v2-btn--secondary"
                    onClick={handleSimulateOcrPolicy}
                  >
                    <CameraIcon size={16} />
                    <span>模擬拍照一次性 OCR 填入表單</span>
                  </button>
                )}
                {ocrFeedback && (
                  <p className="v2-note-callout" role="status">
                    {ocrFeedback}
                  </p>
                )}
              </div>
            )}

            <form className="v2-policy-form" onSubmit={handleCreatePolicy}>
              <div className="v2-inline-fields">
                <div className="v2-field-group">
                  <label className="v2-field-label" htmlFor="pol-insurer">
                    保險公司
                  </label>
                  <input
                    id="pol-insurer"
                    type="text"
                    required
                    className="v2-input"
                    value={insurerName}
                    onChange={(e) => {
                      setInsurerName(e.target.value);
                      setAgentHasSearched(false);
                      setAgentCandidates([]);
                      setSelectedCandidate(null);
                    }}
                    placeholder="例如：台灣人壽、全球人壽、國泰人壽、富邦人壽"
                  />
                </div>
                <div className="v2-field-group">
                  <label className="v2-field-label" htmlFor="pol-name">
                    主約／附約名稱
                  </label>
                  <input
                    id="pol-name"
                    type="text"
                    required
                    className="v2-input"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      setAgentHasSearched(false);
                      setAgentCandidates([]);
                      setSelectedCandidate(null);
                    }}
                    placeholder="例如：新住院醫療附約 HNRB"
                  />
                </div>
              </div>

              <div className="v2-inline-fields">
                <div className="v2-field-group">
                  <label className="v2-field-label" htmlFor="pol-date">
                    生效日期
                  </label>
                  <input
                    id="pol-date"
                    type="date"
                    className="v2-input"
                    value={effectiveDate}
                    onChange={(e) => {
                      setEffectiveDate(e.target.value);
                      setAgentHasSearched(false);
                      setAgentCandidates([]);
                      setSelectedCandidate(null);
                    }}
                  />
                </div>
                <div className="v2-field-group">
                  <label className="v2-field-label" htmlFor="pol-status">
                    契約效力狀態
                  </label>
                  <select
                    id="pol-status"
                    className="v2-select"
                    value={contractStatus}
                    onChange={(e) =>
                      setContractStatus(e.target.value as ContractStatus)
                    }
                  >
                    <option value="active">有效</option>
                    <option value="lapsed">停效</option>
                    <option value="terminated">已終止</option>
                  </select>
                </div>
                <div className="v2-field-group">
                  <label className="v2-field-label" htmlFor="pol-role">
                    主附約類型
                  </label>
                  <select
                    id="pol-role"
                    className="v2-select"
                    value={role}
                    onChange={(e) =>
                      setRole(e.target.value as "main" | "rider")
                    }
                  >
                    <option value="main">主約</option>
                    <option value="rider">附約</option>
                  </select>
                </div>
              </div>

              <div className="v2-field-group">
                <span className="v2-field-label">歸屬保障領域（可多選）</span>
                <div className="v2-chip-row">
                  {COVERAGE_TERRITORIES.map((t) => {
                    const active = selectedTerritories.includes(t.code);
                    return (
                      <button
                        key={t.code}
                        type="button"
                        aria-pressed={active}
                        className={`v2-chip ${active ? "is-active" : ""}`}
                        onClick={() => toggleTerritory(t.code)}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="v2-field-group">
                <span className="v2-field-label">
                  條款來源（三擇一，可稍後補上）
                </span>
                <div className="v2-option-row">
                  {(
                    [
                      {
                        id: "agent_lookup",
                        label: "請 Agent 協助查找版本",
                      },
                      { id: "official_url", label: "貼上官方條款網址" },
                      {
                        id: "pdf_upload",
                        label: "自行上傳條款 PDF（個人私有）",
                      },
                    ] as const
                  ).map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      aria-pressed={clauseSourceType === src.id}
                      className={`v2-choice-btn ${clauseSourceType === src.id ? "is-selected" : ""}`}
                      onClick={() =>
                        setClauseSourceType((prev) =>
                          prev === src.id ? null : src.id,
                        )
                      }
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                {clauseSourceType === "agent_lookup" && (
                  <div className="v2-agent-lookup-box">
                    <p className="v2-privacy-note">
                      僅以「保險公司＋險種名稱＋生效年份」比對公開條款目錄，不傳送個人姓名或保單號。
                    </p>
                    <div className="v2-agent-query-row">
                      <input
                        type="text"
                        className="v2-input"
                        value={clauseSourceValue}
                        onChange={(e) => setClauseSourceValue(e.target.value)}
                        placeholder="選填：核准文號或險種代碼（例如 HNRB、CV1、109）"
                        aria-label="選填核准文號或險種代碼"
                      />
                      <button
                        type="button"
                        className="v2-btn v2-btn--secondary"
                        disabled={!insurerName.trim() && !displayName.trim()}
                        onClick={handleRunAgentLookup}
                      >
                        <SearchIcon size={15} />
                        <span>開始查找公開條款版本</span>
                      </button>
                    </div>

                    {agentHasSearched && agentCandidates.length === 0 && (
                      <div className="v2-empty-panel">
                        <p className="v2-empty-notice">
                          公開目錄中找不到「{insurerName || "未填"} ·{" "}
                          {displayName || "未填"}
                          」的對應版本，系統不會自動猜測。
                        </p>
                        <div className="v2-empty-actions">
                          <button
                            type="button"
                            className="v2-btn v2-btn--secondary"
                            onClick={() => setClauseSourceType("official_url")}
                          >
                            改貼官方條款網址
                          </button>
                          <button
                            type="button"
                            className="v2-btn v2-btn--ghost"
                            onClick={() => setClauseSourceType("pdf_upload")}
                          >
                            改為自行上傳 PDF
                          </button>
                        </div>
                      </div>
                    )}

                    {agentHasSearched && agentCandidates.length > 0 && (
                      <div
                        ref={candidateListRef}
                        className="v2-candidate-list"
                        role="region"
                        aria-label="Agent 查找到的公開條款候選版本"
                      >
                        {agentCandidates.map(
                          ({ candidate, fitsEffectiveDate }) => {
                            const isPicked =
                              selectedCandidate?.id === candidate.id;
                            return (
                              <div
                                key={candidate.id}
                                className={`v2-candidate-card ${isPicked ? "is-picked" : ""}`}
                              >
                                <div className="v2-candidate-top">
                                  <div>
                                    <strong>{candidate.versionLabel}</strong>
                                    <span className="v2-candidate-window">
                                      {candidate.effectiveWindow}
                                    </span>
                                    {fitsEffectiveDate && (
                                      <span className="v2-fit-pill">
                                        最接近生效日
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    className={`v2-btn ${isPicked ? "v2-btn--primary" : "v2-btn--ghost"}`}
                                    aria-pressed={isPicked}
                                    onClick={() =>
                                      setSelectedCandidate(candidate)
                                    }
                                  >
                                    {isPicked ? (
                                      <>
                                        <CheckIcon size={14} />
                                        <span>已選定此版本</span>
                                      </>
                                    ) : (
                                      <span>採用此版本</span>
                                    )}
                                  </button>
                                </div>
                                <p className="v2-candidate-meta">
                                  {candidate.approvalDocNo} ·{" "}
                                  {candidate.summaryNote}
                                </p>
                                <a
                                  href={candidate.officialClauseUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="v2-inline-link"
                                >
                                  <span>預覽官方公開條款</span>
                                  <ExternalLinkIcon size={13} />
                                </a>
                              </div>
                            );
                          },
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(clauseSourceType === "official_url" ||
                  clauseSourceType === "pdf_upload") && (
                  <input
                    type="text"
                    className="v2-input"
                    value={clauseSourceValue}
                    onChange={(e) => setClauseSourceValue(e.target.value)}
                    aria-label={
                      clauseSourceType === "official_url"
                        ? "官方條款網址"
                        : "本地條款 PDF 檔名或路徑"
                    }
                    placeholder={
                      clauseSourceType === "official_url"
                        ? "https://..."
                        : "輸入本地 PDF 檔名或路徑（僅供本機索引）"
                    }
                  />
                )}
              </div>

              <div className="v2-form-actions">
                <button
                  type="submit"
                  className="v2-btn v2-btn--primary"
                  disabled={isSubmittingPolicy}
                >
                  {isSubmittingPolicy ? "儲存中..." : "確認並存入個人空間"}
                </button>
                <button
                  type="button"
                  className="v2-btn v2-btn--ghost"
                  onClick={() => setShowAddDrawer(false)}
                >
                  取消
                </button>
              </div>
            </form>
          </section>
        )}

        <main className="v2-pane" aria-label="保單與條款庫清單">
          <div className="v2-pane-header">
            <h1 className="v2-pane-title">保單與條款庫</h1>
            <span className="v2-pane-sub">
              {isDemoMode ? "顯示隔離合成範例保單" : "顯示個人空間保單"}
            </span>
          </div>

          {filteredPolicies.length === 0 ? (
            <div className="v2-empty-panel">
              <p className="v2-empty-notice">
                個人空間尚未建立保單。點擊右上方「新增保單與條款」即可用一次性
                OCR 或手動輸入建檔。
              </p>
            </div>
          ) : (
            <div ref={libraryListRef} className="v2-library-list">
              {filteredPolicies.map((policy) => (
                <section key={policy.id} className="v2-policy-group">
                  <div className="v2-policy-group-head">
                    <div className="v2-policy-group-title">
                      <h2>{policy.insurerName}</h2>
                      <span className="v2-mono-meta">
                        {policy.policyNumberMasked}
                      </span>
                      <span className="v2-mono-meta">
                        生效 {policy.effectiveDate}
                      </span>
                    </div>
                    <ContractStatusBadge status={policy.status} />
                  </div>

                  <ul className="v2-library-rows">
                    {policy.coverages.map((cov) => {
                      const isAttaching = attachingCoverageId === cov.id;
                      return (
                        <li key={cov.id} className="v2-library-row-wrap">
                          <div className="v2-library-row">
                            <div className="v2-library-row-main">
                              <div className="v2-policy-title-line">
                                <span className="v2-role-tag">
                                  {cov.role === "main" ? "主約" : "附約"}
                                </span>
                                <span className="v2-policy-name">
                                  {cov.displayName}
                                </span>
                                {cov.clauseVisibility === "private_upload" && (
                                  <span className="v2-private-tag">
                                    個人私有
                                  </span>
                                )}
                              </div>
                              <div className="v2-badge-row">
                                <ContractStatusBadge
                                  status={cov.contractStatus}
                                />
                                <ClauseReadinessBadge
                                  status={cov.clauseReadiness}
                                />
                                <span className="v2-sum-label">
                                  {cov.sumInsuredLabel}
                                </span>
                              </div>
                              {cov.scanWarningNote && (
                                <p className="v2-note-callout">
                                  {cov.scanWarningNote}
                                </p>
                              )}
                              {cov.endorsementNote && (
                                <p className="v2-note-callout">
                                  批註提醒：{cov.endorsementNote}
                                </p>
                              )}
                            </div>

                            <div className="v2-library-row-actions">
                              {cov.pdfSourceUrl && (
                                <a
                                  href={cov.pdfSourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="v2-inline-link"
                                >
                                  <FileTextIcon size={14} />
                                  <span>原始 PDF</span>
                                  <ExternalLinkIcon size={13} />
                                </a>
                              )}
                              {cov.officialClauseUrl && (
                                <a
                                  href={cov.officialClauseUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="v2-inline-link"
                                >
                                  <span>官方網址</span>
                                  <ExternalLinkIcon size={13} />
                                </a>
                              )}
                              {cov.clauseReadiness === "missing" && (
                                <button
                                  type="button"
                                  className="v2-btn v2-btn--secondary"
                                  aria-expanded={isAttaching}
                                  onClick={() => openAttachForCoverage(cov)}
                                >
                                  <SearchIcon size={14} />
                                  <span>
                                    {isAttaching
                                      ? "收合補齊條款"
                                      : "補上條款／Agent 查找"}
                                  </span>
                                </button>
                              )}
                              {cov.clauseReadiness === "draft" && (
                                <button
                                  type="button"
                                  className="v2-btn v2-btn--secondary"
                                  onClick={() =>
                                    markCoverageClauseReady(cov.id)
                                  }
                                >
                                  <CheckIcon size={14} />
                                  <span>確認條款無誤</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {isAttaching && (
                            <div
                              ref={attachPanelRef}
                              className="v2-attach-panel"
                              role="region"
                              aria-label={`${cov.displayName} 補上條款來源`}
                            >
                              <div className="v2-option-row">
                                {(
                                  [
                                    {
                                      id: "agent_lookup",
                                      label: "請 Agent 協助查找版本",
                                    },
                                    {
                                      id: "official_url",
                                      label: "貼上官方條款網址",
                                    },
                                    {
                                      id: "pdf_upload",
                                      label: "自行上傳 PDF（個人私有）",
                                    },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    aria-pressed={attachSourceType === opt.id}
                                    className={`v2-choice-btn ${attachSourceType === opt.id ? "is-selected" : ""}`}
                                    onClick={() => setAttachSourceType(opt.id)}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>

                              {attachSourceType === "agent_lookup" ? (
                                <div className="v2-agent-lookup-box">
                                  <div className="v2-agent-query-row">
                                    <input
                                      type="text"
                                      className="v2-input"
                                      value={attachInputValue}
                                      onChange={(e) =>
                                        setAttachInputValue(e.target.value)
                                      }
                                      aria-label="補齊條款之核准文號或年度提示"
                                      placeholder="選填：輸入核准文號或年度縮小範圍"
                                    />
                                    <button
                                      type="button"
                                      className="v2-btn v2-btn--ghost"
                                      onClick={() => handleRunInlineLookup(cov)}
                                    >
                                      重新比對
                                    </button>
                                  </div>

                                  {attachHasSearched &&
                                    attachCandidates.length === 0 && (
                                      <p className="v2-empty-notice">
                                        公開目錄查無對應版本，請改貼官方網址或自行上傳
                                        PDF。
                                      </p>
                                    )}

                                  {attachCandidates.length > 0 && (
                                    <div className="v2-candidate-list">
                                      {attachCandidates.map(
                                        ({ candidate, fitsEffectiveDate }) => {
                                          const picked =
                                            attachSelectedCandidate?.id ===
                                            candidate.id;
                                          return (
                                            <div
                                              key={candidate.id}
                                              className={`v2-candidate-card ${picked ? "is-picked" : ""}`}
                                            >
                                              <div className="v2-candidate-top">
                                                <div>
                                                  <strong>
                                                    {candidate.versionLabel}
                                                  </strong>
                                                  <span className="v2-candidate-window">
                                                    {candidate.effectiveWindow}
                                                  </span>
                                                  {fitsEffectiveDate && (
                                                    <span className="v2-fit-pill">
                                                      最接近生效日
                                                    </span>
                                                  )}
                                                </div>
                                                <button
                                                  type="button"
                                                  className={`v2-btn ${picked ? "v2-btn--primary" : "v2-btn--ghost"}`}
                                                  onClick={() =>
                                                    setAttachSelectedCandidate(
                                                      candidate,
                                                    )
                                                  }
                                                >
                                                  {picked
                                                    ? "已選定"
                                                    : "選擇此版"}
                                                </button>
                                              </div>
                                              <p className="v2-candidate-meta">
                                                {candidate.approvalDocNo} ·{" "}
                                                {candidate.summaryNote}
                                              </p>
                                            </div>
                                          );
                                        },
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  className="v2-input"
                                  value={attachInputValue}
                                  onChange={(e) =>
                                    setAttachInputValue(e.target.value)
                                  }
                                  aria-label={
                                    attachSourceType === "official_url"
                                      ? "補齊官方條款網址"
                                      : "補齊本地 PDF 檔名或路徑"
                                  }
                                  placeholder={
                                    attachSourceType === "official_url"
                                      ? "https://..."
                                      : "輸入本地 PDF 檔名或路徑"
                                  }
                                />
                              )}

                              <div className="v2-form-actions">
                                <button
                                  type="button"
                                  className="v2-btn v2-btn--primary"
                                  disabled={
                                    attachSourceType === "agent_lookup"
                                      ? !attachSelectedCandidate
                                      : !attachInputValue.trim()
                                  }
                                  onClick={() => handleConfirmAttach(cov.id)}
                                >
                                  掛載條款（存為草稿待核對）
                                </button>
                                <button
                                  type="button"
                                  className="v2-btn v2-btn--ghost"
                                  onClick={() => setAttachingCoverageId(null)}
                                >
                                  取消
                                </button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </main>
      </div>
    </AppShell>
  );
}
