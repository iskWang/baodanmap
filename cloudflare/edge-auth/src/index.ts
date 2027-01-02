import { betterAuth } from "better-auth";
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

function createAuth(env: Env, origin: string) {
  return betterAuth({
    database: {
      dialect: new D1Dialect({ database: env.AUTH_DB }),
      type: "sqlite",
    },
    baseURL: origin,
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
            const email = String(user.email ?? "").trim().toLowerCase();
            if (!email) return false;
            const allowed = await env.AUTH_DB.prepare(
              `SELECT email FROM allowed_emails WHERE lower(email) = ?`,
            )
              .bind(email)
              .first();
            if (!allowed) {
              return false;
            }
            return { data: user };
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return withSecurityHeaders(
        Response.json({ ok: true, env: env.APP_ENV ?? "local" }),
        env.APP_ENV,
      );
    }

    // 1. Better Auth surface (Google OAuth + AUTH_DB whitelist)
    if (url.pathname.startsWith("/api/auth/")) {
      const auth = createAuth(env, url.origin);
      const resp = await auth.handler(request);
      return withSecurityHeaders(resp, env.APP_ENV);
    }

    // 2. Public Synthetic Demo surface -> isolated DEMO_PUBLIC Worker (holds DEMO_DB only)
    if (url.pathname.startsWith("/api/v1/demo/")) {
      const raw = await env.DEMO_PUBLIC.handleDemoRequest(request.method, url.pathname);
      const parsed = JSON.parse(raw) as { status: number; body: unknown };
      return withSecurityHeaders(
        Response.json(parsed.body, { status: parsed.status }),
        env.APP_ENV,
      );
    }

    // 3. Authenticated Private API -> verify Session (401) -> allowlist (403) -> CSRF Origin/MediaType
    if (url.pathname.startsWith("/api/v1/")) {
      const auth = createAuth(env, url.origin);
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session?.user?.id || !session.user.email) {
        return withSecurityHeaders(
          Response.json({ error: "unauthorized" }, { status: 401 }),
          env.APP_ENV,
        );
      }

      // Enforce allowlist on active sessions (immediate revocation if email removed from allowed_emails)
      const allowed = await env.AUTH_DB.prepare(
        `SELECT email FROM allowed_emails WHERE lower(email) = ?`,
      )
        .bind(session.user.email.trim().toLowerCase())
        .first();
      if (!allowed) {
        return withSecurityHeaders(
          Response.json({ error: "forbidden: email not allowlisted" }, { status: 403 }),
          env.APP_ENV,
        );
      }

      const isMutating = request.method !== "GET" && request.method !== "HEAD";
      if (isMutating) {
        const origin = request.headers.get("origin");
        if (!origin || origin !== url.origin) {
          return withSecurityHeaders(
            Response.json({ error: "forbidden: cross-origin write rejected" }, { status: 403 }),
            env.APP_ENV,
          );
        }
        const mediaType = (request.headers.get("content-type") ?? "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (mediaType !== "application/json") {
          return withSecurityHeaders(
            Response.json({ error: "unsupported media type: expected application/json" }, { status: 415 }),
            env.APP_ENV,
          );
        }
      }

      if (request.signal.aborted) {
        return withSecurityHeaders(
          Response.json({ error: "request aborted" }, { status: 499 }),
          env.APP_ENV,
        );
      }

      const verifiedOwnerId = `ba:${session.user.id}`;

      // Stream request.body directly over internal Service Binding so api-go's deadline covers slow uploads too.
      const internalReq = new Request(`https://api-go.internal${url.pathname}`, {
        method: request.method,
        headers: {
          "x-internal-verified-owner-id": verifiedOwnerId,
          ...(isMutating ? { "content-type": "application/json" } : {}),
        },
        body: isMutating ? request.body : undefined,
        signal: request.signal,
      });

      const resp = await env.API_GO.fetch(internalReq);
      return withSecurityHeaders(resp, env.APP_ENV);
    }

    return withSecurityHeaders(Response.json({ error: "not found" }, { status: 404 }), env.APP_ENV);
  },
};
