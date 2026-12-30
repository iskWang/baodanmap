import { useNavigate } from "@tanstack/react-router";
import gsap from "gsap";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../components/AppShell";
import {
  ArrowRightIcon,
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  FileTextIcon,
  InfoIcon,
  PlusIcon,
} from "../components/Icons";
import {
  ClauseReadinessBadge,
  ContractStatusBadge,
} from "../components/StatusBadges";
import {
  BODY_SYSTEM_OPTIONS,
  CARE_SETTING_OPTIONS,
  CLAUSE_PREVIEW_NOTICE,
  COMPARISON_BOUNDARY_NOTICE,
  LAYER2_QUESTIONS,
  STATIC_GENERAL_CHECKLIST,
  filterExcerptsForGuidedContext,
  type BodySystemCode,
  type CareSettingV2,
  type GuidedCause,
} from "../data/v2WorkspaceData";
import {
  animateHeightReveal,
  animatePulse,
  animateSlidingIndicator,
  animateStaggerItems,
  type IndicatorRect,
} from "../lib/motion";
import { useV2Workspace } from "../state/v2WorkspaceState";

export const MAX_VISIBLE_EVENT_TABS = 4;

export function EventsPage() {
  const navigate = useNavigate();
  const {
    isDemoMode,
    isAuthenticatedOnline,
    noteSaveState,
    coverages,
    events,
    activeEventId,
    setActiveEventId,
    startEventFromKeyword,
    updateEventGuided,
    setEventStage,
    addClinicalFact,
    toggleReviewedClause,
    updateEventMemo,
  } = useV2Workspace();

  const [mobileCompareTab, setMobileCompareTab] = useState<
    "clinical" | "clauses"
  >("clinical");
  const [show227Tooltip, setShow227Tooltip] = useState(false);
  const [showAddFactForm, setShowAddFactForm] = useState(false);
  const [factSummary, setFactSummary] = useState("");
  const [factRocDate, setFactRocDate] = useState("民國 115 年 12 月 29 日");
  const [factSourceRef, setFactSourceRef] = useState("診斷證明書第 1 頁");
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [memoSavedHint, setMemoSavedHint] = useState(false);
  const [expandedReviewedIds, setExpandedReviewedIds] = useState<
    readonly string[]
  >([]);
  const stageBodyRef = useRef<HTMLElement | null>(null);
  const layer2Ref = useRef<HTMLDivElement | null>(null);
  const stageSwitchRef = useRef<HTMLDivElement | null>(null);
  const stageIndicatorRef = useRef<HTMLSpanElement | null>(null);
  const lastStageRectRef = useRef<IndicatorRect | null>(null);
  const [hasStageIndicator, setHasStageIndicator] = useState(false);
  const tooltip227Ref = useRef<HTMLDivElement | null>(null);
  const addFactFormRef = useRef<HTMLFormElement | null>(null);

  const activeEvent = useMemo(
    () => events.find((e) => e.id === activeEventId) ?? events[0] ?? null,
    [events, activeEventId],
  );

  // Cap visible tabs to MAX_VISIBLE_EVENT_TABS so adding events never stretches downward endlessly
  const visibleEventTabs = useMemo(() => {
    if (events.length <= MAX_VISIBLE_EVENT_TABS) {
      return events;
    }
    const top = events.slice(0, MAX_VISIBLE_EVENT_TABS);
    if (activeEvent && !top.some((e) => e.id === activeEvent.id)) {
      return [activeEvent, ...events.slice(0, MAX_VISIBLE_EVENT_TABS - 1)];
    }
    return top;
  }, [events, activeEvent]);

  const hiddenEventCount = Math.max(0, events.length - visibleEventTabs.length);

  const activeLayer2 = useMemo(() => {
    if (!activeEvent) return [];
    return LAYER2_QUESTIONS.filter((q) => q.matches(activeEvent.guided));
  }, [activeEvent]);

  // Sliding GSAP pill for Stage A <-> Stage B switch
  useLayoutEffect(() => {
    const switcher = stageSwitchRef.current;
    const indicator = stageIndicatorRef.current;
    if (!switcher || !indicator || !activeEvent) return;
    const activeBtn = switcher.querySelector<HTMLElement>(".is-active");
    if (!activeBtn) return;
    const ctx = gsap.context(() => {
      const nextRect = animateSlidingIndicator(
        indicator,
        activeBtn,
        lastStageRectRef.current,
        (settledRect) => {
          lastStageRectRef.current = settledRect;
        },
      );
      if (nextRect) {
        setHasStageIndicator(true);
      }
    }, stageSwitchRef);
    return () => ctx.revert();
  }, [activeEvent?.id, activeEvent?.stage]);

  // Keep Stage A <-> Stage B indicator aligned across viewport resizes and layout wraps
  useEffect(() => {
    const switcher = stageSwitchRef.current;
    const indicator = stageIndicatorRef.current;
    if (!switcher || !indicator) return;

    const syncStageIndicatorNow = () => {
      const activeBtn = switcher.querySelector<HTMLElement>(".is-active");
      if (!activeBtn) return;
      const rect = animateSlidingIndicator(indicator, activeBtn, null);
      if (rect) {
        lastStageRectRef.current = rect;
      }
    };

    window.addEventListener("resize", syncStageIndicatorNow);
    let lastSwitcherWidth = switcher.clientWidth;
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const nextWidth = switcher.clientWidth;
            if (nextWidth === lastSwitcherWidth) return;
            lastSwitcherWidth = nextWidth;
            syncStageIndicatorNow();
          })
        : null;
    observer?.observe(switcher);
    return () => {
      window.removeEventListener("resize", syncStageIndicatorNow);
      observer?.disconnect();
    };
  }, [activeEvent?.id]);

  // Crisp GSAP transition when switching active event or Stage A <-> Stage B
  useLayoutEffect(() => {
    if (!stageBodyRef.current) return;
    const ctx = gsap.context(() => {
      animateStaggerItems(stageBodyRef.current, ".v2-pane", {
        y: 24,
        scale: 0.99,
        stagger: 0.1,
        duration: 0.48,
      });
    }, stageBodyRef);
    return () => ctx.revert();
  }, [activeEvent?.id, activeEvent?.stage]);

  // Staggered reveal when Layer 2 dynamic questions update
  const layer2Key = activeLayer2.map((q) => q.id).join(",");
  useLayoutEffect(() => {
    if (!layer2Ref.current || !layer2Key) return;
    const ctx = gsap.context(() => {
      animateStaggerItems(layer2Ref.current, ".v2-layer2-card", {
        y: 20,
        scale: 0.96,
        stagger: 0.07,
        duration: 0.42,
        ease: "back.out(1.3)",
      });
    }, layer2Ref);
    return () => ctx.revert();
  }, [layer2Key]);

  // Smooth height reveal for 2-2-6 vs 2-2-7 tooltip
  useLayoutEffect(() => {
    if (!show227Tooltip || !tooltip227Ref.current) {
      return;
    }
    const ctx = gsap.context(() => {
      animateHeightReveal(tooltip227Ref.current, 0.32);
    }, tooltip227Ref);
    return () => ctx.revert();
  }, [show227Tooltip]);

  // Smooth height reveal for Add Clinical Fact form
  useLayoutEffect(() => {
    if (!showAddFactForm || !addFactFormRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      animateHeightReveal(addFactFormRef.current, 0.34);
    }, addFactFormRef);
    return () => ctx.revert();
  }, [showAddFactForm]);

  const matchedClauseGroups = useMemo(() => {
    if (!activeEvent) return [];
    return filterExcerptsForGuidedContext(coverages, activeEvent.guided);
  }, [coverages, activeEvent]);

  const dynamicChecklist = useMemo(() => {
    const extra = activeLayer2.flatMap((q) => q.checklistDocs);
    return Array.from(new Set([...extra, ...STATIC_GENERAL_CHECKLIST]));
  }, [activeLayer2]);

  const toggleBodySystem = (code: BodySystemCode) => {
    if (!activeEvent) return;
    const current = activeEvent.guided.bodySystems;
    const exists = current.includes(code);
    const next = exists
      ? current.filter((c) => c !== code)
      : [...current, code];
    updateEventGuided(activeEvent.id, {
      bodySystems: next.length > 0 ? next : [code],
    });
  };

  const toggleCareSetting = (code: CareSettingV2) => {
    if (!activeEvent) return;
    const current = activeEvent.guided.careSettings;
    if (code === "unsure") {
      updateEventGuided(activeEvent.id, { careSettings: ["unsure"] });
      return;
    }
    const withoutUnsure = current.filter((c) => c !== "unsure");
    const exists = withoutUnsure.includes(code);
    const next = exists
      ? withoutUnsure.filter((c) => c !== code)
      : [...withoutUnsure, code];
    updateEventGuided(activeEvent.id, {
      careSettings: next.length > 0 ? next : ["unsure"],
    });
  };

  const toggleReviewedExpanded = (clauseId: string) => {
    const willExpand = !expandedReviewedIds.includes(clauseId);
    setExpandedReviewedIds((prev) =>
      prev.includes(clauseId)
        ? prev.filter((id) => id !== clauseId)
        : [...prev, clauseId],
    );
    if (willExpand && stageBodyRef.current) {
      requestAnimationFrame(() => {
        const card = stageBodyRef.current?.querySelector<HTMLElement>(
          `[data-clause-id="${clauseId}"]`,
        );
        if (card) animatePulse(card);
      });
    }
  };

  const handleToggleReviewed = (
    eventId: string,
    clauseId: string,
    coverageId?: string,
  ) => {
    const checkKey =
      isAuthenticatedOnline && coverageId ? coverageId : clauseId;
    const wasReviewed = activeEvent?.reviewedClauseIds.includes(checkKey);
    toggleReviewedClause(eventId, clauseId, coverageId);
    if (!wasReviewed) {
      setExpandedReviewedIds((prev) => prev.filter((id) => id !== clauseId));
    }
    if (stageBodyRef.current) {
      requestAnimationFrame(() => {
        const card = stageBodyRef.current?.querySelector<HTMLElement>(
          `[data-clause-id="${clauseId}"]`,
        );
        if (card) {
          animatePulse(card);
        }
      });
    }
  };

  const handleSimulateOcrFact = () => {
    if (!activeEvent || isDemoMode) return;
    setFactSummary(
      "門診手術摘錄（已自動略過姓名、身分證與病歷號，原圖已即時丟棄）",
    );
    setFactRocDate("民國 115 年 12 月 29 日");
    setFactSourceRef("診斷證明書第 1 頁（一次性 OCR）");
    setOcrNotice("已完成一次性 OCR 擷取並丟棄原圖；請核對下方文字後點選存檔。");
    setShowAddFactForm(true);
  };

  const handleSaveFact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEvent || !factSummary.trim()) return;
    addClinicalFact(activeEvent.id, {
      categoryLabel: "診斷／處置重點",
      rawRocDate: factRocDate.trim() || "未註明日期",
      isoDate: new Date().toISOString().slice(0, 10),
      summary: factSummary.trim(),
      sourceRef: factSourceRef.trim() || "手動輸入",
    });
    setFactSummary("");
    setOcrNotice(null);
    setShowAddFactForm(false);
  };

  return (
    <AppShell>
      <div className="v2-page">
        <section className="v2-subbar" aria-label="就醫事件選擇與階段切換">
          <div className="v2-event-tabs">
            <div
              className="v2-event-tabs"
              role="tablist"
              aria-label="最近就醫事件（最多顯示 4 筆）"
            >
              {visibleEventTabs.map((ev) => {
                const isCurrent = activeEvent?.id === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    className={`v2-event-tab ${isCurrent ? "is-active" : ""}`}
                    onClick={() => setActiveEventId(ev.id)}
                  >
                    <span className="v2-event-tab-label">{ev.title}</span>
                    <span
                      className={`v2-stage-dot v2-stage-dot--${ev.stage}`}
                    />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="v2-btn v2-btn--ghost"
              onClick={() =>
                startEventFromKeyword(`新就醫事件 #${events.length + 1}`)
              }
            >
              <PlusIcon size={15} />
              <span>新增事件</span>
            </button>
            {events.length > 0 && (
              <button
                type="button"
                className={
                  hiddenEventCount > 0
                    ? "v2-btn v2-btn--secondary"
                    : "v2-text-btn"
                }
                onClick={() => void navigate({ to: "/events/all" })}
              >
                <span>
                  {hiddenEventCount > 0
                    ? `檢視全部事件（共 ${events.length} 筆）`
                    : `全部事件表（${events.length}）`}
                </span>
                <ArrowRightIcon size={14} />
              </button>
            )}
          </div>

          {activeEvent && (
            <div
              ref={stageSwitchRef}
              className={`v2-stage-switch ${hasStageIndicator ? "has-indicator" : ""}`}
              role="group"
              aria-label="事件階段切換"
            >
              <span
                ref={stageIndicatorRef}
                className="v2-seg-indicator"
                aria-hidden="true"
              />
              <button
                type="button"
                className={`v2-seg-btn ${activeEvent.stage === "guiding" ? "is-active" : ""}`}
                aria-pressed={activeEvent.stage === "guiding"}
                onClick={() => setEventStage(activeEvent.id, "guiding")}
              >
                階段 A：兩層引導釐清
              </button>
              <button
                type="button"
                className={`v2-seg-btn ${activeEvent.stage === "comparing" ? "is-active" : ""}`}
                aria-pressed={activeEvent.stage === "comparing"}
                onClick={() => setEventStage(activeEvent.id, "comparing")}
              >
                階段 B：就醫後純並排對照
              </button>
            </div>
          )}
        </section>

        {!activeEvent ? (
          <main className="v2-pane">
            <h1 className="v2-pane-title">就醫事件</h1>
            <p className="v2-empty-notice">
              尚未建立就醫事件。您可以先建立事件，透過兩層引導問答縮小適用條文範圍。
            </p>
            <button
              type="button"
              className="v2-btn v2-btn--primary"
              onClick={() => startEventFromKeyword("門診手術查詢")}
            >
              <span>開始新的兩層引導釐清</span>
              <ArrowRightIcon size={15} />
            </button>
          </main>
        ) : activeEvent.stage === "guiding" ? (
          <main ref={stageBodyRef} className="v2-split-desk">
            <section className="v2-pane" aria-label="兩層引導式情境釐清">
              <div className="v2-pane-header">
                <h1 className="v2-pane-title">
                  {activeEvent.title}・情境引導
                </h1>
                <button
                  type="button"
                  className="v2-btn v2-btn--primary"
                  onClick={() => setEventStage(activeEvent.id, "comparing")}
                >
                  <span>已拿到診斷書，進入並排對照</span>
                  <ArrowRightIcon size={15} />
                </button>
              </div>

              <div className="v2-guided-block">
                <h2 className="v2-block-heading">第一層：通用就醫情境</h2>

                <div className="v2-field-group">
                  <label className="v2-field-label" htmlFor="guided-keyword">
                    病症或處置關鍵字
                  </label>
                  <input
                    id="guided-keyword"
                    type="text"
                    className="v2-input"
                    value={activeEvent.guided.keyword}
                    onChange={(e) =>
                      updateEventGuided(activeEvent.id, {
                        keyword: e.target.value,
                      })
                    }
                    placeholder="例如：青光眼手術、跌倒骨折、門診手術 2-2-7"
                  />
                </div>

                <div className="v2-field-group">
                  <span className="v2-field-label">
                    發生原因（意外須符合外來、突發、非疾病三要件）
                  </span>
                  <div className="v2-option-row">
                    {(
                      [
                        { id: "illness", label: "疾病（非意外）" },
                        { id: "accident", label: "意外事故" },
                        { id: "unsure", label: "不確定" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={activeEvent.guided.cause === opt.id}
                        className={`v2-choice-btn ${activeEvent.guided.cause === opt.id ? "is-selected" : ""}`}
                        onClick={() =>
                          updateEventGuided(activeEvent.id, {
                            cause: opt.id as GuidedCause,
                          })
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="v2-field-group">
                  <div className="v2-label-with-tip">
                    <span className="v2-field-label">
                      身體部位／解剖系統（可複選・對齊保險手術表與失能系統）
                    </span>
                    <span className="v2-multi-count">
                      已選 {activeEvent.guided.bodySystems.length} 項
                    </span>
                  </div>
                  <div
                    className="v2-chip-row"
                    role="group"
                    aria-label="身體部位複選"
                  >
                    {BODY_SYSTEM_OPTIONS.map((opt) => {
                      const selected = activeEvent.guided.bodySystems.includes(
                        opt.code,
                      );
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          aria-pressed={selected}
                          className={`v2-choice-btn ${selected ? "is-selected" : ""}`}
                          onClick={() => toggleBodySystem(opt.code)}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="v2-field-group">
                  <div className="v2-label-with-tip">
                    <span className="v2-field-label">
                      就醫與手術方式（可複選，例如急診後回門診複診）
                    </span>
                    <button
                      type="button"
                      className="v2-tip-trigger"
                      aria-expanded={show227Tooltip}
                      onClick={() => setShow227Tooltip((v) => !v)}
                    >
                      <InfoIcon size={14} />
                      <span>處置 2-2-6 vs. 手術 2-2-7 說明</span>
                    </button>
                  </div>
                  {show227Tooltip && (
                    <div
                      ref={tooltip227Ref}
                      className="v2-tooltip-box"
                      role="note"
                    >
                      健保支付標準中，<strong>2-2-6</strong>{" "}
                      屬治療處置（如部分大腸鏡瘜肉切除、體外震波碎石），
                      <strong>2-2-7</strong> 屬西醫手術，
                      <strong>3-3-4-3</strong>{" "}
                      屬牙科開刀房手術。各家條款涵蓋範圍不同，請以右側條文原文為準。
                    </div>
                  )}
                  <div
                    className="v2-option-grid"
                    role="group"
                    aria-label="就醫與手術方式複選"
                  >
                    {CARE_SETTING_OPTIONS.map((opt) => {
                      const selected = activeEvent.guided.careSettings.includes(
                        opt.code,
                      );
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          aria-pressed={selected}
                          className={`v2-choice-card ${selected ? "is-selected" : ""}`}
                          onClick={() => toggleCareSetting(opt.code)}
                        >
                          <span className="v2-choice-title">{opt.label}</span>
                          <span className="v2-choice-hint">{opt.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="v2-inline-fields">
                  <div className="v2-field-group">
                    <label className="v2-field-label" htmlFor="event-date">
                      發病或就醫日期
                    </label>
                    <input
                      id="event-date"
                      type="date"
                      className="v2-input"
                      value={activeEvent.guided.eventDate}
                      onChange={(e) =>
                        updateEventGuided(activeEvent.id, {
                          eventDate: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="v2-field-group">
                    <label className="v2-field-label" htmlFor="nhi-status">
                      健保身分（非健保部分條款可能折算）
                    </label>
                    <select
                      id="nhi-status"
                      className="v2-select"
                      value={activeEvent.guided.nhiStatus}
                      onChange={(e) =>
                        updateEventGuided(activeEvent.id, {
                          nhiStatus: e.target.value as
                            | "nhi"
                            | "self_pay"
                            | "unsure",
                        })
                      }
                    >
                      <option value="nhi">健保身分就醫</option>
                      <option value="self_pay">非健保自費身分</option>
                      <option value="unsure">不確定</option>
                    </select>
                  </div>
                </div>
              </div>

              {activeLayer2.length > 0 && (
                <div
                  ref={layer2Ref}
                  className="v2-guided-block v2-guided-block--layer2"
                >
                  <h2 className="v2-block-heading">
                    第二層：依情境動態追問之實務要件（{activeLayer2.length} 項）
                  </h2>
                  {activeLayer2.map((q) => {
                    const currentAns =
                      activeEvent.guided.layer2Answers[q.id] ?? "";
                    return (
                      <div key={q.id} className="v2-layer2-card">
                        <div className="v2-layer2-title">{q.triggerLabel}</div>
                        <p className="v2-layer2-q">{q.question}</p>
                        <p className="v2-layer2-hint">{q.hint}</p>
                        <div className="v2-option-row">
                          {q.options.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              aria-pressed={currentAns === opt}
                              className={`v2-choice-btn ${currentAns === opt ? "is-selected" : ""}`}
                              onClick={() =>
                                updateEventGuided(activeEvent.id, {
                                  layer2Answers: { [q.id]: opt },
                                })
                              }
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="v2-pane" aria-label="近似條文原文預覽與應備文件">
              <div className="v2-pane-header">
                <h2 className="v2-pane-title">
                  近似條文原文預覽（{matchedClauseGroups.length} 張保單）
                </h2>
              </div>

              <p className="v2-boundary-callout" role="note">
                {CLAUSE_PREVIEW_NOTICE}
              </p>

              {matchedClauseGroups.length === 0 ? (
                <div className="v2-empty-panel">
                  <p className="v2-empty-notice">
                    尚未建立對應保單條款，下方仍為您整理本情境之通用應備文件清單。
                  </p>
                </div>
              ) : (
                <div className="v2-clause-stack">
                  {matchedClauseGroups.map(({ coverage, excerpts }) => (
                    <article key={coverage.id} className="v2-clause-group">
                      <div className="v2-clause-group-head">
                        <div>
                          <span className="v2-insurer-tag">
                            {coverage.insurerName}
                          </span>
                          <h3 className="v2-clause-cov-name">
                            {coverage.displayName}
                          </h3>
                        </div>
                        <div className="v2-badge-row">
                          <ContractStatusBadge
                            status={coverage.contractStatus}
                          />
                          <ClauseReadinessBadge
                            status={coverage.clauseReadiness}
                          />
                        </div>
                      </div>

                      {coverage.clauseReadiness === "missing" ||
                      excerpts.length === 0 ? (
                        <div className="v2-missing-clause-box">
                          <span>尚未補上條款，無法顯示原文摘錄。</span>
                          <button
                            type="button"
                            className="v2-text-btn"
                            onClick={() => void navigate({ to: "/policies" })}
                          >
                            前往補傳條款
                          </button>
                        </div>
                      ) : (
                        excerpts.map((ex) => (
                          <div key={ex.id} className="v2-excerpt-box">
                            <div className="v2-excerpt-meta">
                              <strong>
                                {ex.sectionNo} · 第 {ex.pageNo} 頁
                              </strong>
                              <span>{ex.topic}</span>
                            </div>
                            <blockquote className="v2-verbatim">
                              {ex.verbatimText}
                            </blockquote>
                            {ex.waitingPeriodNote && (
                              <p className="v2-excerpt-note">
                                等待期提醒：{ex.waitingPeriodNote}
                              </p>
                            )}
                            {ex.exclusionNote && (
                              <p className="v2-excerpt-note">
                                除外提醒：{ex.exclusionNote}
                              </p>
                            )}
                          </div>
                        ))
                      )}

                      <div className="v2-detail-links">
                        {coverage.pdfSourceUrl && (
                          <a
                            href={coverage.pdfSourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="v2-inline-link"
                          >
                            <FileTextIcon size={14} />
                            <span>開啟原始條款 PDF</span>
                            <ExternalLinkIcon size={13} />
                          </a>
                        )}
                        {coverage.officialClauseUrl && (
                          <a
                            href={coverage.officialClauseUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="v2-inline-link"
                          >
                            <span>開啟官方條款網址</span>
                            <ExternalLinkIcon size={13} />
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}

              <div className="v2-checklist-box">
                <h3 className="v2-block-heading">通用應備文件清單</h3>
                <ul className="v2-checklist">
                  {dynamicChecklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </section>
          </main>
        ) : (
          <main ref={stageBodyRef} className="v2-compare-wrap">
            <p className="v2-boundary-callout" role="note">
              {COMPARISON_BOUNDARY_NOTICE}
            </p>

            <div className="v2-mobile-compare-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mobileCompareTab === "clinical"}
                className={`v2-seg-btn ${mobileCompareTab === "clinical" ? "is-active" : ""}`}
                onClick={() => setMobileCompareTab("clinical")}
              >
                就醫重點（{activeEvent.clinicalFacts.length}）
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileCompareTab === "clauses"}
                className={`v2-seg-btn ${mobileCompareTab === "clauses" ? "is-active" : ""}`}
                onClick={() => setMobileCompareTab("clauses")}
              >
                對應條文原文（{matchedClauseGroups.length}）
              </button>
            </div>

            <div className="v2-split-desk">
              <section
                className={`v2-pane ${mobileCompareTab === "clauses" ? "is-mobile-hidden" : ""}`}
                aria-label="去識別化就醫重點"
              >
                <div className="v2-pane-header">
                  <h1 className="v2-pane-title">
                    {activeEvent.title}・去識別化就醫重點
                  </h1>
                  <div className="v2-inline-actions">
                    <button
                      type="button"
                      className="v2-btn v2-btn--secondary"
                      disabled={isDemoMode}
                      title={
                        isDemoMode
                          ? "隔離合成範例模式不開放上傳真實檔案 OCR"
                          : "拍照一次性 OCR 擷取文字後即刻丟棄原圖"
                      }
                      onClick={handleSimulateOcrFact}
                    >
                      <CameraIcon size={15} />
                      <span>一次性 OCR 填表</span>
                    </button>
                    <button
                      type="button"
                      className="v2-btn v2-btn--ghost"
                      onClick={() => setShowAddFactForm((v) => !v)}
                    >
                      <PlusIcon size={15} />
                      <span>手動新增</span>
                    </button>
                  </div>
                </div>

                {isDemoMode && (
                  <p className="v2-privacy-note">
                    目前為隔離合成範例模式，不開放上傳真實診斷書拍照
                    OCR；切換至個人空間即可使用一次性 OCR（辨識後即刻丟棄原圖）。
                  </p>
                )}

                {ocrNotice && (
                  <p className="v2-note-callout" role="status">
                    {ocrNotice}
                  </p>
                )}

                {showAddFactForm && (
                  <form
                    ref={addFactFormRef}
                    className="v2-inline-form"
                    onSubmit={handleSaveFact}
                  >
                    <div className="v2-field-group">
                      <label className="v2-field-label" htmlFor="fact-summary">
                        去識別化診斷或處置重點（不含姓名／病歷號）
                      </label>
                      <input
                        id="fact-summary"
                        type="text"
                        required
                        className="v2-input"
                        value={factSummary}
                        onChange={(e) => setFactSummary(e.target.value)}
                        placeholder="例如：右眼門診小樑切除術（健保 2-2-7）"
                      />
                    </div>
                    <div className="v2-inline-fields">
                      <div className="v2-field-group">
                        <label className="v2-field-label" htmlFor="fact-date">
                          民國年原文日期
                        </label>
                        <input
                          id="fact-date"
                          type="text"
                          className="v2-input"
                          value={factRocDate}
                          onChange={(e) => setFactRocDate(e.target.value)}
                        />
                      </div>
                      <div className="v2-field-group">
                        <label className="v2-field-label" htmlFor="fact-src">
                          文件來源頁碼
                        </label>
                        <input
                          id="fact-src"
                          type="text"
                          className="v2-input"
                          value={factSourceRef}
                          onChange={(e) => setFactSourceRef(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="v2-form-actions">
                      <button type="submit" className="v2-btn v2-btn--primary">
                        確認並存檔
                      </button>
                      <button
                        type="button"
                        className="v2-btn v2-btn--ghost"
                        onClick={() => {
                          setShowAddFactForm(false);
                          setOcrNotice(null);
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </form>
                )}

                <div className="v2-context-summary">
                  <span>
                    關鍵字：<strong>{activeEvent.guided.keyword}</strong>
                  </span>
                  <span>
                    原因：
                    <strong>
                      {activeEvent.guided.cause === "accident"
                        ? "意外"
                        : activeEvent.guided.cause === "illness"
                          ? "疾病"
                          : "不確定"}
                    </strong>
                  </span>
                  <span>
                    日期：<strong>{activeEvent.guided.eventDate}</strong>
                  </span>
                </div>

                {activeEvent.clinicalFacts.length === 0 ? (
                  <p className="v2-empty-notice">
                    尚無已登錄之診斷書／收據重點，可於上方拍照一次性 OCR
                    填入或手動新增。
                  </p>
                ) : (
                  <ul className="v2-fact-list">
                    {activeEvent.clinicalFacts.map((fact) => (
                      <li key={fact.id} className="v2-fact-item">
                        <div className="v2-fact-top">
                          <span className="v2-fact-cat">
                            {fact.categoryLabel}
                          </span>
                          <span className="v2-fact-date">
                            {fact.rawRocDate} · {fact.sourceRef}
                          </span>
                        </div>
                        <p className="v2-fact-text">{fact.summary}</p>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="v2-memo-box">
                  <div className="v2-memo-head">
                    <label className="v2-field-label" htmlFor="personal-memo">
                      個人備忘（要向保險公司或業務員詢問的事項）
                    </label>
                    {isAuthenticatedOnline ? (
                      noteSaveState === "saving" ? (
                        <span className="v2-saved-pill" role="status">
                          <span>儲存中...</span>
                        </span>
                      ) : noteSaveState === "saved" ? (
                        <span className="v2-saved-pill" role="status">
                          <CheckIcon size={13} />
                          <span>已儲存</span>
                        </span>
                      ) : noteSaveState === "conflict" ? (
                        <span className="v2-saved-pill" role="alert">
                          <span>版本衝突（未覆蓋）</span>
                        </span>
                      ) : noteSaveState === "error" ? (
                        <span className="v2-saved-pill" role="alert">
                          <span>儲存失敗（尚未同步）</span>
                        </span>
                      ) : null
                    ) : (
                      memoSavedHint && (
                        <span className="v2-saved-pill" role="status">
                          <CheckIcon size={13} />
                          <span>已儲存</span>
                        </span>
                      )
                    )}
                  </div>
                  <textarea
                    id="personal-memo"
                    rows={4}
                    className="v2-textarea"
                    value={activeEvent.personalMemo}
                    onChange={(e) => {
                      updateEventMemo(activeEvent.id, e.target.value);
                      setMemoSavedHint(true);
                    }}
                    placeholder="記錄要確認的收據正副本、批註或手術條文問題..."
                  />
                </div>
              </section>

              <section
                className={`v2-pane ${mobileCompareTab === "clinical" ? "is-mobile-hidden" : ""}`}
                aria-label="對應條文原文並排區"
              >
                <div className="v2-pane-header">
                  <h2 className="v2-pane-title">
                    對應條文原文（純並排，不做判定）
                  </h2>
                  <span className="v2-pane-sub">勾選「已檢視」自動縮合</span>
                </div>

                {matchedClauseGroups.length === 0 ? (
                  <div className="v2-empty-panel">
                    <p className="v2-empty-notice">
                      尚未建立對應保單條款，請前往保單與條款庫補齊保單與條款來源。
                    </p>
                    <button
                      type="button"
                      className="v2-btn v2-btn--secondary"
                      onClick={() => void navigate({ to: "/policies" })}
                    >
                      前往保單與條款庫
                    </button>
                  </div>
                ) : (
                  <div className="v2-clause-stack">
                    {matchedClauseGroups.map(({ coverage, excerpts }) => (
                      <article key={coverage.id} className="v2-clause-group">
                        <div className="v2-clause-group-head">
                          <div>
                            <span className="v2-insurer-tag">
                              {coverage.insurerName}
                            </span>
                            <h3 className="v2-clause-cov-name">
                              {coverage.displayName}
                            </h3>
                          </div>
                          <div className="v2-badge-row">
                            <ContractStatusBadge
                              status={coverage.contractStatus}
                            />
                            <ClauseReadinessBadge
                              status={coverage.clauseReadiness}
                            />
                            {isAuthenticatedOnline && (
                              <label className="v2-check-label">
                                <input
                                  type="checkbox"
                                  checked={activeEvent.reviewedClauseIds.includes(
                                    coverage.id,
                                  )}
                                  onChange={() =>
                                    handleToggleReviewed(
                                      activeEvent.id,
                                      coverage.id,
                                      coverage.id,
                                    )
                                  }
                                />
                                <span>此保障已檢視</span>
                              </label>
                            )}
                          </div>
                        </div>

                        {coverage.clauseReadiness === "missing" ||
                        excerpts.length === 0 ? (
                          <div className="v2-missing-clause-box">
                            <span>尚未補上條款，無法顯示原文摘錄。</span>
                            <button
                              type="button"
                              className="v2-text-btn"
                              onClick={() => void navigate({ to: "/policies" })}
                            >
                              前往補傳條款
                            </button>
                          </div>
                        ) : (
                          excerpts.map((ex) => {
                            const checked = isAuthenticatedOnline
                              ? activeEvent.reviewedClauseIds.includes(
                                  coverage.id,
                                )
                              : activeEvent.reviewedClauseIds.includes(ex.id);
                            const isCollapsed =
                              checked && !expandedReviewedIds.includes(ex.id);

                            return (
                              <div
                                key={`${coverage.id}:${ex.id}`}
                                data-clause-id={ex.id}
                                data-collapsed={isCollapsed ? "true" : "false"}
                                className={`v2-excerpt-box ${checked ? "is-reviewed" : ""} ${isCollapsed ? "is-collapsed" : ""}`}
                              >
                                <div className="v2-excerpt-meta">
                                  <strong>
                                    {ex.sectionNo} · 第 {ex.pageNo} 頁 ·{" "}
                                    {ex.topic}
                                  </strong>
                                  <div className="v2-excerpt-controls">
                                    {checked && (
                                      <button
                                        type="button"
                                        className="v2-text-btn v2-collapse-toggle"
                                        aria-expanded={!isCollapsed}
                                        onClick={() =>
                                          toggleReviewedExpanded(ex.id)
                                        }
                                      >
                                        <span>
                                          {isCollapsed ? "展開原文" : "收合"}
                                        </span>
                                        <ChevronDownIcon
                                          size={14}
                                          className={`v2-chevron ${!isCollapsed ? "is-rotated" : ""}`}
                                        />
                                      </button>
                                    )}
                                    {!isAuthenticatedOnline && (
                                      <label className="v2-check-label">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            handleToggleReviewed(
                                              activeEvent.id,
                                              ex.id,
                                              coverage.id,
                                            )
                                          }
                                        />
                                        <span>已檢視</span>
                                      </label>
                                    )}
                                  </div>
                                </div>

                                {!isCollapsed && (
                                  <div className="v2-excerpt-body">
                                    <blockquote className="v2-verbatim">
                                      {ex.verbatimText}
                                    </blockquote>
                                    {ex.waitingPeriodNote && (
                                      <p className="v2-excerpt-note">
                                        等待期提醒：{ex.waitingPeriodNote}
                                      </p>
                                    )}
                                    {ex.exclusionNote && (
                                      <p className="v2-excerpt-note">
                                        除外提醒：{ex.exclusionNote}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}

                        <div className="v2-detail-links">
                          {coverage.pdfSourceUrl && (
                            <a
                              href={coverage.pdfSourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="v2-inline-link"
                            >
                              <FileTextIcon size={14} />
                              <span>開啟原始條款 PDF</span>
                              <ExternalLinkIcon size={13} />
                            </a>
                          )}
                          {coverage.officialClauseUrl && (
                            <a
                              href={coverage.officialClauseUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="v2-inline-link"
                            >
                              <span>開啟官方條款網址</span>
                              <ExternalLinkIcon size={13} />
                            </a>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </main>
        )}
      </div>
    </AppShell>
  );
}
