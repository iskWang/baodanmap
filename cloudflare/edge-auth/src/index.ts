import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { D1Dialect } from "kysely-d1";
import type DemoPublicService from "../../demo-public/src/index";

export interface Env {
  AUTH_DB: D1Database;
  DEMO_PUBLIC: Service<DemoPublicService>;
  API_GO: Fetcher;
  APP_ENV?: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
}

function resolveOrigin(url: URL, appEnv?: string): string | null {
  switch (appEnv) {
    case "staging":
      return "https://baodanmap-staging.joshwang.dev";
    case "production":
      return "https://baodanmap.joshwang.dev";
    case "local":
    case undefined:
      return /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(url.origin)
        ? url.origin
        : null;
    default:
      return null;
  }
}

async function isAllowed(db: D1Database, email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return Boolean(await db.prepare(`SELECT email FROM allowed_emails WHERE lower(email) = ?`)
    .bind(normalized)
    .first());
}

async function isAllowedUser(db: D1Database, userId: string): Promise<boolean> {
  const user = await db.prepare(`SELECT email FROM "user" WHERE id = ?`)
    .bind(userId)
    .first<{ email: string }>();
  return user?.email ? isAllowed(db, user.email) : false;
}

function createAuth(env: Env, resolvedOrigin: string) {
  const rpID = new URL(resolvedOrigin).hostname;
  return betterAuth({
    database: {
      dialect: new D1Dialect({ database: env.AUTH_DB }),
      type: "sqlite",
    },
    baseURL: resolvedOrigin,
    trustedOrigins: [resolvedOrigin],
    onAPIError: { errorURL: `${resolvedOrigin}/auth` },
    plugins: [
      passkey({
        rpID,
        rpName: "BaoDanMap 保單地圖",
        origin: resolvedOrigin,
        registration: {
          requireSession: true,
          async afterVerification({ user }) {
            // A previously valid session can outlive allowlist membership.
            if (!(await isAllowedUser(env.AUTH_DB, user.id))) {
              throw new APIError("FORBIDDEN", { code: "ALLOWLIST_DENIED" });
            }
          },
        },
      }),
    ],
    secret: env.BETTER_AUTH_SECRET,
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            return (await isAllowed(env.AUTH_DB, user.email)) ? { data: user } : false;
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            return (await isAllowedUser(env.AUTH_DB, session.userId)) ? { data: session } : false;
          },
        },
      },
    },
  });
}

