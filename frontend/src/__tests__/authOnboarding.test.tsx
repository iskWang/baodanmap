import "@testing-library/jest-dom/vitest";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthClientError, createAuthClient, type AuthClient, type AuthSessionResult } from "../lib/authClient";
import { COOKIE_SESSION_TOKEN } from "../lib/apiClient";
import { RequireAuthOrTour } from "../router";
import { AuthPage, sanitizeRedirectPath } from "../routes/auth";
import { CoverageMapPage } from "../routes/index";
import {
  AUTH_LOGOUT_SYNC_KEY,
  AUTH_SESSION_SYNC_KEY,
  V2WorkspaceProvider,
  useV2Workspace,
} from "../state/v2WorkspaceState";

function createStubAuthClient(
  overrides: Partial<AuthClient> = {},
): AuthClient {
  return {
    isPasskeySupported: () => true,
    getSession: vi.fn(async () => null),
    signInWithGoogle: vi.fn(async () => undefined),
    signInWithPasskey: vi.fn(async () => ({ userId: "owner-a", email: "user@example.com" })),
    addPasskey: vi.fn(async (name?: string) => ({ id: "new", name: name ?? null })),
    listPasskeys: vi.fn(async () => [{ id: "old", name: "舊手機" }]),
    deletePasskey: vi.fn(async () => undefined),
    signOut: vi.fn(async () => true),
    ...overrides,
  };
}

function renderAuthApp(options?: {
  readonly authClient?: AuthClient;
  readonly initialPath?: string;
  readonly bootstrap?: boolean;
}) {
  const client = options?.authClient ?? createStubAuthClient();
  const rootRoute = createRootRoute({
    component: () => (
      <V2WorkspaceProvider authClient={client} initialDemoMode={options?.bootstrap ? undefined : false}>
        <Outlet />
      </V2WorkspaceProvider>
    ),
  });
  const authRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/auth",
    component: AuthPage,
  });
  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <RequireAuthOrTour>
        <CoverageMapPage showAppNav />
      </RequireAuthOrTour>
    ),
  });
  const testRouter = createRouter({
    routeTree: rootRoute.addChildren([authRoute, homeRoute]),
    history: createMemoryHistory({
      initialEntries: [options?.initialPath ?? "/auth"],
    }),
  });
  render(<RouterProvider router={testRouter} />);
  return testRouter;
}

