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
import { AuthClientError, type AuthClient } from "../lib/authClient";
import { RequireAuthOrTour } from "../router";
import { AuthPage, sanitizeRedirectPath } from "../routes/auth";
import { CoverageMapPage } from "../routes/index";
import {
  AUTH_LOGOUT_SYNC_KEY,
  AUTH_RETURNING_STORAGE_KEY,
  V2WorkspaceProvider,
  useV2Workspace,
} from "../state/v2WorkspaceState";

function createStubAuthClient(
  overrides: Partial<AuthClient> = {},
): AuthClient {
  return {
    signInWithPassword: vi.fn(async (email: string) => ({
      accessToken: "jwt-stub",
      email,
    })),
    signUpWithPassword: vi.fn(async (email: string) => ({
      accessToken: "jwt-stub",
      email,
    })),
    requestPasswordReset: vi.fn(async () => ({
      kind: "smtp_unconfigured" as const,
      message: "此環境尚未設定寄信服務，請聯絡系統管理員協助重設密碼。",
    })),
    signOut: vi.fn(async () => true),
    ...overrides,
  };
}

function renderAuthApp(options?: {
  readonly authClient?: AuthClient;
  readonly initialPath?: string;
}) {
  const rootRoute = createRootRoute({
    component: () => (
      <V2WorkspaceProvider initialDemoMode={false} initialAuthToken={null}>
        <Outlet />
      </V2WorkspaceProvider>
    ),
  });
  const authRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/auth",
    component: () => <AuthPage authClient={options?.authClient} />,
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
  return render(<RouterProvider router={testRouter} />);
}