function withSecurityHeaders(resp: Response, appEnv?: string): Response {
  const headers = new Headers(resp.headers);
  headers.set("cache-control", "private, no-store");
  if (appEnv === "staging") {
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  return new Response(resp.body, { status: resp.status, headers });
}

function accountMismatch(request: Request, userId?: string): Response | null {
  const expected = request.headers.get("x-expected-user-id");
  return expected !== null && expected !== userId
    ? Response.json({ error: "conflict: active session account changed" }, { status: 409 })
    : null;
}

const ALLOWED_AUTH_ROUTES: Readonly<Record<string, "public" | "session" | "passkey_manage">> = {
  "GET /api/auth/get-session": "session",
  "POST /api/auth/sign-in/social": "public",
  "GET /api/auth/callback/google": "public",
  "POST /api/auth/sign-out": "public",
  "GET /api/auth/passkey/generate-authenticate-options": "public",
  "POST /api/auth/passkey/verify-authentication": "public",
  "GET /api/auth/passkey/generate-register-options": "passkey_manage",
  "POST /api/auth/passkey/verify-registration": "passkey_manage",
  "GET /api/auth/passkey/list-user-passkeys": "passkey_manage",
  "POST /api/auth/passkey/delete-passkey": "passkey_manage",
};

async function handleAuth(request: Request, path: string, env: Env, origin: string): Promise<Response> {
  const routeKind = Object.hasOwn(ALLOWED_AUTH_ROUTES, `${request.method} ${path}`)
    ? ALLOWED_AUTH_ROUTES[`${request.method} ${path}`]
    : undefined;
  if (!routeKind) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const auth = createAuth(env, origin);
  if (routeKind === "session") {
    const current = await auth.api.getSession({
      headers: request.headers,
      query: { disableRefresh: true },
    });
    if (!current?.user?.email || !(await isAllowed(env.AUTH_DB, current.user.email))) {
      return Response.json(null);
    }
  } else if (routeKind === "passkey_manage") {
    const session = await auth.api.getSession({
      headers: request.headers,
      query: { disableRefresh: true },
    });
    if (!session?.user?.id || !session.user.email) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    const mismatch = accountMismatch(request, session.user.id);
    if (mismatch) return mismatch;
    if (!(await isAllowed(env.AUTH_DB, session.user.email))) {
      return Response.json({ error: "forbidden: email not allowlisted" }, { status: 403 });
    }
  }

  const response = await auth.handler(request);
  if (response.status !== 200 ||
      !response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return response;
  }

  // Keep the session credential exclusively in Better Auth's HttpOnly cookie.
  const data = await response.json<{
    session?: { token?: string };
    user?: { email?: string };
  } | null>();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  if (routeKind === "session" && data && (!data.user?.email || !(await isAllowed(env.AUTH_DB, data.user.email)))) {
    headers.delete("set-cookie");
    return Response.json(null, { headers });
  }
  if (data && typeof data === "object" && !Array.isArray(data) && data.session) {
    delete data.session.token;
  }
  return Response.json(data, { headers });
}

async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const resolvedOrigin = resolveOrigin(url, env.APP_ENV);
  const host = request.headers.get("host");
  if (!resolvedOrigin || url.origin !== resolvedOrigin || (host !== null && host.toLowerCase() !== url.host)) {
    return Response.json({ error: "untrusted host" }, { status: 400 });
  }
  if (url.pathname === "/health" && request.method === "GET") {
    return Response.json({ ok: true, env: env.APP_ENV ?? "local" });
  }
  if (url.pathname.startsWith("/api/auth/")) {
    return handleAuth(request, url.pathname, env, resolvedOrigin);
  }

  // Synthetic Demo uses only its isolated public service binding.
  if (url.pathname.startsWith("/api/v1/demo/")) {
    try {
      const raw = await env.DEMO_PUBLIC.handleDemoRequest(request.method, url.pathname);
      const parsed = JSON.parse(raw) as { status: number; body: unknown };
      return Response.json(parsed.body, { status: parsed.status });
    } catch {
      return Response.json({ error: "demo service unavailable" }, { status: 502 });
    }
  }
  if (!url.pathname.startsWith("/api/v1/")) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const auth = createAuth(env, resolvedOrigin);
  const session = await auth.api.getSession({
    headers: request.headers,
    query: { disableRefresh: true },
  });
  if (!session?.user?.id || !session.user.email) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!(await isAllowed(env.AUTH_DB, session.user.email))) {
    return Response.json({ error: "forbidden: email not allowlisted" }, { status: 403 });
  }
  const mismatch = accountMismatch(request, session.user.id);
  if (mismatch) return mismatch;

  const isMutating = request.method !== "GET" && request.method !== "HEAD";
  if (isMutating) {
    if (request.headers.get("origin") !== resolvedOrigin) {
      return Response.json({ error: "forbidden: cross-origin write rejected" }, { status: 403 });
    }
    const mediaType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      return Response.json({ error: "unsupported media type: expected application/json" }, { status: 415 });
    }
  }
  if (request.signal.aborted) {
    return Response.json({ error: "request aborted" }, { status: 499 });
  }

  // Stream the body so api-go's deadline covers slow uploads. Never forward client identity headers.
  return env.API_GO.fetch(new Request(`https://api-go.internal${url.pathname}`, {
    method: request.method,
    headers: {
      "x-internal-verified-owner-id": `ba:${session.user.id}`,
      ...(isMutating ? { "content-type": "application/json" } : {}),
    },
    body: isMutating ? request.body : undefined,
    signal: request.signal,
  }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return withSecurityHeaders(await handleRequest(request, env), env.APP_ENV);
    } catch {
      return withSecurityHeaders(Response.json({ error: "service unavailable" }, { status: 502 }), env.APP_ENV);
    }
  },
};
