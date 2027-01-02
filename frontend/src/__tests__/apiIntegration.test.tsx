import "@testing-library/jest-dom/vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/AppShell/AppShell";
import { AuthPage } from "../routes/auth";
import { z } from "zod";
import { ApiError, COOKIE_SESSION_TOKEN, createApiClient } from "../lib/apiClient";
import { createAuthClient } from "../lib/authClient";
import { parseEnv } from "../lib/env";
import { normalizeMaskedPolicyNumber } from "../lib/apiAdapter";
import {
  V2_STORAGE_KEY,
  V2WorkspaceProvider,
  useV2Workspace,
} from "../state/v2WorkspaceState";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const POLICY_A_ID = "11111111-1111-4111-8111-111111111111";
const COVERAGE_1_ID = "22222222-2222-4222-8222-222222222221";
const COVERAGE_2_ID = "22222222-2222-4222-8222-222222222222";
const CLAUSE_ID = "33333333-3333-4333-8333-333333333333";
const SECTION_ID = "44444444-4444-4444-8444-444444444444";
const EVENT_ID = "55555555-5555-4555-8555-555555555555";
const NEW_EVENT_SERVER_ID = "55555555-5555-4555-8555-555555555599";
const NOTE_1_ID = "66666666-6666-4666-8666-666666666661";
const NOTE_2_ID = "66666666-6666-4666-8666-666666666662";
const DEMO_CLAUSE_ID = "77777777-7777-4777-8777-777777777777";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("V2 API client & adapter contracts", () => {
  it("defaults to relative URLs, validates overrides and keeps cookie auth out of headers", async () => {
    expect(parseEnv({})).toEqual({ VITE_API_BASE_URL: "" });
    expect(parseEnv({ VITE_API_BASE_URL: "  " }).VITE_API_BASE_URL).toBe("");
    expect(() => parseEnv({ VITE_API_BASE_URL: "not a URL" })).toThrow(z.ZodError);
    const send = vi.fn<typeof fetch>(async (_url, init) =>
      init?.method === "DELETE" ? new Response(null, { status: 204 }) : jsonResponse([]),
    );
    const client = createApiClient({ fetchFn: send });
    await client.listDemoClauseVersions();
    await client.listPolicies(COOKIE_SESSION_TOKEN);
    await client.deletePolicy(COOKIE_SESSION_TOKEN, POLICY_A_ID);
    await client.deletePolicy("jwt-user", POLICY_A_ID);
    expect(send.mock.calls.map(([path, init]) => [
      path, init?.credentials, new Headers(init?.headers).get("Authorization"),
    ])).toEqual([
      ["/api/v1/demo/clause-versions", "same-origin", null],
      ["/api/v1/policies", "same-origin", null],
      [`/api/v1/policies/${POLICY_A_ID}`, "same-origin", null],
      [`/api/v1/policies/${POLICY_A_ID}`, "same-origin", "Bearer jwt-user"],
    ]);
  });

  it("binds cookie reads and writes to the initiating user without leaking identity on demo or bearer requests", async () => {
    const send = vi.fn<typeof fetch>(async (_url, init) =>
      init?.method === "GET" ? jsonResponse([]) : jsonResponse({ error: "conflict: active session account changed" }, 409),
    );
    const client = createApiClient({ fetchFn: send });
    const accountA = client.forUser("owner-a");
    const accountB = client.forUser("owner-b");
    await accountA.listDemoClauseVersions();
    await accountB.listPolicies(COOKIE_SESSION_TOKEN);
    await expect(accountB.deletePolicy("bearer", POLICY_A_ID)).rejects.toMatchObject({ status: 409 });
    await expect(accountA.createMedicalEvent(COOKIE_SESSION_TOKEN, { title: "draft" })).rejects.toMatchObject({ status: 409 });
    await expect(accountA.upsertGuidedContext(COOKIE_SESSION_TOKEN, EVENT_ID, {})).rejects.toMatchObject({ status: 409 });
    await expect(accountA.updateMedicalEvent(COOKIE_SESSION_TOKEN, EVENT_ID, { title: "draft" })).rejects.toMatchObject({ status: 409 });
    await expect(accountB.deletePolicy(COOKIE_SESSION_TOKEN, POLICY_A_ID)).rejects.toMatchObject({ status: 409 });
    expect(send.mock.calls.map(([, init]) => [
      init?.method, new Headers(init?.headers).get("X-Expected-User-Id"),
    ])).toEqual([
      ["GET", null], ["GET", "owner-b"], ["DELETE", null],
      ["POST", "owner-a"], ["PUT", "owner-a"], ["PATCH", "owner-a"], ["DELETE", "owner-b"],
    ]);
  });

  it("normalizes synthetic demo-public versions and sections without requiring UUIDs", async () => {
    const client = createApiClient({
      fetchFn: async (url) => String(url).endsWith("/demo-clause-v1/sections")
        ? jsonResponse({ items: [{
            id: "demo-sec-1", clause_version_id: "demo-clause-v1",
            article_no: "第 5 條", page_no: 2, excerpt: "範例原文",
          }] })
        : jsonResponse({ items: [{
            id: "demo-clause-v1", insurer: "範例人壽", product_name: "範例險",
            version_label: "2026-demo", source_type: "synthetic_demo",
          }] }),
    });
    const [version] = await client.listDemoClauseVersions();
    expect(version).toMatchObject({
      id: "demo-clause-v1", insurer_name: "範例人壽", product_name: "範例險",
      visibility: "synthetic_demo", source_url_is_official: false,
    });
    const [section] = await client.listDemoClauseSections(version!.id);
    expect(section).toMatchObject({
      id: "demo-sec-1", clause_version_id: "demo-clause-v1", visibility: "synthetic_demo",
      section_no: "第 5 條", page_start: 2, page_end: 2, verbatim_text: "範例原文",
    });
  });

  it.each([null, {}, { items: [{}] }, { items: "not an array" }])(
    "rejects a missing or malformed demo payload: %j",
    async (body) => {
      const client = createApiClient({ fetchFn: async () => jsonResponse(body) });
      await expect(client.listDemoClauseVersions()).rejects.toBeInstanceOf(z.ZodError);
      await expect(client.listDemoClauseSections("unknown")).rejects.toBeInstanceOf(z.ZodError);
    },
  );

  it("enforces masked trailing digits only for policy numbers", () => {
    expect(normalizeMaskedPolicyNumber("****1234")).toBe("****1234");
    expect(normalizeMaskedPolicyNumber("1234")).toBe("****1234");
    expect(normalizeMaskedPolicyNumber("   ")).toBeNull();
    expect(() => normalizeMaskedPolicyNumber("P1234567890")).toThrow(
      /請勿輸入完整保單號/,
    );
  });

  it("parses 409 optimistic-lock conflicts and keeps demo requests unauthenticated", async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get("Authorization") });

      if (url.endsWith("/api/v1/demo/clause-versions")) {
        return jsonResponse([
          {
            id: DEMO_CLAUSE_ID,
            visibility: "synthetic_demo",
            insurer_name: "範例人壽",
            product_name: "合成醫療險",
            product_code: null,
            approval_doc_no: null,
            source_type: "official_url",
            source_url: "https://example.com/demo.pdf",
            source_url_is_official: true,
            file_sha256: null,
            total_pages: 10,
            current_revision: 1,
            readiness_status: "ready",
            parse_warnings_json: [],
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }

      if (url.includes(`/notes/${COVERAGE_2_ID}`)) {
        return jsonResponse(
          {
            detail: {
              message: "Note was modified by another session; reload before saving.",
              current_version: 5,
            },
          },
          409,
        );
      }

      return jsonResponse({ detail: "Not found" }, 404);
    };

    const client = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });

    const demoClauses = await client.listDemoClauseVersions();
    expect(demoClauses).toHaveLength(1);
    expect(calls[0]?.auth).toBeNull();

    await expect(
      client.updateEventClauseNote("jwt-token-abc", EVENT_ID, COVERAGE_2_ID, {
        expected_version: 2,
        reviewed: true,
        personal_memo: "衝突寫入",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ApiError &&
        err.status === 409 &&
        err.currentVersion === 5
      );
    });
    expect(calls[1]?.auth).toBe("Bearer jwt-token-abc");
  });
});

function OfflinePolicyProbe() {
  const ws = useV2Workspace();
  return (
    <div>
      <div data-testid="offline-policies">{ws.policies.length}</div>
      <div data-testid="offline-error">{ws.storageError ?? ""}</div>
      <button
        type="button"
        onClick={() =>
          ws.addPersonalPolicy({
            insurerName: "離線人壽",
            policyNumberMasked: "P1234567890",
            effectiveDate: "2024-01-01",
            contractStatus: "active",
            role: "main",
            displayName: "離線主約",
            territories: ["surgery"],
            sumInsuredLabel: "10萬",
            benefitFocus: "手術",
            clauseSourceType: null,
            clauseSourceValue: "",
          })
        }
      >
        add-offline-bad
      </button>
    </div>
  );
}

function OnlineProbe() {
  const ws = useV2Workspace();
  return (
    <div>
      <div data-testid="sync-status">{ws.syncStatus}</div>
      <div data-testid="note-save-state">{ws.noteSaveState}</div>
      <div data-testid="policy-count">{ws.policies.length}</div>
      <div data-testid="first-insurer">{ws.policies[0]?.insurerName ?? ""}</div>
      <div data-testid="first-coverage">{ws.coverages[0]?.displayName} {ws.coverages[0]?.territories.join(",")}</div>
      <div data-testid="sync-error">{ws.syncError}</div>
      <div data-testid="event-memo">{ws.events[0]?.personalMemo ?? ""}</div>
      <div data-testid="conflict-cov">{ws.noteConflict?.coverageId ?? ""}</div>
      <div data-testid="conflict-ver">
        {ws.noteConflict?.currentVersion ?? ""}
      </div>
      <button
        type="button"
        onClick={() => ws.updateEventMemo(EVENT_ID, "第一次打字")}
      >
        memo-1
      </button>
      <button
        type="button"
        onClick={() => ws.updateEventMemo(EVENT_ID, "第二次打字")}
      >
        memo-2
      </button>
      <button
        type="button"
        onClick={() => ws.toggleReviewedClause(EVENT_ID, COVERAGE_2_ID)}
      >
        toggle-cov2
      </button>
      <button
        type="button"
        onClick={() => ws.toggleReviewedClause(EVENT_ID, COVERAGE_1_ID)}
      >
        toggle-cov1
      </button>
      <button
        type="button"
        onClick={() =>
          ws.addPersonalPolicy({
            insurerName: "帳號A延遲新增人壽",
            policyNumberMasked: "4321",
            effectiveDate: "2024-01-01",
            contractStatus: "active",
            role: "main",
            displayName: "延遲主約",
            territories: ["surgery"],
            sumInsuredLabel: "10萬",
            benefitFocus: "手術",
            clauseSourceType: null,
            clauseSourceValue: "",
          })
        }
      >
        add-delayed-policy-a
      </button>
      <button
        type="button"
        onClick={() => {
          const tempId = ws.startEventFromKeyword("牙科手術");
          ws.updateEventGuided(tempId, { cause: "accident" });
        }}
      >
        create-and-edit-event
      </button>
      <button
        type="button"
        onClick={() => ws.setAuthToken("jwt-user-b")}
      >
        switch-user-b
      </button>
      <button type="button" onClick={() => ws.setDemoMode(true)}>
        switch-demo
      </button>
    </div>
  );
}