describe("BaoDanMap Auth Entry & Onboarding Tour", () => {
  beforeEach(() => {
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
  });

  it("validates redirectTo paths strictly to prevent open redirects", () => {
    expect(sanitizeRedirectPath("/policies")).toBe("/policies");
    expect(sanitizeRedirectPath("/events/all")).toBe("/events/all");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/");
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeRedirectPath("/auth?redirectTo=/")).toBe("/");
    expect(sanitizeRedirectPath(undefined)).toBe("/");
  });

  it("defaults to Register tab on first visit and Sign-In tab for returning browsers", async () => {
    renderAuthApp();
    const signupTab = await screen.findByRole("tab", { name: "註冊" });
    expect(signupTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("button", { name: "先看操作範例（1 分鐘導覽）" }),
    ).toBeInTheDocument();

    cleanup();
    window.localStorage.setItem(AUTH_RETURNING_STORAGE_KEY, "1");
    renderAuthApp();
    const signinTab = await screen.findByRole("tab", { name: "登入" });
    expect(signinTab).toHaveAttribute("aria-selected", "true");
  });

  it("switches 3 preview slides via step dashes (no step pill/caption/manual hint or prev/next buttons), auto-advances every ~3s, and preserves email on tab switch", async () => {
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

      fireEvent.change(screen.getByLabelText("電子郵件"), {
        target: { value: "policyholder@example.com" },
      });
      fireEvent.change(screen.getByLabelText("設定密碼"), {
        target: { value: "short" },
      });

      fireEvent.click(screen.getByRole("tab", { name: "登入" }));
      expect(screen.getByLabelText("電子郵件")).toHaveValue(
        "policyholder@example.com",
      );
      expect(screen.getByLabelText("密碼")).toHaveValue("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles email_exists inline switch to Sign-In and full forgot-password SMTP fallback", async () => {
    const authClient = createStubAuthClient({
      signUpWithPassword: vi.fn(async () => {
        throw new AuthClientError(
          "email_exists",
          "此電子郵件已註冊過帳號，是否改為直接登入？",
          422,
        );
      }),
    });

    renderAuthApp({ authClient });
    fireEvent.change(await screen.findByLabelText("電子郵件"), {
      target: { value: "existing@example.com" },
    });
    fireEvent.change(screen.getByLabelText("設定密碼"), {
      target: { value: "strongpass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "建立帳號並開始" }));

    const switchBtn = await screen.findByRole("button", {
      name: "帶入此信箱前往登入",
    });
    fireEvent.click(switchBtn);

    expect(screen.getByRole("tab", { name: "登入" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText("電子郵件")).toHaveValue(
      "existing@example.com",
    );

    fireEvent.click(screen.getByRole("button", { name: "忘記密碼？" }));
    fireEvent.click(screen.getByRole("button", { name: "寄送重設連結" }));

    expect(
      await screen.findByText(
        "此環境尚未設定寄信服務，請聯絡系統管理員協助重設密碼。",
      ),
    ).toBeInTheDocument();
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
      await screen.findByRole("button", { name: "建立帳號並開始" }),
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

  it("ignores stale aborted auth request errors and busy reset after switching tabs", async () => {
    let rejectPendingSignup: ((err: Error) => void) | null = null;
    const authClient = createStubAuthClient({
      signUpWithPassword: vi.fn(
        () =>
          new Promise<{ readonly accessToken: string; readonly email: string | null }>(
            (_resolve, reject) => {
              rejectPendingSignup = reject;
            },
          ),
      ),
    });

    renderAuthApp({ authClient });
    fireEvent.change(await screen.findByLabelText("電子郵件"), {
      target: { value: "race@example.com" },
    });
    fireEvent.change(screen.getByLabelText("設定密碼"), {
      target: { value: "strongpass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "建立帳號並開始" }));

    // Switch to Sign-In while signup request is still pending
    fireEvent.click(screen.getByRole("tab", { name: "登入" }));
    expect(screen.getByRole("tab", { name: "登入" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Reject the old signup request; it must NOT show an error on Sign-In tab
    await act(async () => {
      rejectPendingSignup?.(
        new AuthClientError("timeout", "認證服務暫時無回應，請重試。"),
      );
      await Promise.resolve();
    });

    expect(
      screen.queryByText("認證服務暫時無回應，請重試。"),
    ).not.toBeInTheDocument();
  });

  it("clears local session and broadcasts cross-tab logout immediately even if revokeFn hangs", async () => {
    let signOutHandle:
      | ((opts?: {
          readonly revokeFn?: (token: string) => Promise<boolean>;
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
        initialAuthToken="jwt-live"
        initialAuthEmail="user@example.com"
      >
        <Probe />
      </V2WorkspaceProvider>,
    );

    expect(screen.getByTestId("token")).toHaveTextContent("jwt-live");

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
      "已清除此裝置的登入狀態（遠端撤銷未確認，請留意共用裝置）。",
    );
  });

  it("cancels in-flight sign-in when a sibling tab broadcasts logout", async () => {
    let resolvePendingSignIn:
      | ((val: { readonly accessToken: string; readonly email: string | null }) => void)
      | null = null;
    const authClient = createStubAuthClient({
      signInWithPassword: vi.fn(
        () =>
          new Promise<{ readonly accessToken: string; readonly email: string | null }>(
            (resolve) => {
              resolvePendingSignIn = resolve;
            },
          ),
      ),
    });

    renderAuthApp({ authClient });
    fireEvent.click(await screen.findByRole("tab", { name: "登入" }));
    fireEvent.change(screen.getByLabelText("電子郵件"), {
      target: { value: "tab@example.com" },
    });
    fireEvent.change(screen.getByLabelText("密碼"), {
      target: { value: "strongpass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登入" }));

    // Sibling tab logs out AND the late sign-in resolves in the same tick (before React effects flush)
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: AUTH_LOGOUT_SYNC_KEY,
          newValue: "other-tab:ev-same-tick",
        }),
      );
      resolvePendingSignIn?.({
        accessToken: "jwt-late",
        email: "tab@example.com",
      });
      await Promise.resolve();
    });

    expect(
      screen.getByText("您已於另一個分頁登出，本頁已清除登入狀態。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "登入" })).toBeInTheDocument();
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
