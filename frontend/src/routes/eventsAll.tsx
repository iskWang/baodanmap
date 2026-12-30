import { useNavigate } from "@tanstack/react-router";
import gsap from "gsap";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../components/AppShell";
import { ArrowRightIcon, PlusIcon, SearchIcon } from "../components/Icons";
import {
  BODY_SYSTEM_OPTIONS,
  CARE_SETTING_OPTIONS,
} from "../data/v2WorkspaceData";
import { animateStaggerItems } from "../lib/motion";
import { useV2Workspace } from "../state/v2WorkspaceState";

export function EventsAllPage() {
  const navigate = useNavigate();
  const { events, setActiveEventId, startEventFromKeyword } = useV2Workspace();

  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<
    "all" | "guiding" | "comparing"
  >("all");
  const tableBodyRef = useRef<HTMLTableSectionElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      if (stageFilter !== "all" && ev.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        ev.guided.keyword.toLowerCase().includes(q)
      );
    });
  }, [events, query, stageFilter]);

  useLayoutEffect(() => {
    if (!tableBodyRef.current) return;
    const ctx = gsap.context(() => {
      animateStaggerItems(tableBodyRef.current, "tr", {
        y: 12,
        scale: 1,
        stagger: 0.04,
        duration: 0.34,
      });
    }, tableBodyRef);
    return () => ctx.revert();
  }, [stageFilter, query, filtered.length]);

  const careLabelMap = useMemo(
    () => new Map(CARE_SETTING_OPTIONS.map((o) => [o.code, o.label])),
    [],
  );

  const bodyLabelMap = useMemo(
    () => new Map(BODY_SYSTEM_OPTIONS.map((o) => [o.code, o.label])),
    [],
  );

  const openEvent = (id: string) => {
    setActiveEventId(id);
    void navigate({ to: "/events" });
  };

  return (
    <AppShell>
      <div className="v2-page">
        <section className="v2-subbar" aria-label="全部事件篩選列">
          <div className="v2-event-tabs">
            <div className="v2-top-search v2-table-search">
              <SearchIcon size={15} className="v2-top-search-icon" />
              <input
                type="search"
                className="v2-top-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜尋事件名稱或關鍵字"
                aria-label="搜尋全部就醫事件"
              />
            </div>
            <div className="v2-stage-switch" role="group" aria-label="依階段篩選">
              {(
                [
                  { id: "all", label: `全部（${events.length}）` },
                  { id: "guiding", label: "引導釐清中" },
                  { id: "comparing", label: "就醫後對照" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={stageFilter === item.id}
                  className={`v2-seg-btn ${stageFilter === item.id ? "is-active" : ""}`}
                  onClick={() => setStageFilter(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="v2-inline-actions">
            <button
              type="button"
              className="v2-btn v2-btn--ghost"
              onClick={() => void navigate({ to: "/events" })}
            >
              返回當前事件
            </button>
            <button
              type="button"
              className="v2-btn v2-btn--primary"
              onClick={() => {
                startEventFromKeyword(`新就醫事件 #${events.length + 1}`);
                void navigate({ to: "/events" });
              }}
            >
              <PlusIcon size={15} />
              <span>新增事件</span>
            </button>
          </div>
        </section>

        <main className="v2-pane" aria-label="全部就醫事件清單表格">
          <div className="v2-pane-header">
            <h1 className="v2-pane-title">
              全部就醫事件（共 {filtered.length} 筆）
            </h1>
            <span className="v2-pane-sub">點擊任一事件即可開啟引導或並排對照</span>
          </div>

          {filtered.length === 0 ? (
            <div className="v2-empty-panel">
              <p className="v2-empty-notice">查無符合條件的就醫事件。</p>
            </div>
          ) : (
            <div className="v2-table-scroll">
              <table className="v2-events-table">
                <thead>
                  <tr>
                    <th scope="col">事件名稱</th>
                    <th scope="col">階段</th>
                    <th scope="col">身體部位</th>
                    <th scope="col">就醫方式</th>
                    <th scope="col">已檢視條文</th>
                    <th scope="col">更新日期</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody ref={tableBodyRef}>
                  {filtered.map((ev) => (
                    <tr key={ev.id}>
                      <td>
                        <strong>{ev.title}</strong>
                        <div className="v2-table-sub">
                          關鍵字：{ev.guided.keyword}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`v2-stage-pill v2-stage-pill--${ev.stage}`}
                        >
                          {ev.stage === "comparing"
                            ? "就醫後並排"
                            : "引導釐清中"}
                        </span>
                      </td>
                      <td>
                        {ev.guided.bodySystems
                          .map((code) => bodyLabelMap.get(code) ?? code)
                          .join("、")}
                      </td>
                      <td>
                        {ev.guided.careSettings
                          .map((code) => careLabelMap.get(code) ?? code)
                          .join("、")}
                      </td>
                      <td>{ev.reviewedClauseIds.length} 條</td>
                      <td>{ev.updatedAt}</td>
                      <td>
                        <button
                          type="button"
                          className="v2-text-btn"
                          onClick={() => openEvent(ev.id)}
                        >
                          <span>開啟</span>
                          <ArrowRightIcon size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>
    </AppShell>
  );
}
