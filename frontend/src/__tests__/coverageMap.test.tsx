import "@testing-library/jest-dom/vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  COVERAGE_TERRITORIES,
  CoverageMapPage,
  EMPTY_TERRITORY_NOTICE,
} from "../routes/index";
import { EventsPage } from "../routes/events";
import { PoliciesPage } from "../routes/policies";
import { V2WorkspaceProvider } from "../state/v2WorkspaceState";

afterEach(() => {
  cleanup();
});

function renderHome(initialDemoMode = true) {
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
  const policiesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/policies",
    component: PoliciesPage,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, eventsRoute, policiesRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />, { reactStrictMode: true });
}

describe("BaoDanMap V2 Home (CoverageMapPage)", () => {
  it("renders all 8 Taiwan insurance territories in fixed order and dims non-matching territories on keyword input", async () => {
    const { container } = renderHome(true);

    expect(COVERAGE_TERRITORIES).toHaveLength(8);
    expect(
      await screen.findByRole("heading", { name: "名下保障總覽" }),
    ).toBeInTheDocument();

    const tiles = Array.from(
      container.querySelectorAll<HTMLElement>("[data-territory]"),
    );
    expect(tiles.map((t) => t.getAttribute("data-territory"))).toEqual([
      "hospitalization",
      "surgery",
      "actual_expense",
      "cancer",
      "critical_illness",
      "accident",
      "life",
      "other",
    ]);

    const searchInput = screen.getByRole("searchbox", {
      name: "輸入就醫關鍵字聚焦相關保障",
    });
    fireEvent.change(searchInput, { target: { value: "青光眼手術" } });

    const surgeryTile = container.querySelector<HTMLElement>(
      '[data-territory="surgery"]',
    );
    const actualTile = container.querySelector<HTMLElement>(
      '[data-territory="actual_expense"]',
    );
    const lifeTile = container.querySelector<HTMLElement>(
      '[data-territory="life"]',
    );

    expect(surgeryTile?.getAttribute("data-focused")).toBe("true");
    expect(actualTile?.getAttribute("data-focused")).toBe("true");
    expect(lifeTile?.getAttribute("data-dimmed")).toBe("true");

    // Order remains completely unchanged
    const afterTiles = Array.from(
      container.querySelectorAll<HTMLElement>("[data-territory]"),
    );
    expect(afterTiles.map((t) => t.getAttribute("data-territory"))).toEqual([
      "hospitalization",
      "surgery",
      "actual_expense",
      "cancer",
      "critical_illness",
      "accident",
      "life",
      "other",
    ]);
  });

  it("clears manual selection on a new keyword without restoring it when search is cleared", async () => {
    const { container } = renderHome();
    const input = await screen.findByRole("searchbox");
    const life = container.querySelector<HTMLButtonElement>('[data-territory="life"]')!;
    const surgery = container.querySelector<HTMLButtonElement>('[data-territory="surgery"]')!;
    fireEvent.click(life);
    expect(life).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "顯示全部 8 區" }));
    expect(life).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(life);

    fireEvent.change(input, { target: { value: "青光眼手術" } });
    expect(life).toHaveAttribute("aria-pressed", "false");
    expect(surgery).toHaveAttribute("data-focused", "true");
    await waitFor(() => {
      expect(life.style.opacity).toBe("0.25");
      expect(surgery.style.opacity).toBe("1");
    });

    // Manual selection is still available while the current keyword is unchanged.
    fireEvent.click(life);
    expect(life).toHaveAttribute("aria-pressed", "true");
    const lifeIcon = life.querySelector<HTMLElement>(".v2-dock-icon")!;
    expect(lifeIcon.style.transform).not.toBe("");
    fireEvent.change(input, { target: { value: "青光眼" } });
    expect(life).toHaveAttribute("aria-pressed", "false");
    expect(lifeIcon.style.transform).toBe("");
    fireEvent.change(input, { target: { value: "" } });
    expect(life).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(life.style.opacity).toBe(""));
  });

  it("shows exact empty-territory notice in personal empty state and separates contract vs clause readiness legends", async () => {
    const { container } = renderHome(false);

    expect(
      await screen.findByRole("heading", { name: "名下保障總覽" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(EMPTY_TERRITORY_NOTICE).length).toBeGreaterThan(
      0,
    );

    expect(
      container.querySelector('[data-legend="contract-status"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-legend="clause-readiness"]'),
    ).not.toBeNull();
    expect(screen.getByText("條款已就緒")).toBeInTheDocument();
    expect(screen.getByText("草稿待核對")).toBeInTheDocument();
    expect(screen.getByText("尚未補上條款")).toBeInTheDocument();
  });

  it("enforces product boundary disclaimer and omits forbidden upsell or claim-verdict copy", async () => {
    const { container } = renderHome(true);
    await screen.findByRole("heading", { name: "名下保障總覽" });

    const pageText = container.textContent ?? "";
    expect(pageText).toContain(
      "不做醫療決策、理賠裁決、理賠試算、投保推薦或代送理賠",
    );
    for (const forbidden of [
      "缺" + "口",
      "推薦" + "投保",
      "可" + "理賠",
      "符合" + "給付",
    ]) {
      expect(pageText).not.toContain(forbidden);
    }
  });
});