describe("BaoDanMap Auth Entry & Onboarding Tour", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
    vi.stubGlobal("scrollTo", vi.fn());
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("validates redirectTo paths strictly to prevent open redirects", () => {
    expect(sanitizeRedirectPath("/policies")).toBe("/policies");
    expect(sanitizeRedirectPath("/events/all")).toBe("/events/all");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/");
    expect(sanitizeRedirectPath("https://evil.example")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/");
    expect(sanitizeRedirectPath("/%2Fevil.example")).toBe("/");
    expect(sanitizeRedirectPath("/events/../auth")).toBe("/");
    expect(sanitizeRedirectPath("/auth/callback")).toBe("/");
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeRedirectPath("/auth?redirectTo=/")).toBe("/");
    expect(sanitizeRedirectPath(undefined)).toBe("/");
  });

  it("sends Google the local return path and uses /auth for OAuth errors", async () => {
    const send = vi.fn<typeof fetch>(async () => Response.json({ url: "https://accounts.google.com/", redirect: false }));
    renderAuthApp({
      initialPath: "/auth?redirectTo=%2Fpolicies",
      authClient: createAuthClient({ fetchFn: send }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "使用 Google 繼續" }));
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    const [url, init] = send.mock.calls[0]!;
    expect(String(url)).toBe(`${window.location.origin}/api/auth/sign-in/social`);
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      provider: "google", callbackURL: "/policies", errorCallbackURL: "/auth",
    });
  });

  it.each(["unable_to_create_user", "unable_to_create_session", "allowlist_denied"])(
    "explains an OAuth allowlist failure (%s) without showing sensitive callback data",
    async (error) => {
      renderAuthApp({ initialPath: `/auth?error=${error}&error_description=private@example.com` });
      expect(await screen.findByRole("alert")).toHaveTextContent("受邀");
      expect(document.body).not.toHaveTextContent("private@example.com");
    },
  );

  it("never echoes unknown OAuth errors", async () => {
    renderAuthApp({ initialPath: "/auth?error=private@example.com" });
    expect(await screen.findByRole("alert")).toHaveTextContent("驗證未完成");
    expect(document.body).not.toHaveTextContent("private@example.com");
  });

  it("waits for an OAuth cookie session before redirecting a protected route", async () => {
    let resolve!: (session: AuthSessionResult) => void;
    const pending = new Promise<AuthSessionResult>((done) => { resolve = done; });
    const authClient = createStubAuthClient({ getSession: vi.fn(() => pending) });
    const router = renderAuthApp({ initialPath: "/", authClient, bootstrap: true });
    expect(await screen.findByRole("status")).toHaveTextContent("正在確認登入狀態");
    expect(router.state.location.pathname).toBe("/");
    await act(async () => resolve({ userId: "owner-a", email: "member@example.com" }));
    expect(await screen.findByRole("button", { name: "帳號選單" })).toHaveTextContent("member@example.com");
    expect(authClient.getSession).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe("/");
  });

  it("reads the Better Auth user id without a JSON session credential", async () => {
    const auth = createAuthClient({ fetchFn: async () => Response.json({
      session: { id: "s", userId: "owner-a" },
      user: { id: "owner-a", email: "a@example.com" },
    }) });
    await expect(auth.getSession()).resolves.toEqual({ userId: "owner-a", email: "a@example.com" });
  });

  it("rechecks opaque signals, keeps same-account drafts, and clears A before editing as B", async () => {
    const ownerA = { userId: "owner-a", email: "a@example.com" };
    const ownerB = { userId: "owner-b", email: "b@example.com" };
    const getSession = vi.fn<AuthClient["getSession"]>()
      .mockResolvedValueOnce(ownerA).mockResolvedValueOnce(ownerA)
      .mockResolvedValueOnce(ownerB).mockResolvedValueOnce(null);
    const send = vi.fn<typeof fetch>(async (_url, init) =>
      init?.method === "POST" ? Response.json({}, { status: 409 }) : Response.json([]),
    );
    vi.stubGlobal("fetch", send);
    const post = vi.spyOn(BroadcastChannel.prototype, "postMessage");
    function Probe() {
      const ws = useV2Workspace();
      return (
        <>
          <span data-testid="account">{ws.authUserId ?? "signed-out"}:{ws.authEmail}</span>
          <span data-testid="sync">{ws.syncStatus}</span>
          <input aria-label="local draft" />
          <input aria-label="query" value={ws.homeKeyword} onChange={(e) => ws.setHomeKeyword(e.target.value)} />
          <button onClick={() => ws.startEventFromKeyword("新事件")}>create</button>
        </>
      );
    }
    render(
      <V2WorkspaceProvider authClient={createStubAuthClient({ getSession })}>
        <Probe />
      </V2WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("sync")).toHaveTextContent("synced"));
    expect(screen.getByTestId("account")).toHaveTextContent("owner-a:a@example.com");
    const signal = window.localStorage.getItem(AUTH_SESSION_SYNC_KEY);
    expect(signal).toBeTruthy();
    expect(signal).not.toMatch(/owner-a|a@example\.com/);
    expect(post).toHaveBeenCalledWith({
      type: "session_changed", senderId: expect.any(String), eventId: signal,
    });
    expect(JSON.stringify(post.mock.calls)).not.toMatch(/owner-a|a@example\.com/);
    fireEvent.change(screen.getByLabelText("query"), { target: { value: "A search" } });
    fireEvent.change(screen.getByLabelText("local draft"), { target: { value: "A draft" } });
    const notify = async (eventId: string) => {
      await act(async () => {
        window.dispatchEvent(new StorageEvent("storage", { key: AUTH_SESSION_SYNC_KEY, newValue: eventId }));
      });
    };
    await notify("sibling:1");
    expect(screen.getByLabelText("query")).toHaveValue("A search");
    expect(screen.getByLabelText("local draft")).toHaveValue("A draft");
    await act(async () => {
      const channel = new BroadcastChannel("baodanmap.auth_channel");
      channel.postMessage({ type: "session_changed", senderId: "sibling", eventId: "sibling:2" });
      channel.close();
    });
    await waitFor(() => expect(screen.getByTestId("account")).toHaveTextContent("owner-b:b@example.com"));
    await notify("sibling:2");
    expect(getSession).toHaveBeenCalledTimes(3);
    expect(window.localStorage.getItem(AUTH_SESSION_SYNC_KEY)).toBe(signal);
    expect(screen.getByLabelText("query")).toHaveValue("");
    expect(screen.getByLabelText("local draft")).toHaveValue("");
    await waitFor(() => expect(screen.getByTestId("sync")).toHaveTextContent("synced"));
    await act(async () => fireEvent.click(screen.getByText("create")));
    const write = send.mock.calls.find(([, init]) => init?.method === "POST");
    expect(new Headers(write?.[1]?.headers).get("X-Expected-User-Id")).toBe("owner-b");
    await notify("sibling:3");
    expect(screen.getByTestId("account")).toHaveTextContent("signed-out");
    expect(screen.getByTestId("account")).not.toHaveTextContent("b@example.com");
  });

  it("redirects to the login entry for a missing session", async () => {
    const router = renderAuthApp({ initialPath: "/", bootstrap: true });
    expect(await screen.findByRole("button", { name: "使用 Google 繼續" })).toBeEnabled();
    expect(router.state.location.pathname).toBe("/auth");
  });

  it("switches preview slides every 3s, pauses, and resumes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderAuthApp();
      expect(
        await screen.findByRole("heading", {
          name: "輸入日常病症，一眼鎖定相關保單",
        }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/手動切換，不自動輪播/)).not.toBeInTheDocument();
      expect(screen.queryByText(/1 \/ 3 · 關鍵字即時聚焦/)).not.toBeInTheDocument();
      expect(screen.queryByText("1 聚焦保單")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /上一張|下一張/ }),
      ).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(3_050);
      });
      expect(
        screen.getByRole("heading", {
          name: "回答白話情境題，縮小近似條文範圍",
        }),
      ).toBeInTheDocument();

      // Persistent pause button stops auto-advance; clicking again resumes.
      fireEvent.click(screen.getByRole("button", { name: "暫停自動輪播" }));
      act(() => {
        vi.advanceTimersByTime(6_500);
      });
      expect(
        screen.getByRole("heading", {
          name: "回答白話情境題，縮小近似條文範圍",
        }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "繼續自動輪播" }));
      act(() => {
        vi.advanceTimersByTime(3_050);
      });
      expect(
        screen.getByRole("heading", {
          name: "去識別化重點與條文原文並排核對",
        }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "1 聚焦保單" }));
      expect(screen.getByRole("heading", { name: "輸入日常病症，一眼鎖定相關保單" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("pins passkey management to its owner but signs out without an account header", async () => {
    const bytes = Uint8Array.of(1, 2, 3).buffer;
    vi.stubGlobal("PublicKeyCredential", class {});
    vi.stubGlobal("navigator", Object.create(window.navigator, {
      credentials: { value: {
        get: vi.fn(),
        create: vi.fn(async () => ({
          id: "AQID", rawId: bytes, type: "public-key",
          response: { attestationObject: bytes, clientDataJSON: bytes },
          getClientExtensionResults: () => ({}),
        })),
      } },
    }));
    const sent: [string, string | null][] = [];
    const client = createAuthClient({ fetchFn: async (url, init) => {
      const path = new URL(String(url)).pathname;
      sent.push([path, new Headers(init?.headers).get("x-expected-user-id")]);
      if (path.endsWith("/generate-register-options")) return Response.json({ challenge: "AQID", user: { id: "AQID" } });
      if (path.endsWith("/verify-registration")) return Response.json({ id: "key", name: "手機" });
      if (path.endsWith("/list-user-passkeys")) return Response.json([]);
      if (path.endsWith("/delete-passkey")) return Response.json({ status: true });
      if (path.endsWith("/sign-out")) return Response.json({ success: true });
      return Response.json(null);
    } });
    await client.addPasskey("手機", "owner-a");
    await client.listPasskeys("owner-a");
    await client.deletePasskey("key", "owner-a");
    await expect(client.signOut()).resolves.toBe(true);
    await client.getSession();
    expect(sent).toEqual([
      ["/api/auth/passkey/generate-register-options", "owner-a"],
      ["/api/auth/passkey/verify-registration", "owner-a"],
      ["/api/auth/passkey/list-user-passkeys", "owner-a"],
      ["/api/auth/passkey/delete-passkey", "owner-a"],
      ["/api/auth/sign-out", null],
      ["/api/auth/get-session", null],
    ]);
  });

  it.each([true, false])("ignores sibling sign-ins in guest Demo (tour=%s)", async (tour) => {
    const authClient = createStubAuthClient({
      getSession: vi.fn(async () => ({ userId: "private-user", email: "private@example.com" })),
    });
    function Probe() {
      const ws = useV2Workspace();
      return <span data-testid="mode">{ws.authUserId ?? "guest"}:{ws.isDemoMode ? "demo" : "private"}</span>;
    }
    render(
      <V2WorkspaceProvider authClient={authClient} initialDemoMode initialTourActive={tour}>
        <Probe />
      </V2WorkspaceProvider>,
    );
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: AUTH_SESSION_SYNC_KEY, newValue: "another-tab:1" }));
    });
    expect(authClient.getSession).not.toHaveBeenCalled();
    expect(screen.getByTestId("mode")).toHaveTextContent("guest:demo");
  });

  it("signs in, lists, adds and deletes passkeys, then revokes the cookie session", async () => {
    // jsdom lacks native modal methods. Keep the dialog's real open state.
    const prototype = HTMLDialogElement.prototype;
    const needsDialog = !prototype.showModal;
    if (needsDialog) {
      prototype.showModal = function () { this.open = true; };
      prototype.close = function () { this.open = false; };
    }
    try {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      const authClient = createStubAuthClient();
      renderAuthApp({ authClient });
      fireEvent.click(await screen.findByRole("button", { name: "使用 Passkey 登入" }));
      const account = await screen.findByRole("button", { name: "帳號選單" });
      expect(account).toHaveTextContent("user@example.com");
      expect(authClient.getSession).not.toHaveBeenCalled();
      fireEvent.click(account);
      fireEvent.click(screen.getByRole("menuitem", { name: "管理 Passkey" }));
      expect(await screen.findByRole("dialog", { name: "管理 Passkey" })).toBeVisible();
      expect(await screen.findByText("舊手機")).toBeVisible();
      fireEvent.change(screen.getByLabelText("Passkey 名稱（選填）"), { target: { value: " 新手機 " } });
      fireEvent.click(screen.getByRole("button", { name: "新增 Passkey" }));
      expect(await screen.findByText("新手機")).toBeVisible();
      expect(authClient.listPasskeys).toHaveBeenCalledWith("owner-a");
      expect(authClient.addPasskey).toHaveBeenCalledWith("新手機", "owner-a");
      fireEvent.click(screen.getByRole("button", { name: "刪除 舊手機" }));
      await waitFor(() => expect(screen.queryByText("舊手機")).not.toBeInTheDocument());
      expect(authClient.deletePasskey).toHaveBeenCalledWith("old", "owner-a");
      expect(screen.getByText("新手機")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "關閉" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(account).toHaveFocus();
      fireEvent.click(account);
      fireEvent.click(screen.getByRole("menuitem", { name: "登出" }));
      await waitFor(() => expect(screen.getByText("您已安全登出。")).toBeVisible());
      expect(authClient.signOut).toHaveBeenCalledOnce();
      expect(authClient.signOut).toHaveBeenCalledWith();
      expect(window.localStorage.getItem(AUTH_LOGOUT_SYNC_KEY)).toBeTruthy();
    } finally {
      cleanup();
      if (needsDialog) {
        Reflect.deleteProperty(prototype, "showModal");
        Reflect.deleteProperty(prototype, "close");
      }
    }
  });

  it("offers Google when the browser cannot use Passkeys", async () => {
    const authClient = createStubAuthClient({ isPasskeySupported: () => false });
    renderAuthApp({ authClient });
    fireEvent.click(await screen.findByRole("button", { name: "使用 Passkey 登入" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("請改用 Google 登入");
    expect(authClient.signInWithPasskey).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "使用 Google 繼續" })).toBeEnabled();
  });

  it.each([
    [new AuthClientError("passkey_cancelled"), "已取消 Passkey 驗證"],
    [new Error("sensitive@example.com"), "驗證未完成"],
    [new AuthClientError("allowlist_denied"), "受邀"],
  ] as const)("handles a failed Passkey sign-in without leaking errors (%s)", async (err, copy) => {
    const authClient = createStubAuthClient({ signInWithPasskey: vi.fn().mockRejectedValue(err) });
    renderAuthApp({ authClient });
    fireEvent.click(await screen.findByRole("button", { name: "使用 Passkey 登入" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
    expect(document.body).not.toHaveTextContent("sensitive@example.com");
    expect(screen.getByRole("button", { name: "使用 Passkey 登入" })).toBeEnabled();
  });

  it("launches isolated 1-minute onboarding tour and exits cleanly back to /auth without redirect loop", async () => {
    renderAuthApp();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "先看操作範例（1 分鐘導覽）",
      }),
    );

    expect(
      await screen.findByText(/操作導覽範例 · 步驟 1 \/ 3/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 分鐘看懂 BaoDanMap 怎麼幫您對照條文/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText(/大樹人壽|球球人壽|高山人壽/).length).toBeGreaterThan(
        0,
      );
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "結束導覽，前往登入／建立我的保單",
      }),
    );

    expect(
      await screen.findByRole("button", { name: "使用 Google 繼續" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/操作導覽範例 · 步驟/)).not.toBeInTheDocument();
  });

  it("starts slideshow paused when prefers-reduced-motion is enabled", async () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderAuthApp();
      expect(
        await screen.findByRole("heading", {
          name: "輸入日常病症，一眼鎖定相關保單",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "繼續自動輪播" }),
      ).toHaveAttribute("aria-pressed", "true");

      act(() => {
        vi.advanceTimersByTime(6_500);
      });
      expect(
        screen.getByRole("heading", {
          name: "輸入日常病症，一眼鎖定相關保單",
        }),
      ).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      window.matchMedia = origMatchMedia;
    }
  });

  it("does not restore a delayed bootstrap session after another tab logs out", async () => {
    let resolve!: (session: AuthSessionResult) => void;
    const pending = new Promise<AuthSessionResult>((done) => { resolve = done; });
    const authClient = createStubAuthClient({ getSession: vi.fn(() => pending) });
    renderAuthApp({ initialPath: "/", authClient, bootstrap: true });
    await screen.findByRole("status");
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: AUTH_LOGOUT_SYNC_KEY, newValue: "other-tab" }));
      resolve({ userId: "old-owner", email: "stale@example.com" });
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "使用 Google 繼續" })).toBeVisible());
    expect(screen.queryByRole("button", { name: "帳號選單" })).not.toBeInTheDocument();
  });

  it("posts sign-out even without a local session, including a second sign-out", async () => {
    const send = vi.fn<typeof fetch>(async () => Response.json({ success: true }));
    function Probe() {
      const ws = useV2Workspace();
      return <button onClick={() => void ws.signOut()}>{ws.signedOutNotice || "登出"}</button>;
    }
    render(
      <V2WorkspaceProvider initialAuthToken={null} authClient={createAuthClient({ fetchFn: send })}>
        <Probe />
      </V2WorkspaceProvider>,
    );
    for (const label of ["登出", "您已安全登出。"]) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      await screen.findByRole("button", { name: "您已安全登出。" });
    }
    expect(send).toHaveBeenCalledTimes(2);
    for (const [url, init] of send.mock.calls) {
      expect(String(url)).toBe(`${window.location.origin}/api/auth/sign-out`);
      expect(init?.method).toBe("POST");
      expect(init?.credentials).toBe("same-origin");
      expect(new Headers(init?.headers).has("x-expected-user-id")).toBe(false);
    }
  });

  it("clears local session and broadcasts cross-tab logout immediately even if revokeFn hangs", async () => {
    let signOutHandle:
      | ((opts?: {
          readonly revokeFn?: () => Promise<boolean>;
          readonly revokeTimeoutMs?: number;
        }) => Promise<void>)
      | null = null;

    function Probe() {
      const ws = useV2Workspace();
      signOutHandle = ws.signOut;
      return (
        <div>
          <span data-testid="token">{ws.authToken ?? "none"}</span>
          <span data-testid="notice">{ws.signedOutNotice ?? ""}</span>
        </div>
      );
    }

    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken={COOKIE_SESSION_TOKEN}
        initialAuthEmail="user@example.com"
      >
        <Probe />
      </V2WorkspaceProvider>,
    );

    expect(screen.getByTestId("token")).toHaveTextContent(COOKIE_SESSION_TOKEN);

    // Start signOut with a revokeFn that never resolves (short timeout for test)
    let signOutPromise: Promise<void> | undefined;
    act(() => {
      signOutPromise = signOutHandle?.({
        revokeFn: () => new Promise<boolean>(() => {}),
        revokeTimeoutMs: 30,
      });
    });

    // Local session & cross-tab storage key must be cleared immediately with pending revoke wording
    expect(screen.getByTestId("token")).toHaveTextContent("none");
    expect(screen.getByTestId("notice")).toHaveTextContent(
      "已清除此裝置的登入狀態，正在同步撤銷遠端工作階段…",
    );
    expect(window.localStorage.getItem(AUTH_LOGOUT_SYNC_KEY)).toBeTruthy();

    await act(async () => {
      await signOutPromise;
    });
    expect(screen.getByTestId("notice")).toHaveTextContent(
      "伺服器登出失敗，此瀏覽器的登入憑證可能仍有效。在成功登出前，重新整理或重新開啟網頁可能會恢復登入。請重試登出。",
    );
  });

  it("warns after remote sign-out fails and retries without an expected account", async () => {
    const authClient = createStubAuthClient({
      signOut: vi.fn().mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce(true),
    });
    renderAuthApp({ authClient });
    fireEvent.click(await screen.findByRole("button", { name: "使用 Passkey 登入" }));
    fireEvent.click(await screen.findByRole("button", { name: "帳號選單" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "登出" }));
    expect(await screen.findByText(/重新整理或重新開啟網頁可能會恢復登入/)).toBeVisible();
    expect(document.body).not.toHaveTextContent("private");
    const firstLogoutBroadcast = window.localStorage.getItem(AUTH_LOGOUT_SYNC_KEY);
    expect(firstLogoutBroadcast).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重試遠端登出" }));
    await waitFor(() => expect(screen.getByText("您已安全登出。")).toBeVisible());
    const retryLogoutBroadcast = window.localStorage.getItem(AUTH_LOGOUT_SYNC_KEY);
    expect(retryLogoutBroadcast).toBeTruthy();
    expect(retryLogoutBroadcast).not.toBe(firstLogoutBroadcast);
    expect(authClient.signOut).toHaveBeenNthCalledWith(2);
    expect(screen.queryByRole("button", { name: "重試遠端登出" })).not.toBeInTheDocument();
  });

  it("cancels in-flight sign-in when a sibling tab broadcasts logout", async () => {
    let resolvePendingSignIn!: (session: AuthSessionResult) => void;
    const pending = new Promise<AuthSessionResult>((done) => { resolvePendingSignIn = done; });
    const signIn = vi.fn((_signal?: AbortSignal) => pending);
    const authClient = createStubAuthClient({ signInWithPasskey: signIn });
    renderAuthApp({ authClient });
    fireEvent.click(await screen.findByRole("button", { name: "使用 Passkey 登入" }));

    // Sibling tab logs out AND the late sign-in resolves in the same tick (before React effects flush)
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: AUTH_LOGOUT_SYNC_KEY,
          newValue: "other-tab:ev-same-tick",
        }),
      );
      resolvePendingSignIn({
        userId: "stale-tab",
        email: "tab@example.com",
      });
      await Promise.resolve();
    });

    expect(
      screen.getByText("您已於另一個分頁登出，本頁已清除登入狀態。"),
    ).toBeInTheDocument();
    expect(signIn.mock.calls[0]?.[0]?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "使用 Passkey 登入" })).toBeEnabled();
  });

  it("deduplicates dual-channel cross-tab logout events so a late duplicate does not clear a new session", async () => {
    let setSessionHandle:
      | ((session: { readonly accessToken: string; readonly email: string | null } | null) => void)
      | null = null;

    function Probe() {
      const ws = useV2Workspace();
      setSessionHandle = ws.setAuthSession;
      return <span data-testid="token">{ws.authToken ?? "none"}</span>;
    }

    render(
      <V2WorkspaceProvider
        initialDemoMode={false}
        initialAuthToken="jwt-old"
        initialAuthEmail="old@example.com"
      >
        <Probe />
      </V2WorkspaceProvider>,
    );

    const sharedEventId = "sibling-tab:12345:abc";
    // First delivery via storage clears the old session
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: AUTH_LOGOUT_SYNC_KEY,
          newValue: sharedEventId,
        }),
      );
    });
    expect(screen.getByTestId("token")).toHaveTextContent("none");

    // User signs back in
    act(() => {
      setSessionHandle?.({
        accessToken: "jwt-new",
        email: "new@example.com",
      });
    });
    expect(screen.getByTestId("token")).toHaveTextContent("jwt-new");

    // Late duplicate delivery of the same logout eventId via BroadcastChannel must be ignored
    await act(async () => {
      const bc = new BroadcastChannel("baodanmap.auth_channel");
      bc.postMessage({
        type: "logout",
        senderId: "sibling-tab",
        eventId: sharedEventId,
      });
      bc.close();
      await new Promise((r) => window.setTimeout(r, 20));
    });

    expect(screen.getByTestId("token")).toHaveTextContent("jwt-new");
  });
});
