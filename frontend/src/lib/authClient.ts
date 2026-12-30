import { z } from "zod";
import { env } from "./env";

const authTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  user: z
    .object({
      id: z.string().optional(),
      email: z.string().optional(),
    })
    .optional(),
});

export type AuthErrorCode =
  | "invalid_credentials"
  | "email_exists"
  | "weak_password"
  | "smtp_unconfigured"
  | "timeout"
  | "network"
  | "unknown";

export class AuthClientError extends Error {
  readonly code: AuthErrorCode;
  readonly status?: number;

  constructor(code: AuthErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AuthClientError";
    this.code = code;
    this.status = status;
  }
}

export interface AuthSessionResult {
  readonly accessToken: string;
  readonly email: string | null;
}

export interface PasswordResetResult {
  readonly kind: "sent" | "smtp_unconfigured";
  readonly message: string;
}

export interface AuthClientOptions {
  readonly gotrueUrl?: string;
  readonly fetchFn?: typeof fetch;
}

function buildAuthUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

async function readRawErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as {
      error_description?: unknown;
      msg?: unknown;
      message?: unknown;
      error?: unknown;
    };
    const msg =
      body.error_description ?? body.msg ?? body.message ?? body.error;
    if (typeof msg === "string" && msg.trim()) {
      return msg.trim();
    }
  } catch {
    // Ignore non-JSON auth errors.
  }
  return "";
}

function looksLikeSmtpError(status: number, raw: string): boolean {
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const lower = raw.toLowerCase();
  return (
    lower.includes("smtp") ||
    lower.includes("sending recovery") ||
    lower.includes("error sending") ||
    lower.includes("mail") ||
    lower.includes("email provider")
  );
}

export function createAuthClient(options: AuthClientOptions = {}) {
  const gotrueUrl = options.gotrueUrl ?? env.VITE_GOTRUE_URL;
  const fetchFn = options.fetchFn ?? fetch;

  return {
    async signInWithPassword(
      email: string,
      password: string,
      signal?: AbortSignal,
    ): Promise<AuthSessionResult> {
      let res: Response;
      try {
        res = await fetchFn(
          buildAuthUrl(gotrueUrl, "/token?grant_type=password"),
          {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ email: email.trim(), password }),
            signal,
          },
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw new AuthClientError(
            "timeout",
            "認證服務暫時無回應，請重試。",
          );
        }
        throw new AuthClientError(
          "network",
          "無法連線至認證服務，請確認網路狀態後再試。",
        );
      }

      if (!res.ok) {
        const raw = await readRawErrorMessage(res);
        // Never reveal whether an email is registered on sign-in failure.
        if (res.status === 400 || res.status === 401) {
          throw new AuthClientError(
            "invalid_credentials",
            "電子郵件或密碼不正確，請重新確認後再試。",
            res.status,
          );
        }
        throw new AuthClientError(
          "unknown",
          raw || `驗證請求失敗（HTTP ${res.status}），請稍後再試。`,
          res.status,
        );
      }

      const parsed = authTokenResponseSchema.parse(await res.json());
      return {
        accessToken: parsed.access_token,
        email: parsed.user?.email ?? email.trim(),
      };
    },

    async signUpWithPassword(
      email: string,
      password: string,
      signal?: AbortSignal,
    ): Promise<AuthSessionResult> {
      let res: Response;
      try {
        res = await fetchFn(buildAuthUrl(gotrueUrl, "/signup"), {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ email: email.trim(), password }),
          signal,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw new AuthClientError(
            "timeout",
            "認證服務暫時無回應，請重試。",
          );
        }
        throw new AuthClientError(
          "network",
          "無法連線至認證服務，請確認網路狀態後再試。",
        );
      }

      if (!res.ok) {
        const raw = await readRawErrorMessage(res);
        const lower = raw.toLowerCase();
        if (
          res.status === 422 ||
          lower.includes("already registered") ||
          lower.includes("already been registered") ||
          lower.includes("already exists")
        ) {
          throw new AuthClientError(
            "email_exists",
            "此電子郵件已註冊過帳號，是否改為直接登入？",
            res.status,
          );
        }
        if (lower.includes("password") && lower.includes("character")) {
          throw new AuthClientError(
            "weak_password",
            "密碼至少需 8 個字元。",
            res.status,
          );
        }
        throw new AuthClientError(
          "unknown",
          raw || `建立帳號失敗（HTTP ${res.status}），請稍後再試。`,
          res.status,
        );
      }

      const raw = (await res.json()) as Record<string, unknown>;
      const parsed = authTokenResponseSchema.safeParse(raw);
      if (parsed.success) {
        return {
          accessToken: parsed.data.access_token,
          email: parsed.data.user?.email ?? email.trim(),
        };
      }
      throw new AuthClientError(
        "unknown",
        "帳號已建立，請確認驗證信後再登入。",
      );
    },

    async requestPasswordReset(
      email: string,
      signal?: AbortSignal,
    ): Promise<PasswordResetResult> {
      let res: Response;
      try {
        res = await fetchFn(buildAuthUrl(gotrueUrl, "/recover"), {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ email: email.trim() }),
          signal,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw new AuthClientError(
            "timeout",
            "認證服務暫時無回應，請重試。",
          );
        }
        throw new AuthClientError(
          "network",
          "無法連線至認證服務，請確認網路狀態後再試。",
        );
      }

      if (!res.ok) {
        const raw = await readRawErrorMessage(res);
        if (looksLikeSmtpError(res.status, raw)) {
          return {
            kind: "smtp_unconfigured",
            message:
              "此環境尚未設定寄信服務，請聯絡系統管理員協助重設密碼。",
          };
        }
        throw new AuthClientError(
          "unknown",
          raw || `重設密碼請求失敗（HTTP ${res.status}），請稍後再試。`,
          res.status,
        );
      }

      return {
        kind: "sent",
        message:
          "若此信箱已註冊，我們已寄出密碼重設連結，請檢查收件匣與垃圾信件夾。",
      };
    },

    async signOut(
      accessToken: string,
      signal?: AbortSignal,
    ): Promise<boolean> {
      const controller = new AbortController();
      const timeoutId =
        typeof window !== "undefined"
          ? window.setTimeout(() => controller.abort(), 5_000)
          : null;
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener("abort", onExternalAbort, { once: true });
      try {
        const res = await fetchFn(buildAuthUrl(gotrueUrl, "/logout"), {
          method: "POST",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          signal: controller.signal,
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
        }
        signal?.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

export type AuthClient = ReturnType<typeof createAuthClient>;
