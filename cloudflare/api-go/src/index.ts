import type TenantDOService from "../../tenant-do/src/index";
import "./wasm_exec.js";
import wasmModule from "./api.wasm";

export interface Env {
  TENANT_DO_SERVICE: Service<TenantDOService>;
}

declare global {
  var Go: new () => {
    importObject: WebAssembly.Imports;
    run(instance: WebAssembly.Instance): Promise<void>;
  };
  var __onGoWasmReady: (() => void) | undefined;
  var __goHandleHTTP: (reqJSON: string) => Promise<string>;
  var __callTenantDO: (
    reqId: string,
    ownerId: string,
    op: string,
    payloadJSON: string,
  ) => Promise<string>;
}

type RequestContext = {
  env: Env;
  verifiedOwnerId: string;
  active: boolean;
};

const REQUEST_TIMEOUT_MS = 10_000;
const WASM_INIT_TIMEOUT_MS = 5_000;
const MAX_JSON_BODY_BYTES = 256 * 1024;
const activeRequests = new Map<string, RequestContext>();

class PayloadTooLargeError extends Error {
  constructor() {
    super("request body exceeds 256 KiB limit");
    this.name = "PayloadTooLargeError";
  }
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel("payload too large").catch(() => {});
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

globalThis.__callTenantDO = async (
  reqId: string,
  ownerId: string,
  op: string,
  payloadJSON: string,
) => {
  const ctx = activeRequests.get(reqId);
  if (!ctx || !ctx.active || !ctx.verifiedOwnerId || ownerId !== ctx.verifiedOwnerId) {
    throw new Error("forbidden: invalid or expired request context");
  }
  return await ctx.env.TENANT_DO_SERVICE.dispatchForOwner(ctx.verifiedOwnerId, op, payloadJSON);
};

let wasmReady: Promise<void> | null = null;
let activeWasmGen = 0;

async function ensureWasmReady(): Promise<void> {
  if (!wasmReady) {
    const gen = ++activeWasmGen;
    let settled = false;
    const { promise: readySignal, resolve, reject } = Promise.withResolvers<void>();
    wasmReady = readySignal;

    const failInit = (err: Error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (gen === activeWasmGen) {
          globalThis.__onGoWasmReady = undefined;
          wasmReady = null;
        }
        reject(err);
      }
    };

    const timer = setTimeout(() => {
      if (!settled) {
        failInit(new Error("Go WASM startup handshake timed out"));
        // Advance generation AFTER failInit clears wasmReady so any late instantiate cannot start Go.
        if (gen === activeWasmGen) activeWasmGen++;
      }
    }, WASM_INIT_TIMEOUT_MS);

    globalThis.__onGoWasmReady = () => {
      if (gen !== activeWasmGen) return;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        globalThis.__onGoWasmReady = undefined;
        resolve();
      }
    };

    void (async () => {
      try {
        const go = new globalThis.Go();
        const instance = await WebAssembly.instantiate(wasmModule, go.importObject);
        // Guard against late instantiate finishing after a timeout already invalidated this generation.
        if (gen !== activeWasmGen) return;

        void go.run(instance).then(
          () => {
            if (!settled) {
              failInit(new Error("Go WASM exited before signaling readiness"));
            } else if (gen === activeWasmGen) {
              wasmReady = null;
            }
          },
          (err: unknown) => {
            const error = err instanceof Error ? err : new Error(String(err));
            if (!settled) {
              failInit(error);
            } else if (gen === activeWasmGen) {
              wasmReady = null;
            }
          },
        );
      } catch (err) {
        failInit(err instanceof Error ? err : new Error(String(err)));
      }
    })();
    return readySignal;
  }
  return wasmReady;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const verifiedOwnerId = request.headers.get("x-internal-verified-owner-id") ?? "";
    if (!verifiedOwnerId.startsWith("ba:")) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    if (request.signal.aborted) {
      return Response.json({ error: "request aborted" }, { status: 499 });
    }

    const reqId = crypto.randomUUID();
    const ctx: RequestContext = {
      env,
      verifiedOwnerId,
      active: true,
    };
    activeRequests.set(reqId, ctx);

    const invalidate = () => {
      ctx.active = false;
      activeRequests.delete(reqId);
    };

    const { promise: abortOrTimeout, resolve: resolveEarly } = Promise.withResolvers<string>();
    const onAbort = () => {
      invalidate();
      resolveEarly(JSON.stringify({ status: 499, body: { error: "request aborted" } }));
    };
    request.signal.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      invalidate();
      resolveEarly(JSON.stringify({ status: 504, body: { error: "request timed out" } }));
    }, REQUEST_TIMEOUT_MS);

    const runPipeline = async (): Promise<string> => {
      await ensureWasmReady();
      if (!ctx.active) {
        return JSON.stringify({ status: 499, body: { error: "request aborted" } });
      }
      const url = new URL(request.url);
      let body = "";
      if (request.method !== "GET" && request.method !== "HEAD") {
        try {
          body = await readBoundedText(request, MAX_JSON_BODY_BYTES);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            return JSON.stringify({ status: 413, body: { error: err.message } });
          }
          throw err;
        }
      }
      if (!ctx.active) {
        return JSON.stringify({ status: 499, body: { error: "request aborted" } });
      }
      return await globalThis.__goHandleHTTP(
        JSON.stringify({
          reqId,
          method: request.method,
          path: url.pathname,
          body,
          verifiedOwnerId,
        }),
      );
    };

    try {
      const raw = await Promise.race([runPipeline(), abortOrTimeout]);
      const parsed = JSON.parse(raw) as { status: number; body: unknown };
      return Response.json(parsed.body, { status: parsed.status });
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", onAbort);
      invalidate();
    }
  },
};
