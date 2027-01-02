import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient as createBetterAuthClient } from "better-auth/client";
import { env } from "./env";

const messages = {
  allowlist_denied: "目前僅開放受邀帳號，請使用受邀的 Google 帳號登入。",
  passkey_unsupported: "此瀏覽器無法使用 Passkey，請改用 Google 登入。",
  passkey_cancelled: "已取消 Passkey 驗證，您可以再試一次。",
  unauthorized: "無法驗證登入狀態，請重新登入。",
  timeout: "認證服務回應逾時，請再試一次。",
  network: "無法連線至認證服務，請檢查網路後再試。",
  unknown: "驗證未完成，請稍後再試。",
};

export type AuthErrorCode = keyof typeof messages;

export class AuthClientError extends Error {
  constructor(readonly code: AuthErrorCode, readonly status?: number) {
    super(messages[code]);
    this.name = "AuthClientError";
  }
}

export interface AuthSessionResult {
  readonly userId: string;
  readonly email: string;
}

export interface PasskeySummary {
  readonly id: string;
  readonly name: string | null;
}

export interface AuthClientOptions {
  readonly baseUrl?: string;
  readonly fetchFn?: typeof fetch;
}

export function isPasskeySupported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext !== false &&
    typeof window.PublicKeyCredential === "function" &&
    typeof navigator.credentials?.get === "function" &&
    typeof navigator.credentials.create === "function";
}

export function authError(error: unknown): AuthClientError {
  if (error instanceof AuthClientError) return error;
  const issue = typeof error === "object" && error !== null ? error : {};
  const status = "status" in issue && typeof issue.status === "number" ? issue.status : undefined;
  const code = "code" in issue && typeof issue.code === "string" ? issue.code.toUpperCase() : "";
  const name = "name" in issue ? issue.name : undefined;
  if (status === 403 || ["ALLOWLIST_DENIED", "UNABLE_TO_CREATE_SESSION", "UNABLE_TO_CREATE_USER"].includes(code)) {
    return new AuthClientError("allowlist_denied", status);
  }
  if (status === 401 || code === "SESSION_REQUIRED") return new AuthClientError("unauthorized", status);
  if (name === "NotSupportedError" || code === "ERROR_BROWSER_NOT_SUPPORTED") {
    return new AuthClientError("passkey_unsupported");
  }
  if (name === "NotAllowedError" || ["AUTH_CANCELLED", "REGISTRATION_CANCELLED", "ERROR_CEREMONY_ABORTED", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"].includes(code)) {
    return new AuthClientError("passkey_cancelled");
  }
  if (name === "AbortError" || name === "TimeoutError" || status === 408) return new AuthClientError("timeout");
  if (error instanceof TypeError || status === 0 || code === "NETWORK") return new AuthClientError("network");
  return new AuthClientError("unknown", status);
}

async function result<T>(request: Promise<{ data: T; error: unknown }>): Promise<T> {
  try {
    const { data, error } = await request;
    if (error) throw authError(error);
    return data;
  } catch (error) {
    throw authError(error);
  }
}

export interface AuthClient {
  isPasskeySupported(): boolean;
  getSession(signal?: AbortSignal): Promise<AuthSessionResult | null>;
  signInWithGoogle(callbackPath: string, signal?: AbortSignal): Promise<void>;
  signInWithPasskey(signal?: AbortSignal): Promise<AuthSessionResult>;
  addPasskey(name?: string, expectedUserId?: string): Promise<PasskeySummary>;
  listPasskeys(expectedUserId?: string): Promise<PasskeySummary[]>;
  deletePasskey(id: string, expectedUserId?: string): Promise<void>;
  signOut(): Promise<boolean>;
}

export function createAuthClient(options: AuthClientOptions = {}): AuthClient {
  const base = (options.baseUrl ?? env.VITE_API_BASE_URL).replace(/\/+$/, "");
  // The plugin does not pass per-call fetchOptions to generate-register-options.
  // Bind the entire two-step WebAuthn ceremony to one immutable account header.
  const createSdk = (expectedUserId?: string) => createBetterAuthClient({
    baseURL: base || (typeof window !== "undefined" ? window.location.origin : undefined),
    basePath: "/api/auth",
    plugins: [passkeyClient()],
    fetchOptions: {
      credentials: "same-origin",
      headers: expectedUserId ? { "X-Expected-User-Id": expectedUserId } : undefined,
      customFetchImpl: async (input, init) => {
        const deadline = AbortSignal.timeout(20_000);
        const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
        try {
          return await (options.fetchFn ?? fetch)(input, { ...init, signal });
        } catch (error) {
          // The passkey plugin catches and logs thrown verification errors.
          // Supply only a sanitized transport status, never the native error.
          const timedOut = signal.aborted || authError(error).code === "timeout";
          return Response.json({ code: timedOut ? "TIMEOUT" : "NETWORK" }, { status: timedOut ? 408 : 503 });
        }
      },
    },
  });

  const client = createSdk();
  let scoped: { userId: string; client: typeof client } | undefined;
  function forUser(userId?: string) {
    if (!userId) return client;
    if (scoped?.userId !== userId) scoped = { userId, client: createSdk(userId) };
    return scoped.client;
  }

  return {
    isPasskeySupported,
    async getSession(signal?: AbortSignal): Promise<AuthSessionResult | null> {
      const data = await result(client.getSession({ fetchOptions: { signal } }));
      return data?.session && data.user?.id && data.user.email
        ? { userId: data.user.id, email: data.user.email } : null;
    },
    async signInWithGoogle(callbackPath: string, signal?: AbortSignal): Promise<void> {
      const data = await result(client.signIn.social({
        provider: "google",
        callbackURL: callbackPath,
        errorCallbackURL: "/auth",
        fetchOptions: { signal },
      }));
      if (!data?.url) throw new AuthClientError("unknown");
    },
    async signInWithPasskey(signal?: AbortSignal): Promise<AuthSessionResult> {
      if (!isPasskeySupported()) throw new AuthClientError("passkey_unsupported");
      const data = await result(client.signIn.passkey({ fetchOptions: { signal } }));
      if (!data?.session || !data.user?.id || !data.user.email) throw new AuthClientError("unauthorized");
      return { userId: data.user.id, email: data.user.email };
    },
    async addPasskey(name, expectedUserId): Promise<PasskeySummary> {
      if (!isPasskeySupported()) throw new AuthClientError("passkey_unsupported");
      const data = await result(forUser(expectedUserId).passkey.addPasskey({ name: name?.trim() || undefined }));
      if (!data?.id) throw new AuthClientError("unknown");
      return { id: data.id, name: data.name ?? null };
    },
    async listPasskeys(expectedUserId): Promise<PasskeySummary[]> {
      const data = await result(forUser(expectedUserId).passkey.listUserPasskeys());
      if (!Array.isArray(data)) throw new AuthClientError("unknown");
      return data.map(({ id, name }) => ({ id, name: name ?? null }));
    },
    async deletePasskey(id, expectedUserId): Promise<void> {
      const data = await result(forUser(expectedUserId).passkey.deletePasskey({ id }));
      if (!data?.status) throw new AuthClientError("unknown");
    },
    async signOut(): Promise<boolean> {
      scoped = undefined;
      const data = await result(client.signOut({ fetchOptions: { timeout: 5_000 } }));
      return data?.success === true;
    },
  };
}
