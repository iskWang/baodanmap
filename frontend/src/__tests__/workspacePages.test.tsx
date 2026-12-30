import "@testing-library/jest-dom/vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLAUSE_PREVIEW_NOTICE,
  COMPARISON_BOUNDARY_NOTICE,
} from "../data/v2WorkspaceData";
import { EventsPage, MAX_VISIBLE_EVENT_TABS } from "../routes/events";
import { EventsAllPage } from "../routes/eventsAll";
import { CoverageMapPage } from "../routes/index";
import { PoliciesPage } from "../routes/policies";
import { V2_STORAGE_KEY, V2WorkspaceProvider } from "../state/v2WorkspaceState";

function ensureMemoryLocalStorage() {
  if (
    typeof window !== "undefined" &&
    typeof window.localStorage?.getItem === "function" &&
    typeof window.localStorage?.setItem === "function" &&
    typeof window.localStorage?.removeItem === "function"
  ) {
    return;
  }
  const store = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, "localStorage", {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  ensureMemoryLocalStorage();
  window.localStorage.removeItem(V2_STORAGE_KEY);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockDesktopViewport(initialDesktop: boolean) {
  let desktop = initialDesktop;
  const media = new EventTarget();
  vi.stubGlobal("matchMedia", (query: string) =>
    query === "(min-width: 900px)"
      ? Object.assign(media, { matches: desktop })
      : { matches: false },
  );
  return (next: boolean) => {
    act(() => {
      desktop = next;
      Object.assign(media, { matches: desktop });
      media.dispatchEvent(new Event("change"));
    });
  };
}

function renderAt(path: string, initialDemoMode = true) {
  const rootRoute = createRootRoute({
    component: () => (
      <V2WorkspaceProvider initialDemoMode={initialDemoMode}>
        <Outlet />
      </V2WorkspaceProvider>
    ),
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <CoverageMapPage showAppNav />,
  });
  const eventsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/events",
    component: EventsPage,
  });
  const eventsAllRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/events/all",
    component: EventsAllPage,
  });
  const policiesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/policies",
    component: PoliciesPage,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([
      indexRoute,
      eventsRoute,
      eventsAllRoute,
      policiesRoute,
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  return render(<RouterProvider router={router} />);
}

describe("BaoDanMap V2 Events & Policies Pages", () => {
  it("collapses reviewed clauses on Stage B, supports multi-select bodySystems & careSettings on Stage A, and caps event tabs with /events/all table", async () => {
    const { container } = renderAt("/events", true);

    expect(
      await screen.findByText(/右眼青光眼小樑切除術・去識別化就醫重點/),
    ).toBeInTheDocument();
    expect(screen.getByText(COMPARISON_BOUNDARY_NOTICE)).toBeInTheDocument();

    // First clause (ex-hnrb-10) is pre-reviewed in demo -> starts collapsed
    const hnrbBox = container.querySelector<HTMLElement>(
      '[data-clause-id="ex-hnrb-10"]',
    );
    expect(hnrbBox?.getAttribute("data-collapsed")).toBe("true");

    // Clicking 展開原文 expands it without unchecking
    fireEvent.click(screen.getByRole("button", { name: /展開原文/ }));
    expect(hnrbBox?.getAttribute("data-collapsed")).toBe("false");

    // Checking an unreviewed clause automatically collapses it
    const xhrBox = container.querySelector<HTMLElement>(
      '[data-clause-id="ex-xhr-9"]',
    );
    expect(xhrBox?.getAttribute("data-collapsed")).toBe("false");
    if (xhrBox) {
      fireEvent.click(within(xhrBox).getByRole("checkbox", { name: "已檢視" }));
    }
    expect(xhrBox?.getAttribute("data-collapsed")).toBe("true");

    // Edit personal memo
    const memoInput = screen.getByLabelText(/個人備忘/);
    fireEvent.change(memoInput, {
      target: { value: "詢問副本收據章規範" },
    });
    expect(screen.getByText("已儲存")).toBeInTheDocument();

    // Switch to Stage A: test multi-select bodySystems & careSettings (e.g. 急診 + 一般門診)
    fireEvent.click(
      screen.getByRole("button", { name: "階段 A：兩層引導釐清" }),
    );
    expect(screen.getByText(CLAUSE_PREVIEW_NOTICE)).toBeInTheDocument();

    const skinBtn = screen.getByRole("button", { name: "皮膚" });
    fireEvent.click(skinBtn);
    expect(skinBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "眼（視器）" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const emergencyBtn = screen.getByRole("button", { name: /急診（含留觀）/ });
    fireEvent.click(emergencyBtn);
    expect(emergencyBtn).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: /一般門診／複診/ }),
    ).toHaveAttribute("aria-pressed", "true");

    // Expand 2-2-6 vs 2-2-7 tooltip
    fireEvent.click(
      screen.getByRole("button", { name: /處置 2-2-6 vs. 手術 2-2-7/ }),
    );
    expect(screen.getByText(/屬牙科開刀房手術/)).toBeInTheDocument();

    // Add 4 more events -> visible tabs stay capped at MAX_VISIBLE_EVENT_TABS (4) & link to /events/all appears
    const addBtn = screen.getByRole("button", { name: "新增事件" });
    for (let i = 0; i < 4; i++) {
      fireEvent.click(addBtn);
    }
    const visibleTabs = screen.getAllByRole("tab");
    expect(visibleTabs.length).toBeLessThanOrEqual(MAX_VISIBLE_EVENT_TABS);

    const allEventsBtn = screen.getByRole("button", {
      name: /檢視全部事件（共 6 筆）/,
    });
    fireEvent.click(allEventsBtn);

    expect(
      await screen.findByRole("heading", { name: "全部就醫事件（共 6 筆）" }),
    ).toBeInTheDocument();
  });

  it("completes Agent public clause lookup in /policies for both new policies and existing missing coverages", async () => {
    renderAt("/policies", true);

    expect(
      await screen.findByRole("heading", { name: "保單與條款庫" }),
    ).toBeInTheDocument();

    // Inline attach on existing missing coverage (國泰防癌終身附約)
    fireEvent.click(
      screen.getByRole("button", { name: "補上條款／Agent 查找" }),
    );
    expect(
      screen.getByText(/防癌終身附約 105.05 核准版/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "掛載條款（存為草稿待核對）" }),
    );

    // Open Add Policy panel -> run Agent lookup -> pick candidate -> save
    fireEvent.click(screen.getByRole("button", { name: "新增保單與條款" }));
    fireEvent.change(screen.getByLabelText("保險公司"), {
      target: { value: "台灣人壽" },
    });
    fireEvent.change(screen.getByLabelText("主約／附約名稱"), {
      target: { value: "新住院醫療附約 HNRB" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "開始查找公開條款版本" }),
    );
    expect(screen.getByText("HNRB 109.01 核准版")).toBeInTheDocument();
    expect(screen.getAllByText("最接近生效日").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "確認並存入個人空間" }));
    expect(
      await screen.findByText("新住院醫療附約 HNRB"),
    ).toBeInTheDocument();
  });

  it("autofocuses Home on a fresh desktop load", async () => {
    mockDesktopViewport(true);
    renderAt("/");
    expect(await screen.findByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("button", { name: "送出並前往首頁聚焦" })).toBeInTheDocument();
  });

  it("leaves mobile Home unfocused on load and preserves focus across breakpoints", async () => {
    const setDesktop = mockDesktopViewport(false);
    renderAt("/");
    const input = await screen.findByRole("searchbox");
    const submit = () => screen.queryByRole("button", { name: "送出並前往首頁聚焦" });

    expect(input).not.toHaveFocus();
    expect(submit()).not.toBeInTheDocument();
    expect(input).toHaveAttribute("placeholder", "搜尋症狀或處置（如青光眼）");

    setDesktop(true);
    expect(input).toHaveFocus();
    expect(submit()).toBeInTheDocument();

    setDesktop(false);
    expect(input).toHaveFocus();
    expect(submit()).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).not.toHaveFocus();
    expect(submit()).not.toBeInTheDocument();
    expect(input).toHaveAttribute("placeholder", "搜尋症狀或處置（如青光眼）");
  });

  it("keeps global search bar compact on non-home pages, expands on click, and navigates to home on submit", async () => {
    const setDesktop = mockDesktopViewport(true);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
    const { container } = renderAt("/events", true);
    await screen.findByText(/右眼青光眼小樑切除術・去識別化就醫重點/);

    const searchForm = screen.getByRole<HTMLFormElement>("search", {
      name: "關鍵字即時聚焦保單",
    });
    const input = within(searchForm).getByRole("searchbox");
    const submit = () => within(searchForm).queryByRole("button", { name: "送出並前往首頁聚焦" });
    expect(searchForm).toHaveAttribute("data-search-expanded", "false");
    expect(searchForm.style.width).toBe("144px");
    expect(input).not.toHaveFocus();
    expect(submit()).not.toBeInTheDocument();

    fireEvent.click(searchForm);
    expect(searchForm).toHaveAttribute("data-search-expanded", "true");
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("placeholder", "搜尋症狀或處置（如青光眼）");
    expect(submit()).toBeInTheDocument();
    await waitFor(() => expect(searchForm.style.width).toBe("288px"));

    fireEvent.change(input, { target: { value: "  青光眼手術  " } });
    setDesktop(false);
    expect(searchForm.style.width).toBe("");
    expect(input).toHaveFocus();
    expect(submit()).toBeInTheDocument();

    setDesktop(true);
    expect(searchForm.style.width).toBe("288px");
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(submit()).not.toBeInTheDocument();
    expect(searchForm).toHaveAttribute("data-search-expanded", "false");
    await waitFor(() => expect(searchForm.style.width).toBe("144px"));

    fireEvent.click(searchForm);
    expect(input).toHaveValue("  青光眼手術  ");
    fireEvent.click(within(searchForm).getByRole("button", { name: "送出並前往首頁聚焦" }));

    expect(
      await screen.findByRole("heading", { name: "「青光眼手術」聚焦保障" }),
    ).toBeInTheDocument();
    expect(
      container
        .querySelector('[data-territory="surgery"]')
        ?.getAttribute("data-focused"),
    ).toBe("true");
  });
});
