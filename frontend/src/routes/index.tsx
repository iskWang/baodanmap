import { useNavigate } from "@tanstack/react-router";
import gsap from "gsap";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../components/AppShell";
import {
  ArrowRightIcon,
  CameraIcon,
  ChevronDownIcon,
  CompassIcon,
  ExternalLinkIcon,
  FileTextIcon,
  PlusIcon,
  TerritoryIcon,
} from "../components/Icons";
import {
  ClauseReadinessBadge,
  ContractStatusBadge,
} from "../components/StatusBadges";
import {
  COMPARISON_BOUNDARY_NOTICE,
  COVERAGE_TERRITORIES,
  EMPTY_TERRITORY_NOTICE,
  QUICK_SYMPTOM_CHIPS,
  filterExcerptsForGuidedContext,
  matchKeywordToTerritories,
  type CoverageV2Item,
  type TerritoryCode,
} from "../data/v2WorkspaceData";
import {
  animateHeightReveal,
  animateStaggerItems,
  prefersReducedMotion,
} from "../lib/motion";
import { useV2Workspace } from "../state/v2WorkspaceState";

export { COVERAGE_TERRITORIES, EMPTY_TERRITORY_NOTICE };

export interface CoverageMapPageProps {
  readonly showAppNav?: boolean;
}