describe("V2WorkspaceProvider race-safety, tenant isolation, and offline masking", () => {
  it("falls back from cookie policies 404 to the tenant coverage map", async () => {
    const send = vi.fn<typeof fetch>(async (url) => {
      if (url === "/api/v1/policies") return jsonResponse({ error: "not found" }, 404);
      if (url !== "/api/v1/coverage-map") throw new Error("Unexpected endpoint");
      return jsonResponse({
        schema_version: 2,
        policies: [{ id: "p", insurer: "雲端人壽", policy_tail: "1234", status: "active", effective_date: "2026-01-01" }],
        coverages: [{ id: "c", policy_id: "p", name: "住院附加保障", categories_json: '["hospital","surgery"]', clause_readiness: "draft" }],
      });
    });
    render(
      <V2WorkspaceProvider initialAuthToken={COOKIE_SESSION_TOKEN} apiClient={createApiClient({ fetchFn: send })}>
        <OnlineProbe />
      </V2WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("sync-status")).toHaveTextContent("synced"));
    expect(screen.getByTestId("sync-error")).toBeEmptyDOMElement();
    expect(screen.getByTestId("first-insurer")).toHaveTextContent("雲端人壽");
    expect(screen.getByTestId("first-coverage")).toHaveTextContent("住院附加保障 hospitalization,surgery");
    fireEvent.click(screen.getByText("add-delayed-policy-a"));
    expect(screen.getByTestId("sync-error")).toHaveTextContent("這次變更沒有儲存");
    fireEvent.click(screen.getByText("create-and-edit-event"));
    expect(screen.getByTestId("sync-error")).toHaveTextContent("目前只能查看保障地圖");
    expect(screen.getByTestId("policy-count")).toHaveTextContent("1");
    expect(send.mock.calls.map(([url]) => url)).toEqual(["/api/v1/policies", "/api/v1/coverage-map"]);
    expect(new Headers(send.mock.calls[1]?.[1]?.headers).has("authorization")).toBe(false);
  });

  it.each([[COOKIE_SESSION_TOKEN, 403], ["jwt-user", 404]] as const)(
    "does not fall back for %s with status %i",
    async (token, status) => {
      const send = vi.fn<typeof fetch>(async () => jsonResponse({}, status));
      render(
        <V2WorkspaceProvider initialAuthToken={token} apiClient={createApiClient({ fetchFn: send })}>
          <OnlineProbe />
        </V2WorkspaceProvider>,
      );
      await waitFor(() => expect(screen.getByTestId("sync-status")).toHaveTextContent("error"));
      expect(send.mock.calls.map(([url]) => url)).not.toContain("/api/v1/coverage-map");
    },
  );

  it("blocks full policy numbers even in unauthenticated offline mode without writing localStorage", () => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      value: {
        get length() {
          return store.size;
        },
        clear: () => store.clear(),
        getItem: (k: string) => store.get(k) ?? null,
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        removeItem: (k: string) => store.delete(k),
        setItem: (k: string, v: string) => store.set(k, String(v)),
      },
      configurable: true,
      writable: true,
    });
    window.localStorage.removeItem(V2_STORAGE_KEY);
    render(
      <V2WorkspaceProvider initialDemoMode={false} initialAuthToken={null}>
        <OfflinePolicyProbe />
      </V2WorkspaceProvider>,
    );

    act(() => {
      screen.getByRole("button", { name: "add-offline-bad" }).click();
    });

    expect(screen.getByTestId("offline-policies")).toHaveTextContent("0");
    expect(screen.getByTestId("offline-error")).toHaveTextContent(
      /請勿輸入完整保單號/,
    );
    expect(window.localStorage.getItem(V2_STORAGE_KEY)).toBeNull();
  });

  it("clears A and rechecks a cookie mismatch on a note write without a false version conflict", async () => {
    const created = "2026-12-30T00:00:00Z";
    const event = {
      id: EVENT_ID, title: "範例", keyword_query: null, event_date_start: null,
      event_date_end: null, followup_date: null, stage: "post_treatment", created_at: created,
    };
    const coverage = {
      id: COVERAGE_1_ID, policy_id: POLICY_A_ID, clause_version_id: null, coverage_role: "main",
      territory_categories: ["hospitalization"], display_name: "主約", effective_date: "2022-01-01",
      terminated_date: null, sum_insured_note: null, endorsement_note: null,
      status: "active", clause_readiness: "missing", created_at: created,
    };
    const sessionFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ session: { id: "s" }, user: { id: "owner-a", email: "a@example.com" } }))
      .mockResolvedValueOnce(jsonResponse(null));
    const apiClient = createApiClient({ fetchFn: async (input, init) => {
      const path = String(input);
      expect(new Headers(init?.headers).get("X-Expected-User-Id")).toBe("owner-a");
      if (path.endsWith("/medical-events")) return jsonResponse([event]);
      if (path.endsWith("/comparison")) return jsonResponse({
        boundary_notice: "僅供參考", event, guided_context: null, clinical_facts: [],
        coverages: [{
          coverage, insurer_name: "甲人壽", policy_number_masked: null, clause_version: null, excerpts: [],
          note: { id: NOTE_1_ID, medical_event_id: EVENT_ID, coverage_id: COVERAGE_1_ID,
            reviewed: false, personal_memo: "A memo", version: 1, updated_at: created },
          effective_at_event_notice: null,
        }],
      });
      if (path.endsWith(`/notes/${COVERAGE_1_ID}`) && init?.method === "PUT") {
        return jsonResponse({ error: "conflict: active session account changed" }, 409);
      }
      return jsonResponse([]);
    } });
    render(
      <V2WorkspaceProvider authClient={createAuthClient({ fetchFn: sessionFetch })} apiClient={apiClient}>
        <OnlineProbe />
      </V2WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("event-memo")).toHaveTextContent("A memo"));
    fireEvent.click(screen.getByText("memo-1"));
    await waitFor(() => expect(sessionFetch).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("event-memo")).toBeEmptyDOMElement();
    expect(screen.getByTestId("conflict-cov")).toBeEmptyDOMElement();
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("idle");
  });

  it("targets the displayed memo coverage, queues rapid memo puts, preserves other conflicts, avoids temp IDs, and clears state on account switch", async () => {
    const firstPutGate = deferred<Response>();
    const createEventGate = deferred<Response>();
    const userBPoliciesGate = deferred<Response>();
    const delayedPolicyAGate = deferred<Response>();

    const notePutCalls: Array<{
      coverageId: string;
      expectedVersion: number;
      reviewed: boolean;
      memo: string;
    }> = [];
    const guidedPutEventIds: string[] = [];
    let userAGetPoliciesCount = 0;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const auth = new Headers(init?.headers).get("Authorization");

      if (url.endsWith("/api/v1/demo/clause-versions")) {
        return jsonResponse([]);
      }

      if (auth === "Bearer jwt-user-b") {
        if (url.endsWith("/api/v1/policies")) {
          return userBPoliciesGate.promise;
        }
        return jsonResponse([]);
      }

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        userAGetPoliciesCount += 1;
        return jsonResponse([
          {
            id: POLICY_A_ID,
            insurer_name: "帳號A人壽",
            policy_number_masked: "****5678",
            effective_date: "2022-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        return delayedPolicyAGate.promise;
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: CLAUSE_ID,
            coverage_role: "main",
            territory_categories: ["hospitalization"],
            display_name: "主約一（備忘為空）",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "ready",
            created_at: "2026-12-30T00:00:00Z",
          },
          {
            id: COVERAGE_2_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: CLAUSE_ID,
            coverage_role: "rider",
            territory_categories: ["surgery"],
            display_name: "附約二（有非空備忘）",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "ready",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([
          {
            id: CLAUSE_ID,
            visibility: "public_catalog",
            insurer_name: "帳號A人壽",
            product_name: "條款",
            product_code: null,
            approval_doc_no: null,
            source_type: "official_url",
            source_url: "https://example.com/clause.pdf",
            source_url_is_official: true,
            file_sha256: null,
            total_pages: 10,
            current_revision: 1,
            readiness_status: "ready",
            parse_warnings_json: [],
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/clause-versions/${CLAUSE_ID}/sections`)
      ) {
        return jsonResponse([
          {
            id: SECTION_ID,
            clause_version_id: CLAUSE_ID,
            revision: 1,
            visibility: "public_catalog",
            section_no: "第 10 條",
            section_type: "outpatient_procedure",
            body_system_tags: ["eye"],
            page_start: 4,
            page_end: 4,
            verbatim_text: "條文原文。",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "青光眼門診手術",
            keyword_query: "青光眼",
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)
      ) {
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "青光眼門診手術",
            keyword_query: "青光眼",
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: null,
          clinical_facts: [],
          coverages: [
            {
              coverage: {
                id: COVERAGE_1_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: CLAUSE_ID,
                coverage_role: "main",
                territory_categories: ["hospitalization"],
                display_name: "主約一（備忘為空）",
                effective_date: "2022-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "ready",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "帳號A人壽",
              policy_number_masked: "****5678",
              clause_version: null,
              excerpts: [],
              note: {
                id: NOTE_1_ID,
                medical_event_id: EVENT_ID,
                coverage_id: COVERAGE_1_ID,
                reviewed: false,
                personal_memo: "",
                version: 1,
                updated_at: "2026-12-30T00:00:00Z",
              },
              effective_at_event_notice: null,
            },
            {
              coverage: {
                id: COVERAGE_2_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: CLAUSE_ID,
                coverage_role: "rider",
                territory_categories: ["surgery"],
                display_name: "附約二（有非空備忘）",
                effective_date: "2022-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "ready",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "帳號A人壽",
              policy_number_masked: "****5678",
              clause_version: null,
              excerpts: [],
              note: {
                id: NOTE_2_ID,
                medical_event_id: EVENT_ID,
                coverage_id: COVERAGE_2_ID,
                reviewed: false,
                personal_memo: "附約二既有備忘",
                version: 2,
                updated_at: "2026-12-30T00:00:00Z",
              },
              effective_at_event_notice: null,
            },
          ],
        });
      }
      if (method === "PUT" && url.includes(`/api/v1/medical-events/${EVENT_ID}/notes/`)) {
        const covId = url.split("/notes/")[1]!;
        const body = JSON.parse(String(init?.body)) as {
          expected_version: number;
          reviewed: boolean;
          personal_memo: string;
        };
        notePutCalls.push({
          coverageId: covId,
          expectedVersion: body.expected_version,
          reviewed: body.reviewed,
          memo: body.personal_memo,
        });

        if (covId === COVERAGE_2_ID && body.expected_version === 2) {
          return firstPutGate.promise;
        }
        if (covId === COVERAGE_2_ID && body.expected_version === 3) {
          return jsonResponse({
            id: NOTE_2_ID,
            medical_event_id: EVENT_ID,
            coverage_id: COVERAGE_2_ID,
            reviewed: body.reviewed,
            personal_memo: body.personal_memo,
            version: 4,
            updated_at: "2026-12-30T00:01:30Z",
          });
        }
        if (covId === COVERAGE_2_ID && body.expected_version === 4) {
          return jsonResponse(
            { detail: { message: "Conflict", current_version: 5 } },
            409,
          );
        }
        // Coverage 1 toggle succeeds; must NOT clear Coverage 2's 409 conflict.
        return jsonResponse({
          id: NOTE_1_ID,
          medical_event_id: EVENT_ID,
          coverage_id: COVERAGE_1_ID,
          reviewed: body.reviewed,
          personal_memo: body.personal_memo,
          version: body.expected_version + 1,
          updated_at: "2026-12-30T00:02:00Z",
        });
      }
      if (method === "POST" && url.endsWith("/api/v1/medical-events")) {
        return createEventGate.promise;
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        const eventId = url.split("/medical-events/")[1]!.split("/")[0]!;
        guidedPutEventIds.push(eventId);
        return jsonResponse({
          id: "88888888-8888-4888-8888-888888888888",
          medical_event_id: eventId,
          cause_type: "accident",
          body_systems: ["dental_oral"],
          care_setting: "outpatient_surgery_or_procedure",
          location_type: "domestic",
          nhi_status: "nhi",
          domain_requirements_json: {},
          updated_at: "2026-12-30T00:03:00Z",
        });
      }

      return jsonResponse({ detail: `Unexpected ${method} ${url}` }, 404);
    };

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });

    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-user-a"
        apiClient={apiClient}
      >
        <OnlineProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });
    expect(screen.getByTestId("first-insurer")).toHaveTextContent("帳號A人壽");
    expect(screen.getByTestId("event-memo")).toHaveTextContent("附約二既有備忘");

    // Rapidly fire memo-1, interleaved toggle-cov2, then memo-2 before memo-1 resolves.
    act(() => {
      screen.getByRole("button", { name: "memo-1" }).click();
      screen.getByRole("button", { name: "toggle-cov2" }).click();
      screen.getByRole("button", { name: "memo-2" }).click();
    });

    // Only the first PUT should be in flight, targeting COVERAGE_2_ID (not COVERAGE_1_ID).
    await waitFor(() => {
      expect(notePutCalls).toHaveLength(1);
    });
    expect(notePutCalls[0]).toEqual({
      coverageId: COVERAGE_2_ID,
      expectedVersion: 2,
      reviewed: false,
      memo: "第一次打字",
    });
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("saving");

    // Resolve first PUT -> toggle-cov2 runs at v3 preserving "第一次打字" (never clobbering!),
    // then memo-2 runs at v4 preserving reviewed=true and hits 409 (v5).
    firstPutGate.resolve(
      jsonResponse({
        id: NOTE_2_ID,
        medical_event_id: EVENT_ID,
        coverage_id: COVERAGE_2_ID,
        reviewed: false,
        personal_memo: "第一次打字",
        version: 3,
        updated_at: "2026-12-30T00:01:00Z",
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("conflict-ver")).toHaveTextContent("5");
    });
    expect(notePutCalls[1]).toEqual({
      coverageId: COVERAGE_2_ID,
      expectedVersion: 3,
      reviewed: true,
      memo: "第一次打字",
    });
    expect(notePutCalls[2]).toEqual({
      coverageId: COVERAGE_2_ID,
      expectedVersion: 4,
      reviewed: true,
      memo: "第二次打字",
    });
    expect(screen.getByTestId("conflict-cov")).toHaveTextContent(COVERAGE_2_ID);
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("conflict");

    // Succeeding on COVERAGE_1_ID must NOT clear COVERAGE_2_ID's conflict OR show "saved".
    act(() => {
      screen.getByRole("button", { name: "toggle-cov1" }).click();
    });
    await waitFor(() => {
      expect(notePutCalls).toHaveLength(4);
    });
    expect(screen.getByTestId("conflict-cov")).toHaveTextContent(COVERAGE_2_ID);
    expect(screen.getByTestId("conflict-ver")).toHaveTextContent("5");
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("conflict");

    // Creating an event and immediately editing guided context must NOT send temp ID to backend.
    act(() => {
      screen.getByRole("button", { name: "create-and-edit-event" }).click();
    });
    expect(guidedPutEventIds).toEqual([]);
    createEventGate.resolve(
      jsonResponse(
        {
          id: NEW_EVENT_SERVER_ID,
          title: "牙科手術",
          keyword_query: "牙科手術",
          event_date_start: "2026-12-30",
          event_date_end: null,
          followup_date: null,
          stage: "pre_treatment",
          created_at: "2026-12-30T00:03:00Z",
        },
        201,
      ),
    );
    await waitFor(() => {
      expect(guidedPutEventIds.length).toBeGreaterThanOrEqual(2);
    });
    expect(guidedPutEventIds.every((id) => id === NEW_EVENT_SERVER_ID)).toBe(
      true,
    );

    // Start a slow POST /policies as User A, then switch to User B before it resolves.
    const countBeforeSwitch = userAGetPoliciesCount;
    act(() => {
      screen.getByRole("button", { name: "add-delayed-policy-a" }).click();
    });

    // Switching to User B must IMMEDIATELY clear User A's policies while User B is still loading.
    act(() => {
      screen.getByRole("button", { name: "switch-user-b" }).click();
    });
    expect(screen.getByTestId("policy-count")).toHaveTextContent("0");
    expect(screen.getByTestId("first-insurer")).toHaveTextContent("");

    // Late resolution of User A's POST /policies must NOT trigger a User A refresh over User B.
    delayedPolicyAGate.resolve(
      jsonResponse(
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          insurer_name: "帳號A延遲新增人壽",
          policy_number_masked: "****4321",
          effective_date: "2024-01-01",
          status: "active",
          created_at: "2026-12-30T00:00:00Z",
        },
        201,
      ),
    );
    await Promise.resolve();
    expect(userAGetPoliciesCount).toBe(countBeforeSwitch);
    expect(screen.getByTestId("first-insurer")).toHaveTextContent("");

    // Switching to Demo while User B's request is in flight invalidates User B's late response.
    act(() => {
      screen.getByRole("button", { name: "switch-demo" }).click();
    });
    userBPoliciesGate.resolve(
      jsonResponse([
        {
          id: "99999999-9999-4999-8999-999999999999",
          insurer_name: "帳號B人壽",
          policy_number_masked: "****9999",
          effective_date: "2025-01-01",
          status: "active",
          created_at: "2026-12-30T00:00:00Z",
        },
      ]),
    );
    await waitFor(() => {
      expect(screen.getByTestId("first-insurer")).not.toHaveTextContent(
        "帳號B人壽",
      );
    });
  });

  it("persists eventDate & multi-select careSettings, tracks multi-coverage errors, and protects newly saved memos from stale background refreshes", async () => {
    const patchEventCalls: Array<{ id: string; event_date_start: string | null }> = [];
    const guidedPayloads: Array<Record<string, unknown>> = [];
    const cov2Gate = deferred<Response>();
    const staleBgRefreshGate = deferred<Response>();
    let comparisonGetCount = 0;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        return jsonResponse([
          {
            id: POLICY_A_ID,
            insurer_name: "多衝突人壽",
            policy_number_masked: "****1111",
            effective_date: "2022-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        return jsonResponse(
          {
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            insurer_name: "背景刷新觸發人壽",
            policy_number_masked: "****2222",
            effective_date: "2024-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse(
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            policy_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["life"],
            display_name: "新壽險",
            effective_date: "2024-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["hospitalization"],
            display_name: "保障一",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
          {
            id: COVERAGE_2_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: null,
            coverage_role: "rider",
            territory_categories: ["surgery"],
            display_name: "保障二",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "日期與錯誤測試事件",
            keyword_query: null,
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)
      ) {
        comparisonGetCount += 1;
        if (comparisonGetCount === 2) {
          return staleBgRefreshGate.promise;
        }
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "日期與錯誤測試事件",
            keyword_query: null,
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: {
            id: "88888888-8888-4888-8888-888888888888",
            medical_event_id: EVENT_ID,
            cause_type: "illness",
            body_systems: ["eye"],
            care_setting: "emergency",
            location_type: "domestic",
            nhi_status: "nhi",
            domain_requirements_json: {
              _care_settings: ["emergency", "outpatient_general"],
            },
            updated_at: "2026-12-30T00:00:00Z",
          },
          clinical_facts: [],
          coverages: [],
        });
      }
      if (method === "PATCH" && url.endsWith(`/api/v1/medical-events/${EVENT_ID}`)) {
        const body = JSON.parse(String(init?.body)) as {
          event_date_start: string | null;
        };
        patchEventCalls.push({
          id: EVENT_ID,
          event_date_start: body.event_date_start,
        });
        return jsonResponse({
          id: EVENT_ID,
          title: "日期與錯誤測試事件",
          keyword_query: null,
          event_date_start: body.event_date_start,
          event_date_end: null,
          followup_date: null,
          stage: "post_treatment",
          created_at: "2026-12-30T00:00:00Z",
        });
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        guidedPayloads.push(body);
        return jsonResponse({
          id: "88888888-8888-4888-8888-888888888888",
          medical_event_id: EVENT_ID,
          cause_type: "illness",
          body_systems: ["eye"],
          care_setting: "emergency",
          location_type: "domestic",
          nhi_status: "nhi",
          domain_requirements_json:
            (body["domain_requirements_json"] as Record<string, unknown>) ?? {},
          updated_at: "2026-12-30T00:03:00Z",
        });
      }
      if (method === "PUT" && url.endsWith(`/api/v1/medical-events/${EVENT_ID}/notes/${COVERAGE_1_ID}`)) {
        return jsonResponse({ detail: "Temporary server failure" }, 500);
      }
      if (method === "POST" && url.endsWith(`/api/v1/medical-events/${EVENT_ID}/notes`)) {
        const body = JSON.parse(String(init?.body)) as {
          coverage_id: string;
          reviewed: boolean;
          personal_memo: string;
        };
        if (body.coverage_id === COVERAGE_1_ID && body.personal_memo === "") {
          return jsonResponse({ detail: "Temporary server failure" }, 500);
        }
        if (body.coverage_id === COVERAGE_2_ID) {
          return cov2Gate.promise;
        }
        return jsonResponse(
          {
            id: NOTE_1_ID,
            medical_event_id: EVENT_ID,
            coverage_id: body.coverage_id,
            reviewed: body.reviewed,
            personal_memo: body.personal_memo,
            version: 1,
            updated_at: "2026-12-30T00:05:00Z",
          },
          201,
        );
      }

      return jsonResponse({ detail: `Unexpected ${method} ${url}` }, 404);
    };

    function ExtraProbe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="note-save-state">{ws.noteSaveState}</div>
          <div data-testid="sync-error">{ws.syncError ?? ""}</div>
          <div data-testid="care-settings">
            {(ws.events[0]?.guided.careSettings ?? []).join(",")}
          </div>
          <div data-testid="event-memo">{ws.events[0]?.personalMemo ?? ""}</div>
          <button
            type="button"
            onClick={() =>
              ws.updateEventGuided(EVENT_ID, {
                eventDate: "2026-07-20",
                careSettings: ["emergency", "inpatient_surgery"],
              })
            }
          >
            edit-date
          </button>
          <button
            type="button"
            onClick={() => {
              ws.addPersonalPolicy({
                insurerName: "背景刷新觸發人壽",
                policyNumberMasked: "2222",
                effectiveDate: "2024-01-01",
                contractStatus: "active",
                role: "main",
                displayName: "新壽險",
                territories: ["life"],
                sumInsuredLabel: "100萬",
                benefitFocus: "壽險",
                clauseSourceType: null,
                clauseSourceValue: "",
              });
            }}
          >
            trigger-bg-refresh
          </button>
          <button
            type="button"
            onClick={() => ws.updateEventMemo(EVENT_ID, "背景刷新期間剛存好的備忘")}
          >
            save-fresh-memo
          </button>
          <button
            type="button"
            onClick={() => {
              ws.toggleReviewedClause(EVENT_ID, COVERAGE_1_ID);
              ws.toggleReviewedClause(EVENT_ID, COVERAGE_2_ID);
            }}
          >
            fail1-succeed2
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-extra"
        apiClient={apiClient}
      >
        <ExtraProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });
    // Multi-select careSettings must round-trip from API domain_requirements_json._care_settings.
    expect(screen.getByTestId("care-settings")).toHaveTextContent(
      "emergency,outpatient_general",
    );

    // Editing eventDate & careSettings must PATCH event date and persist all selected careSettings.
    act(() => {
      screen.getByRole("button", { name: "edit-date" }).click();
    });
    await waitFor(() => {
      expect(patchEventCalls).toEqual([
        { id: EVENT_ID, event_date_start: "2026-07-20" },
      ]);
    });
    await waitFor(() => {
      expect(guidedPayloads).toHaveLength(1);
    });
    expect(
      (guidedPayloads[0]?.["domain_requirements_json"] as Record<string, unknown>)?.[
        "_care_settings"
      ],
    ).toEqual(["emergency", "inpatient_surgery"]);

    // Start a background refresh via addPersonalPolicy, finish saving a fresh memo BEFORE the
    // stale background refresh resolves, and verify the stale snapshot does NOT clobber the memo.
    act(() => {
      screen.getByRole("button", { name: "trigger-bg-refresh" }).click();
    });
    await waitFor(() => {
      expect(comparisonGetCount).toBe(2);
    });
    act(() => {
      screen.getByRole("button", { name: "save-fresh-memo" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("saved");
    });
    staleBgRefreshGate.resolve(
      jsonResponse({
        boundary_notice: "僅供參考",
        event: {
          id: EVENT_ID,
          title: "日期與錯誤測試事件",
          keyword_query: null,
          event_date_start: "2026-05-01",
          event_date_end: null,
          followup_date: null,
          stage: "post_treatment",
          created_at: "2026-12-30T00:00:00Z",
        },
        guided_context: null,
        clinical_facts: [],
        coverages: [],
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });
    expect(screen.getByTestId("event-memo")).toHaveTextContent(
      "背景刷新期間剛存好的備忘",
    );

    // When coverage 1 fails (500) while coverage 2 is still in flight and later succeeds,
    // noteSaveState must stay "error" (never flip to "saved").
    act(() => {
      screen.getByRole("button", { name: "fail1-succeed2" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        "Temporary server failure",
      );
    });
    cov2Gate.resolve(
      jsonResponse(
        {
          id: NOTE_2_ID,
          medical_event_id: EVENT_ID,
          coverage_id: COVERAGE_2_ID,
          reviewed: true,
          personal_memo: "",
          version: 1,
          updated_at: "2026-12-30T00:04:00Z",
        },
        201,
      ),
    );
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("error");
    });
  });

  it("reports an explicit error when saving a memo online with zero coverages", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "無保單事件",
            keyword_query: null,
            event_date_start: null,
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)) {
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "無保單事件",
            keyword_query: null,
            event_date_start: null,
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: null,
          clinical_facts: [],
          coverages: [],
        });
      }
      return jsonResponse([]);
    };

    function NoCovProbe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="note-save-state">{ws.noteSaveState}</div>
          <div data-testid="sync-error">{ws.syncError ?? ""}</div>
          <button
            type="button"
            onClick={() => ws.updateEventMemo(EVENT_ID, "無法綁定的備忘")}
          >
            memo-no-cov
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-nocov"
        apiClient={apiClient}
      >
        <NoCovProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });

    act(() => {
      screen.getByRole("button", { name: "memo-no-cov" }).click();
    });
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("error");
    expect(screen.getByTestId("sync-error")).toHaveTextContent(
      /目前尚無任何保障項目可綁定個人備忘/,
    );
  });

  it("sets noteSaveState to error (never saved) when event creation fails before queued note write", async () => {
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        return jsonResponse([
          {
            id: POLICY_A_ID,
            insurer_name: "失敗建立測試人壽",
            policy_number_masked: "****1234",
            effective_date: "2022-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["surgery"],
            display_name: "手術險",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "POST" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse({ detail: "Event creation failed" }, 500);
      }
      return jsonResponse([]);
    };

    function FailCreateProbe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="note-save-state">{ws.noteSaveState}</div>
          <button
            type="button"
            onClick={() => {
              const tempId = ws.startEventFromKeyword("建立會失敗的事件");
              ws.updateEventMemo(tempId, "不應該顯示已儲存的備忘");
            }}
          >
            create-fail-and-memo
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-fail-create"
        apiClient={apiClient}
      >
        <FailCreateProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });

    act(() => {
      screen.getByRole("button", { name: "create-fail-and-memo" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("error");
    });
  });

  it("keeps empty eventDate as empty string and preserves created event UUID when initial guided PUT fails", async () => {
    let guidedPutCount = 0;
    const seenEventIdsInGuidedPut: string[] = [];

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "空白日期事件",
            keyword_query: null,
            event_date_start: null,
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)
      ) {
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "空白日期事件",
            keyword_query: null,
            event_date_start: null,
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: null,
          clinical_facts: [],
          coverages: [],
        });
      }
      if (method === "POST" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse(
          {
            id: NEW_EVENT_SERVER_ID,
            title: "部分失敗新事件",
            keyword_query: "部分失敗新事件",
            event_date_start: "2026-12-30",
            event_date_end: null,
            followup_date: null,
            stage: "pre_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        guidedPutCount += 1;
        const evId = url.split("/medical-events/")[1]!.split("/")[0]!;
        seenEventIdsInGuidedPut.push(evId);
        if (guidedPutCount === 1) {
          return jsonResponse({ detail: "Initial guided PUT failed" }, 500);
        }
        return jsonResponse({
          id: "88888888-8888-4888-8888-888888888888",
          medical_event_id: evId,
          cause_type: "accident",
          body_systems: ["eye"],
          care_setting: "unknown",
          location_type: "domestic",
          nhi_status: "nhi",
          domain_requirements_json: {},
          updated_at: "2026-12-30T00:01:00Z",
        });
      }
      return jsonResponse([]);
    };

    function PartialFailProbe() {
      const ws = useV2Workspace();
      const blankEvent = ws.events.find((e) => e.id === EVENT_ID);
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="blank-date">{blankEvent?.guided.eventDate ?? "missing"}</div>
          <div data-testid="active-event-id">{ws.activeEventId ?? ""}</div>
          <button
            type="button"
            onClick={() => {
              const tempId = ws.startEventFromKeyword("部分失敗新事件");
              ws.updateEventGuided(tempId, { cause: "accident" });
            }}
          >
            create-partial-fail
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-partial"
        apiClient={apiClient}
      >
        <PartialFailProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
      expect(screen.getByTestId("active-event-id")).toHaveTextContent(EVENT_ID);
    });
    // Null event_date_start must remain empty string (never replaced by created_at).
    expect(screen.getByTestId("blank-date")).toHaveTextContent("");

    // POST succeeds + initial guided PUT fails (500) -> UUID is still preserved & subsequent edit succeeds.
    act(() => {
      screen.getByRole("button", { name: "create-partial-fail" }).click();
    });
    await waitFor(() => {
      expect(seenEventIdsInGuidedPut).toEqual([
        NEW_EVENT_SERVER_ID,
        NEW_EVENT_SERVER_ID,
      ]);
      // The transport observes the PUT before React commits the server UUID.
      expect(screen.getByTestId("active-event-id")).toHaveTextContent(NEW_EVENT_SERVER_ID);
    });
  });

  it("reloads only the targeted conflicted coverage while preserving other conflicts and guided drafts, and clears temp-ID no-coverage error once saved", async () => {
    let hasAddedPolicy = false;
    const createEventGate = deferred<Response>();

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        return jsonResponse(
          hasAddedPolicy
            ? [
                {
                  id: POLICY_A_ID,
                  insurer_name: "復原測試人壽",
                  policy_number_masked: "****1234",
                  effective_date: "2022-01-01",
                  status: "active",
                  created_at: "2026-12-30T00:00:00Z",
                },
              ]
            : [],
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        hasAddedPolicy = true;
        return jsonResponse(
          {
            id: POLICY_A_ID,
            insurer_name: "復原測試人壽",
            policy_number_masked: "****1234",
            effective_date: "2022-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse(
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["surgery"],
            display_name: "主約一",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse(
          hasAddedPolicy
            ? [
                {
                  id: COVERAGE_1_ID,
                  policy_id: POLICY_A_ID,
                  clause_version_id: null,
                  coverage_role: "main",
                  territory_categories: ["surgery"],
                  display_name: "主約一",
                  effective_date: "2022-01-01",
                  terminated_date: null,
                  sum_insured_note: null,
                  endorsement_note: null,
                  status: "active",
                  clause_readiness: "missing",
                  created_at: "2026-12-30T00:00:00Z",
                },
                {
                  id: COVERAGE_2_ID,
                  policy_id: POLICY_A_ID,
                  clause_version_id: null,
                  coverage_role: "rider",
                  territory_categories: ["hospitalization"],
                  display_name: "附約二",
                  effective_date: "2022-01-01",
                  terminated_date: null,
                  sum_insured_note: null,
                  endorsement_note: null,
                  status: "active",
                  clause_readiness: "missing",
                  created_at: "2026-12-30T00:00:00Z",
                },
              ]
            : [],
        );
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse(
          hasAddedPolicy
            ? [
                {
                  id: NEW_EVENT_SERVER_ID,
                  title: "無保單先打備忘事件",
                  keyword_query: "無保單先打備忘事件",
                  event_date_start: "2026-12-30",
                  event_date_end: null,
                  followup_date: null,
                  stage: "post_treatment",
                  created_at: "2026-12-30T00:00:00Z",
                },
              ]
            : [],
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/medical-events")) {
        return createEventGate.promise;
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        return jsonResponse({
          id: "88888888-8888-4888-8888-888888888888",
          medical_event_id: NEW_EVENT_SERVER_ID,
          cause_type: "accident",
          body_systems: ["eye"],
          care_setting: "unknown",
          location_type: "domestic",
          nhi_status: "nhi",
          domain_requirements_json: {},
          updated_at: "2026-12-30T00:01:00Z",
        });
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${NEW_EVENT_SERVER_ID}/comparison`)
      ) {
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: NEW_EVENT_SERVER_ID,
            title: "無保單先打備忘事件",
            keyword_query: "無保單先打備忘事件",
            event_date_start: "2026-12-30",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: null,
          clinical_facts: [],
          coverages: [
            {
              coverage: {
                id: COVERAGE_1_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: null,
                coverage_role: "main",
                territory_categories: ["surgery"],
                display_name: "主約一",
                effective_date: "2022-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "missing",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "復原測試人壽",
              policy_number_masked: "****1234",
              clause_version: null,
              excerpts: [],
              note: {
                id: NOTE_1_ID,
                medical_event_id: NEW_EVENT_SERVER_ID,
                coverage_id: COVERAGE_1_ID,
                reviewed: false,
                personal_memo: "伺服器最新備忘v5",
                version: 5,
                updated_at: "2026-12-30T00:05:00Z",
              },
              effective_at_event_notice: null,
            },
            {
              coverage: {
                id: COVERAGE_2_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: null,
                coverage_role: "rider",
                territory_categories: ["hospitalization"],
                display_name: "附約二",
                effective_date: "2022-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "missing",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "復原測試人壽",
              policy_number_masked: "****1234",
              clause_version: null,
              excerpts: [],
              note: {
                id: NOTE_2_ID,
                medical_event_id: NEW_EVENT_SERVER_ID,
                coverage_id: COVERAGE_2_ID,
                reviewed: false,
                personal_memo: "",
                version: 3,
                updated_at: "2026-12-30T00:05:00Z",
              },
              effective_at_event_notice: null,
            },
          ],
        });
      }
      if (
        method === "POST" &&
        url.endsWith(`/api/v1/medical-events/${NEW_EVENT_SERVER_ID}/notes`)
      ) {
        const body = JSON.parse(String(init?.body)) as {
          coverage_id: string;
          reviewed: boolean;
          personal_memo: string;
        };
        return jsonResponse(
          {
            id: body.coverage_id === COVERAGE_1_ID ? NOTE_1_ID : NOTE_2_ID,
            medical_event_id: NEW_EVENT_SERVER_ID,
            coverage_id: body.coverage_id,
            reviewed: body.reviewed,
            personal_memo: body.personal_memo,
            version: 1,
            updated_at: "2026-12-30T00:03:00Z",
          },
          201,
        );
      }
      if (
        method === "PUT" &&
        url.includes(`/api/v1/medical-events/${NEW_EVENT_SERVER_ID}/notes/`)
      ) {
        return jsonResponse(
          { detail: { message: "Conflict", current_version: 5 } },
          409,
        );
      }

      return jsonResponse({ detail: `Unexpected ${method} ${url}` }, 404);
    };

    function ReloadAndRecoveryProbe() {
      const ws = useV2Workspace();
      const activeEvent = ws.events[0];
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="note-save-state">{ws.noteSaveState}</div>
          <div data-testid="policy-count">{ws.policies.length}</div>
          <div data-testid="event-id">{activeEvent?.id ?? ""}</div>
          <div data-testid="event-cause">{activeEvent?.guided.cause ?? ""}</div>
          <div data-testid="event-memo">{activeEvent?.personalMemo ?? ""}</div>
          <div data-testid="reviewed-ids">
            {(activeEvent?.reviewedClauseIds ?? []).join(",")}
          </div>
          <div data-testid="conflict-cov">{ws.noteConflict?.coverageId ?? ""}</div>
          <button
            type="button"
            onClick={() => {
              const tempId = ws.startEventFromKeyword("無保單先打備忘事件");
              ws.updateEventMemo(tempId, "還沒建保單先打的備忘");
            }}
          >
            create-and-memo-without-cov
          </button>
          <button
            type="button"
            onClick={() =>
              ws.addPersonalPolicy({
                insurerName: "復原測試人壽",
                policyNumberMasked: "1234",
                effectiveDate: "2022-01-01",
                contractStatus: "active",
                role: "main",
                displayName: "主約一",
                territories: ["surgery"],
                sumInsuredLabel: "10萬",
                benefitFocus: "手術",
                clauseSourceType: null,
                clauseSourceValue: "",
              })
            }
          >
            add-policy
          </button>
          <button
            type="button"
            onClick={() =>
              ws.updateEventMemo(NEW_EVENT_SERVER_ID, "新增保單後重存備忘")
            }
          >
            save-memo-after-policy
          </button>
          <button
            type="button"
            onClick={() => {
              ws.toggleReviewedClause(NEW_EVENT_SERVER_ID, COVERAGE_1_ID);
              ws.toggleReviewedClause(NEW_EVENT_SERVER_ID, COVERAGE_2_ID);
            }}
          >
            trigger-both-conflicts
          </button>
          <button
            type="button"
            onClick={() =>
              ws.updateEventGuided(NEW_EVENT_SERVER_ID, { cause: "accident" })
            }
          >
            edit-guided-draft
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.reloadConflictedNote(NEW_EVENT_SERVER_ID, COVERAGE_1_ID);
            }}
          >
            reload-cov1
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-recovery"
        apiClient={apiClient}
      >
        <ReloadAndRecoveryProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });

    // 1. Create event & type memo while zero coverages exist -> no-coverage error stored under tempId.
    act(() => {
      screen.getByRole("button", { name: "create-and-memo-without-cov" }).click();
    });
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("error");

    // Resolve event creation -> add policy -> save memo again -> must recover from error to saved!
    createEventGate.resolve(
      jsonResponse(
        {
          id: NEW_EVENT_SERVER_ID,
          title: "無保單先打備忘事件",
          keyword_query: "無保單先打備忘事件",
          event_date_start: "2026-12-30",
          event_date_end: null,
          followup_date: null,
          stage: "pre_treatment",
          created_at: "2026-12-30T00:00:00Z",
        },
        201,
      ),
    );
    await waitFor(() => {
      expect(screen.getByTestId("event-id")).toHaveTextContent(NEW_EVENT_SERVER_ID);
    });

    act(() => {
      screen.getByRole("button", { name: "add-policy" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("policy-count")).toHaveTextContent("1");
    });

    act(() => {
      screen.getByRole("button", { name: "save-memo-after-policy" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("saved");
    });

    // 2. Seed coverage 2 note (POST -> v1), then trigger 409 conflicts on BOTH cov1 & cov2.
    act(() => {
      screen.getByRole("button", { name: "trigger-both-conflicts" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("conflict-cov")).toHaveTextContent(COVERAGE_1_ID);
    });
    // Second toggle on cov2 now PUTs and hits 409 as well.
    act(() => {
      screen.getByRole("button", { name: "trigger-both-conflicts" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("conflict");
    });

    // Edit guided draft, then reload ONLY cov1:
    // - cov1 conflict is cleared and cov1 memo/reviewed reconcile to server v5
    // - cov2 conflict remains active
    // - guided draft ("accident") is preserved!
    act(() => {
      screen.getByRole("button", { name: "edit-guided-draft" }).click();
      screen.getByRole("button", { name: "reload-cov1" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("conflict-cov")).toHaveTextContent(COVERAGE_2_ID);
    });
    expect(screen.getByTestId("note-save-state")).toHaveTextContent("conflict");
    expect(screen.getByTestId("event-cause")).toHaveTextContent("accident");
    expect(screen.getByTestId("event-memo")).toHaveTextContent("伺服器最新備忘v5");
    expect(screen.getByTestId("reviewed-ids")).not.toContainHTML(COVERAGE_1_ID);
  });

  it("protects concurrent memo edits during delayed conflict reload, isolates shared clause sections across coverages, preserves failed guided drafts on refresh, and blocks Demo writes", async () => {
    const reloadComparisonGate = deferred<Response>();
    let comparisonCalls = 0;
    let postPoliciesCalls = 0;
    const putNoteCalls: Array<{
      coverageId: string;
      expectedVersion: number;
      memo: string;
      reviewed: boolean;
    }> = [];

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        return jsonResponse([
          {
            id: POLICY_A_ID,
            insurer_name: "共用條款測試人壽",
            policy_number_masked: "****8888",
            effective_date: "2022-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        postPoliciesCalls += 1;
        return jsonResponse({ detail: "Should never be called in Demo" }, 500);
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: CLAUSE_ID,
            coverage_role: "main",
            territory_categories: ["hospitalization"],
            display_name: "主約（共用條款）",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "ready",
            created_at: "2026-12-30T00:00:00Z",
          },
          {
            id: COVERAGE_2_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: CLAUSE_ID,
            coverage_role: "rider",
            territory_categories: ["surgery"],
            display_name: "附約（共用條款）",
            effective_date: "2022-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "ready",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([
          {
            id: CLAUSE_ID,
            visibility: "public_catalog",
            insurer_name: "共用條款測試人壽",
            product_name: "共用條款",
            product_code: null,
            approval_doc_no: null,
            source_type: "official_url",
            source_url: "https://example.com/shared.pdf",
            source_url_is_official: true,
            file_sha256: null,
            total_pages: 5,
            current_revision: 1,
            readiness_status: "ready",
            parse_warnings_json: [],
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/clause-versions/${CLAUSE_ID}/sections`)
      ) {
        return jsonResponse([
          {
            id: SECTION_ID,
            clause_version_id: CLAUSE_ID,
            revision: 1,
            visibility: "public_catalog",
            section_no: "第 5 條",
            section_type: "benefit",
            body_system_tags: ["eye"],
            page_start: 2,
            page_end: 2,
            verbatim_text: "共用條文原文。",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "共用條款事件",
            keyword_query: null,
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)
      ) {
        comparisonCalls += 1;
        if (comparisonCalls === 2) {
          return reloadComparisonGate.promise;
        }
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "共用條款事件",
            keyword_query: null,
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: {
            id: "88888888-8888-4888-8888-888888888888",
            medical_event_id: EVENT_ID,
            cause_type: "illness",
            body_systems: ["eye"],
            care_setting: "outpatient_visit",
            location_type: "domestic",
            nhi_status: "nhi",
            domain_requirements_json: {},
            updated_at: "2026-12-30T00:00:00Z",
          },
          clinical_facts: [],
          coverages: [
            {
              coverage: {
                id: COVERAGE_1_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: CLAUSE_ID,
                coverage_role: "main",
                territory_categories: ["hospitalization"],
                display_name: "主約（共用條款）",
                effective_date: "2022-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "ready",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "共用條款測試人壽",
              policy_number_masked: "****8888",
              clause_version: null,
              excerpts: [
                {
                  id: SECTION_ID,
                  clause_version_id: CLAUSE_ID,
                  revision: 1,
                  visibility: "public_catalog",
                  section_no: "第 5 條",
                  section_type: "benefit",
                  body_system_tags: ["eye"],
                  page_start: 2,
                  page_end: 2,
                  verbatim_text: "共用條文原文。",
                },
              ],
              note: {
                id: NOTE_1_ID,
                medical_event_id: EVENT_ID,
                coverage_id: COVERAGE_1_ID,
                reviewed: true,
                personal_memo: "主約舊備忘",
                version: 1,
                updated_at: "2026-12-30T00:00:00Z",
              },
              effective_at_event_notice: null,
            },
            {
              coverage: {
                id: COVERAGE_2_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: CLAUSE_ID,
                coverage_role: "rider",
                territory_categories: ["surgery"],
                display_name: "附約（共用條款）",
                effective_date: "2022-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "ready",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "共用條款測試人壽",
              policy_number_masked: "****8888",
              clause_version: null,
              excerpts: [
                {
                  id: SECTION_ID,
                  clause_version_id: CLAUSE_ID,
                  revision: 1,
                  visibility: "public_catalog",
                  section_no: "第 5 條",
                  section_type: "benefit",
                  body_system_tags: ["eye"],
                  page_start: 2,
                  page_end: 2,
                  verbatim_text: "共用條文原文。",
                },
              ],
              note: {
                id: NOTE_2_ID,
                medical_event_id: EVENT_ID,
                coverage_id: COVERAGE_2_ID,
                reviewed: false,
                personal_memo: "",
                version: 1,
                updated_at: "2026-12-30T00:00:00Z",
              },
              effective_at_event_notice: null,
            },
          ],
        });
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        return jsonResponse({ detail: "Guided PUT failed" }, 500);
      }
      if (
        method === "PUT" &&
        url.includes(`/api/v1/medical-events/${EVENT_ID}/notes/`)
      ) {
        const covId = url.split("/notes/")[1]!;
        const body = JSON.parse(String(init?.body)) as {
          expected_version: number;
          reviewed: boolean;
          personal_memo: string;
        };
        putNoteCalls.push({
          coverageId: covId,
          expectedVersion: body.expected_version,
          memo: body.personal_memo,
          reviewed: body.reviewed,
        });
        if (covId === COVERAGE_1_ID && body.expected_version === 1) {
          return jsonResponse(
            { detail: { message: "Conflict", current_version: 3 } },
            409,
          );
        }
        return jsonResponse({
          id: covId === COVERAGE_1_ID ? NOTE_1_ID : NOTE_2_ID,
          medical_event_id: EVENT_ID,
          coverage_id: covId,
          reviewed: body.reviewed,
          personal_memo: body.personal_memo,
          version: body.expected_version + 1,
          updated_at: "2026-12-30T00:05:00Z",
        });
      }
      return jsonResponse([]);
    };

    function RaceAndDemoProbe() {
      const ws = useV2Workspace();
      const ev = ws.events[0];
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="demo-mode">{ws.isDemoMode ? "demo" : "personal"}</div>
          <div data-testid="note-save-state">{ws.noteSaveState}</div>
          <div data-testid="event-memo">{ev?.personalMemo ?? ""}</div>
          <div data-testid="event-cause">{ev?.guided.cause ?? ""}</div>
          <div data-testid="reviewed-ids">
            {(ev?.reviewedClauseIds ?? []).join(",")}
          </div>
          <button
            type="button"
            onClick={() => ws.toggleReviewedClause(EVENT_ID, SECTION_ID, COVERAGE_2_ID)}
          >
            toggle-cov2-shared-section
          </button>
          <button
            type="button"
            onClick={() => ws.updateEventMemo(EVENT_ID, "會觸發409的舊版編輯")}
          >
            trigger-cov1-conflict
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.reloadConflictedNote(EVENT_ID, COVERAGE_1_ID);
            }}
          >
            start-delayed-reload
          </button>
          <button
            type="button"
            onClick={() => ws.updateEventMemo(EVENT_ID, "重載期間輸入的新草稿")}
          >
            edit-during-reload
          </button>
          <button
            type="button"
            onClick={() => ws.updateEventGuided(EVENT_ID, { cause: "accident" })}
          >
            fail-guided-edit
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.refreshFromServer();
            }}
          >
            public-refresh
          </button>
          <button type="button" onClick={() => ws.setDemoMode(true)}>
            enter-demo
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.addPersonalPolicy({
                insurerName: "Demo不該寫入人壽",
                policyNumberMasked: "1234",
                effectiveDate: "2024-01-01",
                contractStatus: "active",
                role: "main",
                displayName: "Demo測試",
                territories: ["life"],
                sumInsuredLabel: "10萬",
                benefitFocus: "壽險",
                clauseSourceType: null,
                clauseSourceValue: "",
              });
            }}
          >
            add-policy-in-demo
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-race"
        apiClient={apiClient}
      >
        <RaceAndDemoProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });

    // 1. Shared section ID across cov1 (reviewed=true) and cov2 (reviewed=false):
    // toggling cov2 with explicit coverageId must target cov2 and leave cov1 reviewed intact.
    expect(screen.getByTestId("reviewed-ids")).toHaveTextContent(COVERAGE_1_ID);
    act(() => {
      screen.getByRole("button", { name: "toggle-cov2-shared-section" }).click();
    });
    await waitFor(() => {
      expect(putNoteCalls).toHaveLength(1);
    });
    expect(putNoteCalls[0]?.coverageId).toBe(COVERAGE_2_ID);
    expect(screen.getByTestId("reviewed-ids")).toHaveTextContent(
      `${COVERAGE_1_ID},${COVERAGE_2_ID}`,
    );

    // 2. Trigger 409 on cov1, start delayed reload, then attempt edit BEFORE reload GET finishes:
    // edits while conflicted/reloading must be BLOCKED (never bypass 409 or overwrite unseen v3).
    act(() => {
      screen.getByRole("button", { name: "trigger-cov1-conflict" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("conflict");
    });
    const putsBeforeReload = putNoteCalls.length;
    act(() => {
      screen.getByRole("button", { name: "start-delayed-reload" }).click();
      screen.getByRole("button", { name: "edit-during-reload" }).click();
    });
    expect(putNoteCalls).toHaveLength(putsBeforeReload);

    // Resolve delayed reload GET with server v3 ("伺服器v3舊字"):
    // UI reconciles to exact server v3, conflict clears, and STILL no bypass PUT was sent.
    reloadComparisonGate.resolve(
      jsonResponse({
        boundary_notice: "僅供參考",
        event: {
          id: EVENT_ID,
          title: "共用條款事件",
          keyword_query: null,
          event_date_start: "2026-05-01",
          event_date_end: null,
          followup_date: null,
          stage: "post_treatment",
          created_at: "2026-12-30T00:00:00Z",
        },
        guided_context: null,
        clinical_facts: [],
        coverages: [
          {
            coverage: {
              id: COVERAGE_1_ID,
              policy_id: POLICY_A_ID,
              clause_version_id: CLAUSE_ID,
              coverage_role: "main",
              territory_categories: ["hospitalization"],
              display_name: "主約（共用條款）",
              effective_date: "2022-01-01",
              terminated_date: null,
              sum_insured_note: null,
              endorsement_note: null,
              status: "active",
              clause_readiness: "ready",
              created_at: "2026-12-30T00:00:00Z",
            },
            insurer_name: "共用條款測試人壽",
            policy_number_masked: "****8888",
            clause_version: null,
            excerpts: [],
            note: {
              id: NOTE_1_ID,
              medical_event_id: EVENT_ID,
              coverage_id: COVERAGE_1_ID,
              reviewed: true,
              personal_memo: "伺服器v3舊字",
              version: 3,
              updated_at: "2026-12-30T00:04:00Z",
            },
            effective_at_event_notice: null,
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("event-memo")).toHaveTextContent("伺服器v3舊字");
    });
    expect(putNoteCalls).toHaveLength(putsBeforeReload);

    // After reload completes and user sees v3, a new edit saves cleanly on v3 -> v4.
    act(() => {
      screen.getByRole("button", { name: "edit-during-reload" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("note-save-state")).toHaveTextContent("saved");
    });
    expect(putNoteCalls[putNoteCalls.length - 1]).toEqual({
      coverageId: COVERAGE_1_ID,
      expectedVersion: 3,
      memo: "重載期間輸入的新草稿",
      reviewed: true,
    });

    // 3. Failed guided PUT must be protected against subsequent public refreshFromServer().
    act(() => {
      screen.getByRole("button", { name: "fail-guided-edit" }).click();
    });
    expect(screen.getByTestId("event-cause")).toHaveTextContent("accident");
    act(() => {
      screen.getByRole("button", { name: "public-refresh" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });
    expect(screen.getByTestId("event-cause")).toHaveTextContent("accident");

    // 4. Signed-in user switching to Demo mode: addPersonalPolicy must NOT write to backend or exit Demo.
    act(() => {
      screen.getByRole("button", { name: "enter-demo" }).click();
    });
    expect(screen.getByTestId("demo-mode")).toHaveTextContent("demo");
    act(() => {
      screen.getByRole("button", { name: "add-policy-in-demo" }).click();
    });
    await Promise.resolve();
    expect(postPoliciesCalls).toBe(0);
    expect(screen.getByTestId("demo-mode")).toHaveTextContent("demo");
  });

  it("signs in through AppShell with Better Auth Passkey, syncs via cookie and revokes on logout", async () => {
    const seenAuthHeaders: Array<string | null> = [];
    const authRequests: string[] = [];
    vi.stubGlobal("scrollTo", vi.fn());
    const bytes = Uint8Array.of(1, 2, 3).buffer;
    vi.stubGlobal("PublicKeyCredential", class {});
    vi.stubGlobal("navigator", Object.create(window.navigator, {
      credentials: { value: {
        create: vi.fn(),
        get: vi.fn(async () => ({
          id: "AQID", rawId: bytes, type: "public-key",
          response: { authenticatorData: bytes, clientDataJSON: bytes, signature: bytes },
          getClientExtensionResults: () => ({}),
        })),
      } },
    }));
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      seenAuthHeaders.push(new Headers(init?.headers).get("Authorization"));
      if (url.includes("/api/auth/")) authRequests.push(new URL(url).pathname);
      if (url.endsWith("/passkey/generate-authenticate-options")) return jsonResponse({ challenge: "AQID" });
      if (url.endsWith("/passkey/verify-authentication")) {
        return jsonResponse({ session: { id: "session" }, user: { id: "user-1", email: "user@example.com" } });
      }
      if (url.endsWith("/sign-out")) return jsonResponse({ success: true });
      if (url.endsWith("/api/v1/policies")) {
        return jsonResponse([
          {
            id: POLICY_A_ID,
            insurer_name: "線上登入驗證人壽",
            policy_number_masked: "****5566",
            effective_date: "2024-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      return jsonResponse([]);
    });

    function ShellProbe() {
      const ws = useV2Workspace();
      return (
        <AppShell showAppNav={false}>
          <div data-testid="shell-online">
            {ws.isAuthenticatedOnline ? "online" : "offline"}
          </div>
          <div data-testid="shell-insurer">
            {ws.policies[0]?.insurerName ?? ""}
          </div>
        </AppShell>
      );
    }

    const rootRoute = createRootRoute({
      component: () => (
        <V2WorkspaceProvider initialDemoMode>
          <Outlet />
        </V2WorkspaceProvider>
      ),
    });
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/",
      component: ShellProbe,
    });
    const authRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/auth",
      component: () => <AuthPage />,
    });
    const testRouter = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, authRoute]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });

    render(<RouterProvider router={testRouter} />);

    expect(await screen.findByTestId("shell-online")).toHaveTextContent(
      "offline",
    );
    fireEvent.click(screen.getByRole("link", { name: "登入／註冊" }));
    fireEvent.click(await screen.findByRole("button", { name: "使用 Passkey 登入" }));

    await waitFor(() => {
      expect(screen.getByTestId("shell-online")).toHaveTextContent("online");
    });
    await waitFor(() => {
      expect(screen.getByTestId("shell-insurer")).toHaveTextContent(
        "線上登入驗證人壽",
      );
    });
    expect(seenAuthHeaders.every((header) => header === null)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "帳號選單" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "登出" }));
    expect(
      await screen.findByRole("button", { name: "使用 Google 繼續" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(authRequests).toEqual([
      "/api/auth/passkey/generate-authenticate-options",
      "/api/auth/passkey/verify-authentication",
      "/api/auth/sign-out",
    ]));
  });

  it("isolates failed date PATCH, retries failed event writes, resumes partial policy creation without destructive DELETE, and prevents offline phantom duplicates", async () => {
    const deletedPolicyIds: string[] = [];
    let policyPostCount = 0;
    let coveragePostCount = 0;
    let datePatchAttempts = 0;
    let eventPostAttempts = 0;
    let addPolicyResult: boolean | null = null;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "日期失敗測試事件",
            keyword_query: null,
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)
      ) {
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "日期失敗測試事件",
            keyword_query: null,
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: null,
          clinical_facts: [],
          coverages: [],
        });
      }
      if (method === "PATCH" && url.endsWith(`/api/v1/medical-events/${EVENT_ID}`)) {
        datePatchAttempts += 1;
        if (datePatchAttempts === 1) {
          return jsonResponse({ detail: "Date patch failed" }, 500);
        }
        return jsonResponse({
          id: EVENT_ID,
          title: "日期失敗測試事件",
          keyword_query: null,
          event_date_start: "2026-09-09",
          event_date_end: null,
          followup_date: null,
          stage: "post_treatment",
          created_at: "2026-12-30T00:00:00Z",
        });
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        return jsonResponse({
          id: "88888888-8888-4888-8888-888888888888",
          medical_event_id: EVENT_ID,
          cause_type: "accident",
          body_systems: ["eye"],
          care_setting: "unknown",
          location_type: "domestic",
          nhi_status: "nhi",
          domain_requirements_json: {},
          updated_at: "2026-12-30T00:01:00Z",
        });
      }
      if (method === "POST" && url.endsWith("/api/v1/medical-events")) {
        eventPostAttempts += 1;
        if (eventPostAttempts === 1) {
          return jsonResponse({ detail: "Event POST failed" }, 500);
        }
        return jsonResponse(
          {
            id: NEW_EVENT_SERVER_ID,
            title: "POST失敗草稿事件",
            keyword_query: "POST失敗草稿事件",
            event_date_start: "2026-12-30",
            event_date_end: null,
            followup_date: null,
            stage: "pre_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        policyPostCount += 1;
        return jsonResponse(
          {
            id: POLICY_A_ID,
            insurer_name: "續建測試人壽",
            policy_number_masked: "****4321",
            effective_date: "2024-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/coverages")) {
        coveragePostCount += 1;
        if (coveragePostCount === 1) {
          return jsonResponse({ detail: "Coverage creation failed" }, 500);
        }
        return jsonResponse(
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["surgery"],
            display_name: "可續建的主約",
            effective_date: "2024-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
          201,
        );
      }
      if (method === "DELETE" && url.includes("/api/v1/policies/")) {
        deletedPolicyIds.push(url.split("/api/v1/policies/")[1]!);
        return new Response(null, { status: 204 });
      }
      return jsonResponse([]);
    };

    function FailureIsolationProbe() {
      const ws = useV2Workspace();
      const targetEv = ws.events.find((e) => e.id === EVENT_ID);
      return (
        <div>
          <div data-testid="sync-status">{ws.syncStatus}</div>
          <div data-testid="has-failed-writes">
            {ws.hasFailedEventWrites ? "yes" : "no"}
          </div>
          <div data-testid="event-count">{ws.events.length}</div>
          <div data-testid="event-date">{targetEv?.guided.eventDate ?? ""}</div>
          <button
            type="button"
            onClick={() => {
              ws.updateEventGuided(EVENT_ID, { eventDate: "2026-09-09" });
              ws.updateEventGuided(EVENT_ID, { cause: "accident" });
            }}
          >
            fail-date-then-succeed-guided
          </button>
          <button
            type="button"
            onClick={() => {
              ws.startEventFromKeyword("POST失敗草稿事件");
            }}
          >
            fail-create-event
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.refreshFromServer();
            }}
          >
            refresh-after-errors
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.retryFailedEventWrites();
            }}
          >
            retry-failed-writes
          </button>
          <button
            type="button"
            onClick={() => {
              void ws
                .addPersonalPolicy({
                  insurerName: "續建測試人壽",
                  policyNumberMasked: "4321",
                  effectiveDate: "2024-01-01",
                  contractStatus: "active",
                  role: "main",
                  displayName: "可續建的主約",
                  territories: ["surgery"],
                  sumInsuredLabel: "10萬",
                  benefitFocus: "手術",
                  clauseSourceType: null,
                  clauseSourceValue: "",
                })
                .then((res) => {
                  addPolicyResult = res;
                });
            }}
          >
            submit-resumable-policy
          </button>
        </div>
      );
    }

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });
    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-fail-iso"
        apiClient={apiClient}
      >
        <FailureIsolationProbe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });

    // 1. Date PATCH fails, then non-date guided PUT succeeds -> date error stays recorded,
    // and failed event POST stays protected across refreshFromServer().
    act(() => {
      screen
        .getByRole("button", { name: "fail-date-then-succeed-guided" })
        .click();
      screen.getByRole("button", { name: "fail-create-event" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("has-failed-writes")).toHaveTextContent("yes");
    });
    act(() => {
      screen.getByRole("button", { name: "refresh-after-errors" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-status")).toHaveTextContent("synced");
    });
    expect(screen.getByTestId("event-date")).toHaveTextContent("2026-09-09");
    expect(screen.getByTestId("event-count")).toHaveTextContent("2");

    // 2. Retrying failed writes succeeds for both date PATCH and event POST & clears hasFailedEventWrites.
    act(() => {
      screen.getByRole("button", { name: "retry-failed-writes" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("has-failed-writes")).toHaveTextContent("no");
    });
    expect(datePatchAttempts).toBe(2);
    expect(eventPostAttempts).toBe(2);

    // 3. Failed coverage creation returns false without destructive DELETE;
    // subsequent submit succeeds cleanly (UI loading lock prevents double-submit).
    act(() => {
      screen.getByRole("button", { name: "submit-resumable-policy" }).click();
    });
    await waitFor(() => {
      expect(coveragePostCount).toBe(1);
    });
    expect(deletedPolicyIds).toEqual([]);
    expect(addPolicyResult).toBe(false);

    act(() => {
      screen.getByRole("button", { name: "submit-resumable-policy" }).click();
    });
    await waitFor(() => {
      expect(coveragePostCount).toBe(2);
    });
    await waitFor(() => {
      expect(addPolicyResult).toBe(true);
    });
    expect(policyPostCount).toBe(2);
    expect(deletedPolicyIds).toEqual([]);
  });

  it("does not leave phantom offline policies in memory when localStorage write fails", async () => {
    Object.defineProperty(window, "localStorage", {
      value: {
        get length() {
          return 0;
        },
        clear: () => undefined,
        getItem: () => null,
        key: () => null,
        removeItem: () => undefined,
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
      configurable: true,
      writable: true,
    });

    let saveOk: boolean | null = null;
    function OfflineFailProbe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="offline-count">{ws.policies.length}</div>
          <div data-testid="offline-err">{ws.storageError ?? ""}</div>
          <button
            type="button"
            onClick={() => {
              void ws
                .addPersonalPolicy({
                  insurerName: "滿空間人壽",
                  policyNumberMasked: "1234",
                  effectiveDate: "2024-01-01",
                  contractStatus: "active",
                  role: "main",
                  displayName: "離線失敗主約",
                  territories: ["life"],
                  sumInsuredLabel: "10萬",
                  benefitFocus: "壽險",
                  clauseSourceType: null,
                  clauseSourceValue: "",
                })
                .then((ok) => {
                  saveOk = ok;
                });
            }}
          >
            offline-quota-fail
          </button>
        </div>
      );
    }

    render(
      <V2WorkspaceProvider initialDemoMode={false} initialAuthToken={null}>
        <OfflineFailProbe />
      </V2WorkspaceProvider>,
    );

    act(() => {
      screen.getByRole("button", { name: "offline-quota-fail" }).click();
    });
    await waitFor(() => {
      expect(saveOk).toBe(false);
    });
    expect(screen.getByTestId("offline-count")).toHaveTextContent("0");
    expect(screen.getByTestId("offline-err")).toHaveTextContent(
      /本機儲存空間寫入失敗/,
    );
  });

  it("guards in-flight event writes, serializes note retries with 409 conflict recovery, preserves syncError on remaining note errors, and refreshes policies on partial creation failure", async () => {
    const createEventGate = deferred<Response>();
    const retryNoteGate = deferred<Response>();
    let eventPostCalls = 0;
    let datePatchCalls = 0;
    let notePostCalls = 0;
    let inFlightNoteCalls = 0;
    let maxConcurrentNoteCalls = 0;
    let createdPartialPolicy = false;
    const PARTIAL_POLICY_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        const list = [
          {
            id: POLICY_A_ID,
            insurer_name: "主保單人壽",
            policy_number_masked: "****1234",
            effective_date: "2023-01-01",
            status: "active",
            created_at: "2026-12-30T00:00:00Z",
          },
        ];
        if (createdPartialPolicy) {
          list.push({
            id: PARTIAL_POLICY_ID,
            insurer_name: "部分建立人壽",
            policy_number_masked: "****8888",
            effective_date: "2026-01-01",
            status: "active",
            created_at: "2026-12-30T00:05:00Z",
          });
        }
        return jsonResponse(list);
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([
          {
            id: COVERAGE_1_ID,
            policy_id: POLICY_A_ID,
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["hospitalization"],
            display_name: "住院主約",
            effective_date: "2023-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([
          {
            id: EVENT_ID,
            title: "既有事件",
            keyword_query: "既有",
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
        ]);
      }
      if (
        method === "GET" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/comparison`)
      ) {
        return jsonResponse({
          boundary_notice: "僅供參考",
          event: {
            id: EVENT_ID,
            title: "既有事件",
            keyword_query: "既有",
            event_date_start: "2026-05-01",
            event_date_end: null,
            followup_date: null,
            stage: "post_treatment",
            created_at: "2026-12-30T00:00:00Z",
          },
          guided_context: null,
          clinical_facts: [],
          coverages: [
            {
              coverage: {
                id: COVERAGE_1_ID,
                policy_id: POLICY_A_ID,
                clause_version_id: null,
                coverage_role: "main",
                territory_categories: ["hospitalization"],
                display_name: "住院主約",
                effective_date: "2023-01-01",
                terminated_date: null,
                sum_insured_note: null,
                endorsement_note: null,
                status: "active",
                clause_readiness: "missing",
                created_at: "2026-12-30T00:00:00Z",
              },
              insurer_name: "主保單人壽",
              policy_number_masked: "****1234",
              clause_version: null,
              excerpts: [],
              note: null,
              effective_at_event_notice: null,
            },
          ],
        });
      }
      if (method === "POST" && url.endsWith("/api/v1/medical-events")) {
        eventPostCalls += 1;
        if (eventPostCalls === 1) {
          return createEventGate.promise;
        }
        return jsonResponse(
          {
            id: NEW_EVENT_SERVER_ID,
            title: "住院檢查",
            keyword_query: "住院檢查",
            event_date_start: "2026-12-30",
            event_date_end: null,
            followup_date: null,
            stage: "pre_treatment",
            created_at: "2026-12-30T00:02:00Z",
          },
          201,
        );
      }
      if (method === "PUT" && url.endsWith("/guided-context")) {
        return jsonResponse({
          id: "88888888-8888-4888-8888-888888888888",
          medical_event_id: NEW_EVENT_SERVER_ID,
          cause_type: "illness",
          body_systems: ["systemic_other"],
          care_setting: "inpatient",
          location_type: "domestic",
          nhi_status: "nhi",
          domain_requirements_json: {},
          updated_at: "2026-12-30T00:02:00Z",
        });
      }
      if (method === "PATCH" && url.endsWith(`/api/v1/medical-events/${EVENT_ID}`)) {
        datePatchCalls += 1;
        if (datePatchCalls === 1) {
          return jsonResponse({ detail: "Date transient failure" }, 503);
        }
        return jsonResponse({
          id: EVENT_ID,
          title: "既有事件",
          keyword_query: "既有",
          event_date_start: "2026-06-01",
          event_date_end: null,
          followup_date: null,
          stage: "post_treatment",
          created_at: "2026-12-30T00:00:00Z",
        });
      }
      if (
        method === "POST" &&
        url.endsWith(`/api/v1/medical-events/${EVENT_ID}/notes`)
      ) {
        return jsonResponse({ detail: "Existing event note failure" }, 503);
      }
      if (
        method === "POST" &&
        url.endsWith(`/api/v1/medical-events/${NEW_EVENT_SERVER_ID}/notes`)
      ) {
        notePostCalls += 1;
        inFlightNoteCalls += 1;
        maxConcurrentNoteCalls = Math.max(
          maxConcurrentNoteCalls,
          inFlightNoteCalls,
        );
        try {
          if (notePostCalls === 1) {
            return await retryNoteGate.promise;
          }
          return jsonResponse(
            { detail: { message: "Conflict", current_version: 7 } },
            409,
          );
        } finally {
          inFlightNoteCalls -= 1;
        }
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        createdPartialPolicy = true;
        return jsonResponse(
          {
            id: PARTIAL_POLICY_ID,
            insurer_name: "部分建立人壽",
            policy_number_masked: "****8888",
            effective_date: "2026-01-01",
            status: "active",
            created_at: "2026-12-30T00:05:00Z",
          },
          201,
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse({ detail: "Coverage insert failed" }, 500);
      }
      return jsonResponse({ detail: `Unexpected ${method} ${url}` }, 404);
    };

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });

    let createdTempId = "";
    function Round8Probe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="r8-sync">{ws.syncStatus}</div>
          <div data-testid="r8-unsaved">
            {ws.hasUnsavedOnlineWork ? "yes" : "no"}
          </div>
          <div data-testid="r8-err">{ws.syncError ?? ""}</div>
          <div data-testid="r8-note-state">{ws.noteSaveState}</div>
          <div data-testid="r8-conflict-ver">
            {ws.noteConflict?.currentVersion ?? ""}
          </div>
          <div data-testid="r8-policies">
            {ws.policies.map((p) => p.insurerName).join(",")}
          </div>
          <button
            type="button"
            onClick={() => {
              createdTempId = ws.startEventFromKeyword("住院檢查");
            }}
          >
            start-event
          </button>
          <button
            type="button"
            onClick={() => ws.updateEventMemo(createdTempId, "待重試備忘")}
          >
            edit-temp-memo
          </button>
          <button
            type="button"
            onClick={() =>
              ws.updateEventMemo(NEW_EVENT_SERVER_ID, "並行新備忘")
            }
          >
            edit-server-memo
          </button>
          <button
            type="button"
            onClick={() => {
              ws.updateEventGuided(EVENT_ID, { eventDate: "2026-06-01" });
              ws.updateEventMemo(EVENT_ID, "既有事件失敗備忘");
            }}
          >
            fail-date-and-note
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.retryFailedEventWrites();
            }}
          >
            retry-all
          </button>
          <button
            type="button"
            onClick={() => {
              void ws.addPersonalPolicy({
                insurerName: "部分建立人壽",
                policyNumberMasked: "8888",
                effectiveDate: "2026-01-01",
                contractStatus: "active",
                role: "main",
                displayName: "失敗保障",
                territories: ["life"],
                sumInsuredLabel: "100萬",
                benefitFocus: "壽險",
                clauseSourceType: null,
                clauseSourceValue: "",
              });
            }}
          >
            partial-policy
          </button>
        </div>
      );
    }

    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-r8"
        apiClient={apiClient}
      >
        <Round8Probe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("r8-sync")).toHaveTextContent("synced");
    });
    expect(screen.getByTestId("r8-unsaved")).toHaveTextContent("no");

    // 1. In-flight event creation immediately sets hasUnsavedOnlineWork = true.
    act(() => {
      screen.getByRole("button", { name: "start-event" }).click();
    });
    expect(screen.getByTestId("r8-unsaved")).toHaveTextContent("yes");

    // Fail initial create, then edit memo while failed so it is queued for retry.
    createEventGate.resolve(
      jsonResponse({ detail: "Create transient fail" }, 503),
    );
    await waitFor(() => {
      expect(screen.getByTestId("r8-err")).toHaveTextContent(
        /後端資料庫目前暫時無法連線|Create transient fail/,
      );
    });
    act(() => {
      screen.getByRole("button", { name: "edit-temp-memo" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("r8-note-state")).toHaveTextContent("error");
    });

    // 2. Also trigger a failed date PATCH and failed note POST on EVENT_ID.
    act(() => {
      screen.getByRole("button", { name: "fail-date-and-note" }).click();
    });
    await waitFor(() => {
      expect(datePatchCalls).toBe(1);
    });

    // 3. Retry all failed writes -> retryNoteGate pauses the retried note write on noteQueueRef.
    act(() => {
      screen.getByRole("button", { name: "retry-all" }).click();
    });
    await waitFor(() => {
      expect(notePostCalls).toBe(1);
    });

    // Concurrent new memo edit on the same coverage must wait behind retryNoteGate (never parallel).
    act(() => {
      screen.getByRole("button", { name: "edit-server-memo" }).click();
    });
    await Promise.resolve();
    expect(maxConcurrentNoteCalls).toBe(1);

    // Resolve retried note with 409 -> populates noteConflict (currentVersion: 7) and preserves syncError.
    retryNoteGate.resolve(
      jsonResponse(
        { detail: { message: "Conflict", current_version: 7 } },
        409,
      ),
    );
    await waitFor(() => {
      expect(screen.getByTestId("r8-conflict-ver")).toHaveTextContent("7");
    });
    expect(screen.getByTestId("r8-note-state")).toHaveTextContent("conflict");
    expect(maxConcurrentNoteCalls).toBe(1);
    // syncError must NOT be wiped because EVENT_ID still has a note error / conflict exists.
    expect(screen.getByTestId("r8-err").textContent).not.toBe("");

    // 4. Partial policy creation failure refreshes server policies so the created policy is visible.
    act(() => {
      screen.getByRole("button", { name: "partial-policy" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("r8-policies")).toHaveTextContent(
        "部分建立人壽",
      );
    });
    expect(screen.getByTestId("r8-err")).toHaveTextContent(
      /保單主檔已建立.*列表已重新整理/,
    );
  });

  it("tracks in-flight policy/clause writes in hasUnsavedOnlineWork and reports failed refresh honestly after partial policy creation", async () => {
    const policyPostGate = deferred<Response>();
    let listPoliciesCalls = 0;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        listPoliciesCalls += 1;
        if (listPoliciesCalls === 1) {
          return jsonResponse([]);
        }
        return jsonResponse({ detail: "Refresh failed" }, 503);
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([]);
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        return policyPostGate.promise;
      }
      if (method === "POST" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse({ detail: "Coverage failed" }, 500);
      }
      return jsonResponse({ detail: `Unexpected ${method} ${url}` }, 404);
    };

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });

    function Round9Probe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="r9-sync">{ws.syncStatus}</div>
          <div data-testid="r9-unsaved">
            {ws.hasUnsavedOnlineWork ? "yes" : "no"}
          </div>
          <div data-testid="r9-err">{ws.syncError ?? ""}</div>
          <button
            type="button"
            onClick={() => {
              void ws.addPersonalPolicy({
                insurerName: "刷新失敗人壽",
                policyNumberMasked: "7777",
                effectiveDate: "2026-01-01",
                contractStatus: "active",
                role: "main",
                displayName: "失敗保障",
                territories: ["life"],
                sumInsuredLabel: "100萬",
                benefitFocus: "壽險",
                clauseSourceType: null,
                clauseSourceValue: "",
              });
            }}
          >
            create-policy-refresh-fail
          </button>
        </div>
      );
    }

    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-r9"
        apiClient={apiClient}
      >
        <Round9Probe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("r9-sync")).toHaveTextContent("synced");
    });
    expect(screen.getByTestId("r9-unsaved")).toHaveTextContent("no");

    act(() => {
      screen.getByRole("button", { name: "create-policy-refresh-fail" }).click();
    });
    // While POST /policies is in flight, hasUnsavedOnlineWork must be true.
    expect(screen.getByTestId("r9-unsaved")).toHaveTextContent("yes");

    policyPostGate.resolve(
      jsonResponse(
        {
          id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          insurer_name: "刷新失敗人壽",
          policy_number_masked: "****7777",
          effective_date: "2026-01-01",
          status: "active",
          created_at: "2026-12-30T00:05:00Z",
        },
        201,
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("r9-err")).toHaveTextContent(
        /列表重新整理失敗/,
      );
    });
    expect(screen.getByTestId("r9-err")).not.toHaveTextContent(
      /列表已重新整理/,
    );
    expect(screen.getByTestId("r9-unsaved")).toHaveTextContent("no");
  });

  it("informs user that policy and coverage were created when post-create refresh fails", async () => {
    let listPoliciesCalls = 0;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/api/v1/policies")) {
        listPoliciesCalls += 1;
        if (listPoliciesCalls === 1) {
          return jsonResponse([]);
        }
        return jsonResponse({ detail: "Post-create refresh failed" }, 503);
      }
      if (method === "GET" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/clause-versions")) {
        return jsonResponse([]);
      }
      if (method === "GET" && url.endsWith("/api/v1/medical-events")) {
        return jsonResponse([]);
      }
      if (method === "POST" && url.endsWith("/api/v1/policies")) {
        return jsonResponse(
          {
            id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            insurer_name: "建立成功刷新失敗人壽",
            policy_number_masked: "****6666",
            effective_date: "2026-01-01",
            status: "active",
            created_at: "2026-12-30T00:06:00Z",
          },
          201,
        );
      }
      if (method === "POST" && url.endsWith("/api/v1/coverages")) {
        return jsonResponse(
          {
            id: "12345678-1234-4234-8234-1234567890ab",
            policy_id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            clause_version_id: null,
            coverage_role: "main",
            territory_categories: ["life"],
            display_name: "成功保障",
            effective_date: "2026-01-01",
            terminated_date: null,
            sum_insured_note: null,
            endorsement_note: null,
            status: "active",
            clause_readiness: "missing",
            created_at: "2026-12-30T00:06:00Z",
          },
          201,
        );
      }
      return jsonResponse({ detail: `Unexpected ${method} ${url}` }, 404);
    };

    const apiClient = createApiClient({
      baseUrl: "http://api.test",
      fetchFn: fetchMock,
    });

    let addResult: boolean | null = null;
    function Round10Probe() {
      const ws = useV2Workspace();
      return (
        <div>
          <div data-testid="r10-sync">{ws.syncStatus}</div>
          <div data-testid="r10-err">{ws.syncError ?? ""}</div>
          <button
            type="button"
            onClick={() => {
              void ws
                .addPersonalPolicy({
                  insurerName: "建立成功刷新失敗人壽",
                  policyNumberMasked: "6666",
                  effectiveDate: "2026-01-01",
                  contractStatus: "active",
                  role: "main",
                  displayName: "成功保障",
                  territories: ["life"],
                  sumInsuredLabel: "100萬",
                  benefitFocus: "壽險",
                  clauseSourceType: null,
                  clauseSourceValue: "",
                })
                .then((ok) => {
                  addResult = ok;
                });
            }}
          >
            create-ok-refresh-fail
          </button>
        </div>
      );
    }

    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-r10"
        apiClient={apiClient}
      >
        <Round10Probe />
      </V2WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("r10-sync")).toHaveTextContent("synced");
    });

    act(() => {
      screen.getByRole("button", { name: "create-ok-refresh-fail" }).click();
    });
    await waitFor(() => {
      expect(addResult).toBe(true);
    });
    expect(screen.getByTestId("r10-err")).toHaveTextContent(
      /保單與保障項目已建立，但列表重新整理失敗/,
    );
  });
});