export function CoverageMapPage({ showAppNav = true }: CoverageMapPageProps) {
  const navigate = useNavigate();
  const {
    isDemoMode,
    isTourActive,
    tourStep,
    setTourStep,
    startOnboardingTour,
    homeKeyword,
    setHomeKeyword,
    coverages,
    events,
    setActiveEventId,
    setEventStage,
    startEventFromKeyword,
  } = useV2Workspace();

  const [selection, setSelection] = useState<{
    territory: TerritoryCode;
    keyword: string;
  } | null>(null);
  const [expandedCoverageId, setExpandedCoverageId] = useState<string | null>(
    null,
  );
  const dockGridRef = useRef<HTMLUListElement | null>(null);
  const splitDeskRef = useRef<HTMLElement | null>(null);
  const policyListRef = useRef<HTMLUListElement | null>(null);

  const hasKeyword = homeKeyword.trim().length > 0;
  const selectionKeywordChanged =
    selection !== null && selection.keyword !== homeKeyword;
  const selectedTerritory =
    selectionKeywordChanged && hasKeyword ? null : selection?.territory ?? null;
  if (selectionKeywordChanged) {
    setSelection(hasKeyword ? null : { ...selection, keyword: homeKeyword });
  }

  const filterKey = `${homeKeyword}::${selectedTerritory ?? ""}`;
  const prevFilterKeyRef = useRef(filterKey);

  const matchedTerritories = useMemo(
    () => matchKeywordToTerritories(homeKeyword, coverages),
    [homeKeyword, coverages],
  );

  // Initial choreographed GSAP entrance: 8-domain dock wave + 2-column split desk rise
  useLayoutEffect(() => {
    const grid = dockGridRef.current;
    if (!grid) {
      return;
    }
    const reduced = prefersReducedMotion();
    const tiles = Array.from(
      grid.querySelectorAll<HTMLElement>(".v2-dock-tile"),
    );
    const panes =
      splitDeskRef.current?.querySelectorAll<HTMLElement>(".v2-pane") ?? [];
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ delay: reduced ? 0.02 : 0.05 });
      tl.fromTo(
        tiles,
        {
          opacity: 0,
          y: reduced ? 0 : 30,
          scale: reduced ? 1 : 0.88,
        },
        {
          opacity: (_i, el: HTMLElement) =>
            el.dataset.dimmed === "true" ? 0.25 : 1,
          y: (_i, el: HTMLElement) =>
            reduced
              ? 0
              : el.dataset.focused === "true"
                ? -7
                : el.dataset.dimmed === "true"
                  ? 3
                  : 0,
          scale: (_i, el: HTMLElement) =>
            reduced
              ? 1
              : el.dataset.focused === "true"
                ? 1.05
                : el.dataset.dimmed === "true"
                  ? 0.92
                  : 1,
          duration: reduced ? 0.24 : 0.56,
          stagger: reduced ? 0.025 : 0.055,
          ease: reduced ? "power2.out" : "back.out(1.6)",
        },
      );
      if (panes.length > 0) {
        tl.fromTo(
          panes,
          { opacity: 0, y: reduced ? 0 : 26 },
          {
            opacity: 1,
            y: 0,
            duration: reduced ? 0.24 : 0.5,
            stagger: reduced ? 0.05 : 0.12,
            ease: reduced ? "power2.out" : "power3.out",
            clearProps: "transform,opacity",
          },
          reduced ? "-=0.14" : "-=0.32",
        );
      }
    }, grid);
    return () => {
      ctx.revert();
      gsap.killTweensOf(tiles);
    };
  }, []);

  // Live GSAP focus-lift, icon pop & in-place dimming choreography
  useLayoutEffect(() => {
    if (prevFilterKeyRef.current === filterKey) return;
    prevFilterKeyRef.current = filterKey;
    const grid = dockGridRef.current;
    if (!grid) {
      return;
    }
    const reduced = prefersReducedMotion();
    const tiles = grid.querySelectorAll<HTMLElement>(".v2-dock-tile");
    // A live search takes over the tiles, including any pending entrance stagger.
    gsap.killTweensOf(tiles);
    const iconTweens: gsap.core.Tween[] = [];
    const ctx = gsap.context(() => {
      tiles.forEach((tile) => {
        const focused = tile.dataset.focused === "true";
        const dimmed = tile.dataset.dimmed === "true";
        const icon = tile.querySelector<HTMLElement>(".v2-dock-icon");
        if (focused) {
          gsap.to(tile, {
            y: reduced ? 0 : -7,
            scale: reduced ? 1 : 1.05,
            opacity: 1,
            duration: reduced ? 0.22 : 0.42,
            ease: reduced ? "power2.out" : "back.out(2.2)",
            overwrite: "auto",
          });
          if (icon && !reduced) {
            iconTweens.push(
              gsap.fromTo(
                icon,
                { scale: 0.72, rotate: -12 },
                {
                  scale: 1,
                  rotate: 0,
                  duration: 0.44,
                  ease: "back.out(2.4)",
                  overwrite: "auto",
                },
              ),
            );
          }
        } else if (dimmed) {
          gsap.to(tile, {
            y: reduced ? 0 : 3,
            scale: reduced ? 1 : 0.92,
            opacity: 0.25,
            duration: reduced ? 0.22 : 0.38,
            ease: reduced ? "power2.out" : "power3.out",
            overwrite: "auto",
          });
        } else {
          gsap.to(tile, {
            y: 0,
            scale: 1,
            opacity: 1,
            duration: reduced ? 0.2 : 0.34,
            ease: "power2.out",
            overwrite: "auto",
            clearProps: "transform,opacity",
          });
        }
      });

      if (policyListRef.current) {
        animateStaggerItems(policyListRef.current, ".v2-policy-row", {
          x: -20,
          y: 6,
          scale: 1,
          stagger: 0.055,
          duration: 0.42,
        });
      }
    }, grid);
    return () => {
      // A tile can lose focus before its icon finishes popping.
      for (const tween of iconTweens) tween.revert();
      ctx.kill();
    };
  }, [filterKey]);

  // Smooth GSAP height reveal when expanding a policy row
  useLayoutEffect(() => {
    if (!expandedCoverageId || !policyListRef.current) {
      return;
    }
    const detail = policyListRef.current.querySelector<HTMLElement>(
      ".v2-policy-detail",
    );
    if (!detail) return;
    const ctx = gsap.context(() => {
      animateHeightReveal(detail, 0.38);
    }, policyListRef);
    return () => ctx.revert();
  }, [expandedCoverageId]);

  const handleTilePointerEnter = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (prefersReducedMotion()) return;
    const tile = e.currentTarget;
    if (tile.dataset.focused === "true" || tile.dataset.dimmed === "true") {
      return;
    }
    gsap.to(tile, {
      y: -4,
      scale: 1.025,
      duration: 0.24,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const handleTilePointerLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (prefersReducedMotion()) return;
    const tile = e.currentTarget;
    if (tile.dataset.focused === "true" || tile.dataset.dimmed === "true") {
      return;
    }
    gsap.to(tile, {
      y: 0,
      scale: 1,
      duration: 0.26,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const coveragesByTerritory = useMemo(() => {
    const map = new Map<TerritoryCode, CoverageV2Item[]>();
    for (const t of COVERAGE_TERRITORIES) {
      map.set(t.code, []);
    }
    for (const cov of coverages) {
      for (const code of cov.territories) {
        map.get(code)?.push(cov);
      }
    }
    return map;
  }, [coverages]);

  const focusedCoverages = useMemo(() => {
    if (selectedTerritory) {
      return coveragesByTerritory.get(selectedTerritory) ?? [];
    }
    if (hasKeyword && matchedTerritories.size > 0) {
      const seen = new Set<string>();
      const list: CoverageV2Item[] = [];
      for (const cov of coverages) {
        if (
          cov.territories.some((t) => matchedTerritories.has(t)) &&
          !seen.has(cov.id)
        ) {
          seen.add(cov.id);
          list.push(cov);
        }
      }
      return list;
    }
    return coverages;
  }, [
    selectedTerritory,
    coveragesByTerritory,
    hasKeyword,
    matchedTerritories,
    coverages,
  ]);

  const selectedTerritoryDef = selectedTerritory
    ? COVERAGE_TERRITORIES.find((t) => t.code === selectedTerritory) ?? null
    : null;

  const featuredEvent = events[0] ?? null;

  const featuredPreviewExcerpt = useMemo(() => {
    if (!featuredEvent) return null;
    const groups = filterExcerptsForGuidedContext(
      coverages,
      featuredEvent.guided,
    );
    for (const g of groups) {
      if (g.coverage.clauseReadiness !== "missing" && g.excerpts.length > 0) {
        return {
          coverage: g.coverage,
          excerpt: g.excerpts[0]!,
        };
      }
    }
    return null;
  }, [coverages, featuredEvent]);

  const handleStartGuided = () => {
    const kw = homeKeyword.trim() || selectedTerritoryDef?.label || "就醫情境查詢";
    startEventFromKeyword(kw);
    void navigate({ to: "/events" });
  };

  const handleOpenEvent = (eventId: string) => {
    setActiveEventId(eventId);
    void navigate({ to: "/events" });
  };

  return (
    <AppShell showAppNav={showAppNav}>
      <div className="v2-page">
        {isTourActive && (
          <section
            className="v2-tour-panel"
            aria-label="1 分鐘操作導覽步驟"
          >
            <div className="v2-tour-panel-head">
              <h2 className="v2-tour-panel-title">
                1 分鐘看懂 BaoDanMap 怎麼幫您對照條文
              </h2>
              <span className="v2-tour-panel-note">
                日後可從右上角帳號選單隨時重看導覽
              </span>
            </div>
            <div className="v2-tour-steps">
              <article
                className={`v2-tour-step ${tourStep === 1 ? "is-active" : ""}`}
              >
                <span className="v2-tour-step-badge">
                  步驟 1{tourStep === 1 ? " · 目前所在" : ""}
                </span>
                <h3 className="v2-tour-step-title">
                  輸入日常關鍵字，快速聚焦相關保單
                </h3>
                <p className="v2-tour-step-desc">
                  在首頁輸入「青光眼手術」或「跌倒」，無關分類會原位暗化。
                </p>
                <button
                  type="button"
                  className="v2-btn v2-btn--ghost"
                  onClick={() => {
                    setTourStep(1);
                    setHomeKeyword("青光眼手術");
                    setSelection(null);
                  }}
                >
                  試試範例聚焦
                </button>
              </article>

              <article
                className={`v2-tour-step ${tourStep === 2 ? "is-active" : ""}`}
              >
                <span className="v2-tour-step-badge">
                  步驟 2{tourStep === 2 ? " · 目前所在" : ""}
                </span>
                <h3 className="v2-tour-step-title">
                  回答白話情境題，縮小近似條文範圍
                </h3>
                <p className="v2-tour-step-desc">
                  依身體部位與門診手術 2-2-7 等條件縮小近似條文原文。
                </p>
                <button
                  type="button"
                  className="v2-btn v2-btn--ghost"
                  onClick={() => {
                    setTourStep(2);
                    startEventFromKeyword("青光眼手術");
                    void navigate({ to: "/events" });
                  }}
                >
                  預覽引導問答
                </button>
              </article>

              <article
                className={`v2-tour-step ${tourStep === 3 ? "is-active" : ""}`}
              >
                <span className="v2-tour-step-badge">
                  步驟 3{tourStep === 3 ? " · 目前所在" : ""}
                </span>
                <h3 className="v2-tour-step-title">
                  就醫後純並排核對原文與頁碼
                </h3>
                <p className="v2-tour-step-desc">
                  去識別化診斷重點對照條文原文，並可一鍵開啟原始 PDF。
                </p>
                <button
                  type="button"
                  className="v2-btn v2-btn--ghost"
                  onClick={() => {
                    setTourStep(3);
                    const sampleEvent = events[0];
                    if (sampleEvent) {
                      setActiveEventId(sampleEvent.id);
                      setEventStage(sampleEvent.id, "comparing");
                    }
                    void navigate({ to: "/events" });
                  }}
                >
                  預覽並排對照
                </button>
              </article>
            </div>
          </section>
        )}

        {!isDemoMode && coverages.length === 0 && (
          <section
            className="v2-empty-onboarding-card"
            aria-label="首次建立保單引導"
          >
            <div className="v2-empty-onboarding-copy">
              <h2 className="v2-empty-onboarding-title">
                先建立第一張保單，就醫時就能直接對照條文
              </h2>
              <p className="v2-empty-onboarding-desc">
                可前往保單管理頁新增第一張保單（支援拍照輔助填入或最少輸入手動建立）；若想先熟悉操作流程，也能隨時看 1 分鐘隔離範例導覽。
              </p>
            </div>
            <div className="v2-empty-onboarding-actions">
              <button
                type="button"
                className="v2-btn v2-btn--primary"
                onClick={() => void navigate({ to: "/policies" })}
              >
                <CameraIcon size={16} />
                <span>拍照自動填入</span>
              </button>
              <button
                type="button"
                className="v2-btn v2-btn--ghost"
                onClick={() => void navigate({ to: "/policies" })}
              >
                <PlusIcon size={16} />
                <span>最少輸入手動新增</span>
              </button>
              <button
                type="button"
                className="v2-btn v2-btn--ghost"
                onClick={() => startOnboardingTour()}
              >
                <CompassIcon size={16} />
                <span>先看操作範例（1 分鐘導覽）</span>
              </button>
            </div>
          </section>
        )}

        <section className="v2-dock-section" aria-label="8 大保障領域快速索引">
          <div className="v2-dock-toolbar">
            <div className="v2-chip-row" aria-label="常見情境快選">
              {QUICK_SYMPTOM_CHIPS.map((chip) => {
                const isOn = homeKeyword.trim() === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    className={`v2-chip ${isOn ? "is-active" : ""}`}
                    aria-pressed={isOn}
                    onClick={() => {
                      setHomeKeyword(isOn ? "" : chip);
                      setSelection(null);
                    }}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>

            <div className="v2-dock-actions">
              {hasKeyword && (
                <span className="v2-match-counter" role="status">
                  {matchedTerritories.size > 0
                    ? `命中 ${matchedTerritories.size} 區 · ${focusedCoverages.length} 項`
                    : "未直接命中分類，可進入引導釐清"}
                </span>
              )}
              <button
                type="button"
                className="v2-btn v2-btn--primary"
                onClick={handleStartGuided}
              >
                <span>依此情境進入兩層引導</span>
                <ArrowRightIcon size={15} />
              </button>
            </div>
          </div>

          <ul ref={dockGridRef} className="v2-dock-grid">
            {COVERAGE_TERRITORIES.map((territory) => {
              const items = coveragesByTerritory.get(territory.code) ?? [];
              const isSelected = selectedTerritory === territory.code;
              const isKeywordHit =
                hasKeyword && matchedTerritories.has(territory.code);
              const isDimmed =
                (hasKeyword &&
                  matchedTerritories.size > 0 &&
                  !isKeywordHit) ||
                (selectedTerritory !== null && !isSelected);

              return (
                <li key={territory.code} className="v2-dock-item">
                  <button
                    type="button"
                    data-territory={territory.code}
                    data-dimmed={isDimmed ? "true" : "false"}
                    data-focused={isKeywordHit || isSelected ? "true" : "false"}
                    aria-pressed={isSelected}
                    className={`v2-dock-tile ${isKeywordHit || isSelected ? "is-hit" : ""} ${isDimmed ? "is-dimmed" : ""}`}
                    onMouseEnter={handleTilePointerEnter}
                    onMouseLeave={handleTilePointerLeave}
                    onClick={() =>
                      setSelection(
                        isSelected ? null : { territory: territory.code, keyword: homeKeyword },
                      )
                    }
                  >
                    <span className="v2-dock-icon">
                      <TerritoryIcon code={territory.code} size={19} />
                    </span>
                    <span className="v2-dock-label">{territory.label}</span>
                    <span className="v2-dock-count">
                      {items.length > 0 ? `${items.length} 項` : "無建檔"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <main ref={splitDeskRef} className="v2-split-desk">
          <section className="v2-pane" aria-label="保障與保單明細">
            <div className="v2-pane-header">
              <div>
                <h1 className="v2-pane-title">
                  {selectedTerritoryDef
                    ? `${selectedTerritoryDef.label}・對應保單`
                    : hasKeyword
                      ? `「${homeKeyword.trim()}」聚焦保障`
                      : "名下保障總覽"}
                </h1>
                <div className="v2-legend-inline" aria-label="雙狀態圖例">
                  <span className="v2-legend-group" data-legend="contract-status">
                    <span className="v2-glyph v2-glyph--dot v2-glyph--contract-active" />
                    <span>契約效力</span>
                  </span>
                  <span
                    className="v2-legend-group"
                    data-legend="clause-readiness"
                  >
                    <span className="v2-glyph v2-glyph--square v2-glyph--clause-ready" />
                    <span>條款已就緒</span>
                    <span className="v2-glyph v2-glyph--square v2-glyph--clause-draft" />
                    <span>草稿待核對</span>
                    <span className="v2-glyph v2-glyph--square v2-glyph--clause-missing" />
                    <span>尚未補上條款</span>
                  </span>
                </div>
              </div>
              {selectedTerritory && (
                <button
                  type="button"
                  className="v2-text-btn"
                  onClick={() => setSelection(null)}
                >
                  顯示全部 8 區
                </button>
              )}
            </div>

            {focusedCoverages.length === 0 ? (
              <div className="v2-empty-panel">
                <p className="v2-empty-notice">{EMPTY_TERRITORY_NOTICE}</p>
                <div className="v2-empty-actions">
                  <button
                    type="button"
                    className="v2-btn v2-btn--secondary"
                    onClick={() => void navigate({ to: "/policies" })}
                  >
                    <PlusIcon size={15} />
                    <span>前往保單與條款庫建檔</span>
                  </button>
                  <button
                    type="button"
                    className="v2-btn v2-btn--ghost"
                    onClick={handleStartGuided}
                  >
                    <span>直接進入兩層引導</span>
                  </button>
                </div>
              </div>
            ) : (
              <ul ref={policyListRef} className="v2-policy-list">
                {focusedCoverages.map((cov) => {
                  const isOpen = expandedCoverageId === cov.id;
                  return (
                    <li
                      key={cov.id}
                      className={`v2-policy-row ${isOpen ? "is-open" : ""}`}
                    >
                      <button
                        type="button"
                        className="v2-policy-summary"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedCoverageId((prev) =>
                            prev === cov.id ? null : cov.id,
                          )
                        }
                      >
                        <div className="v2-policy-main">
                          <div className="v2-policy-title-line">
                            <span className="v2-insurer-tag">
                              {cov.insurerName}
                            </span>
                            <span className="v2-policy-name">
                              {cov.displayName}
                            </span>
                          </div>
                          <div className="v2-badge-row">
                            <ContractStatusBadge status={cov.contractStatus} />
                            <ClauseReadinessBadge
                              status={cov.clauseReadiness}
                            />
                            <span className="v2-sum-label">
                              {cov.sumInsuredLabel}
                            </span>
                          </div>
                        </div>
                        <ChevronDownIcon
                          size={16}
                          className={`v2-chevron ${isOpen ? "is-rotated" : ""}`}
                        />
                      </button>

                      {isOpen && (
                        <div className="v2-policy-detail">
                          <p className="v2-detail-focus">{cov.benefitFocus}</p>
                          {cov.endorsementNote && (
                            <p className="v2-note-callout">
                              批註提醒：{cov.endorsementNote}
                            </p>
                          )}
                          <div className="v2-detail-links">
                            {cov.pdfSourceUrl && (
                              <a
                                href={cov.pdfSourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="v2-inline-link"
                              >
                                <FileTextIcon size={14} />
                                <span>開啟原始條款 PDF</span>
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
                                <span>官方條款網址</span>
                                <ExternalLinkIcon size={13} />
                              </a>
                            )}
                            <button
                              type="button"
                              className="v2-text-btn"
                              onClick={() => void navigate({ to: "/policies" })}
                            >
                              管理條款來源
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {!selectedTerritory &&
              coveragesByTerritory.get("other")?.length === 0 && (
                <div className="v2-empty-strip" data-territory-empty="other">
                  <strong>其他／未分類：</strong>
                  <span>{EMPTY_TERRITORY_NOTICE}</span>
                </div>
              )}
          </section>

          <section className="v2-pane" aria-label="近期就醫事件與原文預覽">
            <div className="v2-pane-header">
              <h2 className="v2-pane-title">近期就醫事件</h2>
              <button
                type="button"
                className="v2-text-btn"
                onClick={() => void navigate({ to: "/events" })}
              >
                全部事件
              </button>
            </div>

            {events.length === 0 ? (
              <div className="v2-empty-panel">
                <p className="v2-empty-notice">
                  目前尚無進行中的就醫事件。輸入關鍵字即可開始兩層引導釐清。
                </p>
                <button
                  type="button"
                  className="v2-btn v2-btn--primary"
                  onClick={handleStartGuided}
                >
                  <span>建立第一個就醫事件</span>
                  <ArrowRightIcon size={15} />
                </button>
              </div>
            ) : (
              <div className="v2-events-stack">
                {events.slice(0, 2).map((ev) => (
                  <article key={ev.id} className="v2-event-item">
                    <div className="v2-event-item-top">
                      <h3 className="v2-event-item-title">{ev.title}</h3>
                      <span
                        className={`v2-stage-pill v2-stage-pill--${ev.stage}`}
                      >
                        {ev.stage === "comparing" ? "就醫後並排" : "引導釐清中"}
                      </span>
                    </div>
                    <p className="v2-event-item-meta">
                      關鍵字：{ev.guided.keyword} · 更新 {ev.updatedAt}
                    </p>
                    <button
                      type="button"
                      className="v2-event-action"
                      onClick={() => handleOpenEvent(ev.id)}
                    >
                      <span>
                        {ev.stage === "comparing"
                          ? "開啟左右並排原文對照"
                          : "繼續第二層要件引導"}
                      </span>
                      <ArrowRightIcon size={14} />
                    </button>
                  </article>
                ))}
              </div>
            )}

            {featuredEvent &&
              featuredEvent.clinicalFacts.length > 0 &&
              featuredPreviewExcerpt && (
                <div className="v2-preview-block">
                  <div className="v2-preview-head">
                    <span className="v2-preview-title">
                      並排原文快速預覽・{featuredEvent.title}
                    </span>
                    <button
                      type="button"
                      className="v2-text-btn"
                      onClick={() => handleOpenEvent(featuredEvent.id)}
                    >
                      完整對照
                    </button>
                  </div>
                  <div className="v2-mini-sbs">
                    <div className="v2-mini-col">
                      <span className="v2-mini-label">去識別化診斷重點</span>
                      <ul className="v2-mini-list">
                        {featuredEvent.clinicalFacts.slice(0, 2).map((f) => (
                          <li key={f.id}>
                            {f.summary}（{f.rawRocDate}）
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="v2-mini-col">
                      <span className="v2-mini-label">
                        {featuredPreviewExcerpt.coverage.displayName}（
                        {featuredPreviewExcerpt.excerpt.sectionNo} · 第{" "}
                        {featuredPreviewExcerpt.excerpt.pageNo} 頁）
                      </span>
                      <p className="v2-mini-quote">
                        「{featuredPreviewExcerpt.excerpt.verbatimText}」
                      </p>
                    </div>
                  </div>
                  <p className="v2-boundary-inline">
                    {COMPARISON_BOUNDARY_NOTICE}
                  </p>
                </div>
              )}

            {!isDemoMode && coverages.length === 0 && (
              <div className="v2-quick-cta-box">
                <p className="v2-quick-cta-text">
                  拍照一次性 OCR 自動填表（辨識後即刻丟棄原圖），或手動新增第一張保單。
                </p>
                <button
                  type="button"
                  className="v2-btn v2-btn--secondary"
                  onClick={() => void navigate({ to: "/policies" })}
                >
                  前往保單與條款庫
                </button>
              </div>
            )}
          </section>
        </main>
      </div>
    </AppShell>
  );
}
