import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

export interface Env {
  TENANT_DO: DurableObjectNamespace<TenantDO>;
}

type RpcEnvelope = { status: number; body: unknown };

class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

const VALID_POLICY_STATUSES: Record<string, true> = {
  active: true,
  lapsed: true,
  terminated: true,
};

const VALID_COVERAGE_CATEGORIES: Record<string, true> = {
  hospital: true,
  surgery: true,
  actual_expense: true,
  cancer: true,
  critical_illness: true,
  accident: true,
  life: true,
  other: true,
};

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function validateIsoCalendarDate(val: string, field: string): string {
  const m = ISO_DATE_RE.exec(val);
  if (!m) {
    throw new ValidationError(`${field} must be YYYY-MM-DD`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    throw new ValidationError(`${field} is not a valid calendar date: ${val}`);
  }
  return val;
}

function requireNonEmptyString(val: unknown, field: string): string {
  if (typeof val !== "string" || val.trim() === "") {
    throw new ValidationError(`${field} must be a non-empty string`);
  }
  return val.trim();
}

function validateCategories(raw: unknown): string[] {
  let list: unknown;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      throw new ValidationError("categories must be a valid JSON array");
    }
  } else {
    throw new ValidationError("categories must be a non-empty array");
  }
  if (!Array.isArray(list) || list.length === 0) {
    throw new ValidationError("categories must contain at least one category");
  }
  const normalized: string[] = [];
  for (const item of list) {
    if (typeof item !== "string" || !Object.hasOwn(VALID_COVERAGE_CATEGORIES, item)) {
      throw new ValidationError(`invalid coverage category: ${String(item)}`);
    }
    if (!normalized.includes(item)) normalized.push(item);
  }
  return normalized;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export class TenantDO extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ctx.blockConcurrencyWhile(async () => {
      this.ensureSchema();
    });
  }

  private getVersion(): number {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS schema_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL
      );
    `);
    const rows = this.sql.exec(`SELECT version FROM schema_meta WHERE id = 1`).toArray();
    if (rows.length === 0) {
      this.sql.exec(`INSERT INTO schema_meta (id, version) VALUES (1, 0)`);
      return 0;
    }
    return Number(rows[0].version);
  }

  private ensureSchema(): void {
    let version = this.getVersion();
    if (version < 1) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`
          CREATE TABLE IF NOT EXISTS policies (
            id TEXT PRIMARY KEY,
            insurer TEXT NOT NULL,
            policy_tail TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('active', 'lapsed', 'terminated')),
            effective_date TEXT NOT NULL,
            deleted_at TEXT,
            delete_generation INTEGER NOT NULL DEFAULT 0
          );

          CREATE TABLE IF NOT EXISTS coverages (
            id TEXT PRIMARY KEY,
            policy_id TEXT NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            categories_json TEXT NOT NULL,
            clause_readiness TEXT NOT NULL CHECK (clause_readiness IN ('ready', 'draft', 'missing')) DEFAULT 'missing',
            deleted_at TEXT
          );

          CREATE TABLE IF NOT EXISTS idempotency_keys (
            key TEXT PRIMARY KEY,
            request_hash TEXT NOT NULL DEFAULT '',
            response_json TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );

          CREATE TABLE IF NOT EXISTS medical_events (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            deleted_at TEXT,
            delete_generation INTEGER NOT NULL DEFAULT 0
          );

          CREATE TABLE IF NOT EXISTS event_clause_notes (
            event_id TEXT PRIMARY KEY REFERENCES medical_events(id) ON DELETE CASCADE,
            note TEXT NOT NULL DEFAULT '',
            version INTEGER NOT NULL DEFAULT 1
          );

          UPDATE schema_meta SET version = 1 WHERE id = 1;
        `);
      });
      version = 1;
    }

    if (version < 2) {
      this.ctx.storage.transactionSync(() => {
        const cols = this.sql.exec(`PRAGMA table_info(idempotency_keys)`).toArray();
        const hasRequestHash = cols.some((c) => String(c.name) === "request_hash");
        if (!hasRequestHash) {
          this.sql.exec(`ALTER TABLE idempotency_keys ADD COLUMN request_hash TEXT NOT NULL DEFAULT ''`);
        }
        UPDATE_VER: {
          this.sql.exec(`UPDATE schema_meta SET version = 2 WHERE id = 1`);
          break UPDATE_VER;
        }
      });
    }
  }

  async dispatch(op: string, payloadJSON: string): Promise<string> {
    let payload: Record<string, unknown> = {};
    if (payloadJSON) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(payloadJSON);
      } catch {
        return JSON.stringify({ status: 400, body: { error: "invalid json payload" } });
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return JSON.stringify({ status: 400, body: { error: "payload must be a JSON object" } });
      }
      payload = parsed as Record<string, unknown>;
    }

    let result: RpcEnvelope;
    try {
      switch (op) {
        case "listCoverageMap":
          result = this.listCoverageMap();
          break;
        case "createPolicyWithCoverage":
          result = await this.createPolicyWithCoverage(payload);
          break;
        default:
          result = { status: 400, body: { error: `unknown op: ${op}` } };
      }
    } catch (err) {
      if (err instanceof ValidationError) {
        result = { status: 400, body: { error: err.message } };
      } else if (err instanceof ConflictError) {
        result = { status: 409, body: { error: err.message } };
      } else {
        result = { status: 500, body: { error: "internal storage error" } };
      }
    }
    return JSON.stringify(result);
  }

  private listCoverageMap(): RpcEnvelope {
    const policies = this.sql
      .exec(`SELECT id, insurer, policy_tail, status, effective_date FROM policies WHERE deleted_at IS NULL ORDER BY id`)
      .toArray();
    const coverages = this.sql
      .exec(`SELECT id, policy_id, name, categories_json, clause_readiness FROM coverages WHERE deleted_at IS NULL ORDER BY id`)
      .toArray();
    return { status: 200, body: { schema_version: this.getVersion(), policies, coverages } };
  }

  private async createPolicyWithCoverage(p: Record<string, unknown>): Promise<RpcEnvelope> {
    const policyId = requireNonEmptyString(p.policy_id, "policy_id");
    const insurer = requireNonEmptyString(p.insurer, "insurer");
    const policyTail = requireNonEmptyString(p.policy_tail, "policy_tail");
    const status = requireNonEmptyString(p.status, "status");
    if (!Object.hasOwn(VALID_POLICY_STATUSES, status)) {
      throw new ValidationError(`invalid policy status: ${status}`);
    }
    const effectiveDate = validateIsoCalendarDate(
      requireNonEmptyString(p.effective_date, "effective_date"),
      "effective_date",
    );
    const coverageId = requireNonEmptyString(p.coverage_id, "coverage_id");
    const coverageName = requireNonEmptyString(p.coverage_name, "coverage_name");
    const categories = validateCategories(p.categories ?? p.categories_json);
    const categoriesJson = JSON.stringify(categories);
    const idempotencyKey =
      typeof p.idempotency_key === "string" && p.idempotency_key.trim() !== ""
        ? p.idempotency_key.trim()
        : undefined;

    const canonicalPayload = JSON.stringify({
      policyId,
      insurer,
      policyTail,
      status,
      effectiveDate,
      coverageId,
      coverageName,
      categories,
    });
    const requestHash = idempotencyKey ? await sha256Hex(canonicalPayload) : "";

    let outcome: RpcEnvelope = { status: 500, body: { error: "unhandled" } };
    this.ctx.storage.transactionSync(() => {
      if (idempotencyKey) {
        const hit = this.sql
          .exec(`SELECT request_hash, response_json FROM idempotency_keys WHERE key = ?`, idempotencyKey)
          .toArray();
        if (hit.length > 0) {
          const storedHash = String(hit[0].request_hash);
          // Fail-closed: legacy v1 rows migrated without a hash cannot prove payload equality.
          if (!storedHash || storedHash !== requestHash) {
            throw new ConflictError(
              storedHash
                ? "idempotency_key reused with different request payload"
                : "legacy idempotency_key lacks payload hash; verify existing state before retrying",
            );
          }
          outcome = {
            status: 200,
            body: { idempotent_replay: true, ...JSON.parse(String(hit[0].response_json)) },
          };
          return;
        }
      }

      this.sql.exec(
        `INSERT INTO policies (id, insurer, policy_tail, status, effective_date) VALUES (?, ?, ?, ?, ?)`,
        policyId,
        insurer,
        policyTail,
        status,
        effectiveDate,
      );
      this.sql.exec(
        `INSERT INTO coverages (id, policy_id, name, categories_json) VALUES (?, ?, ?, ?)`,
        coverageId,
        policyId,
        coverageName,
        categoriesJson,
      );
      const created = { policy_id: policyId, coverage_id: coverageId };
      if (idempotencyKey) {
        this.sql.exec(
          `INSERT INTO idempotency_keys (key, request_hash, response_json) VALUES (?, ?, ?)`,
          idempotencyKey,
          requestHash,
          JSON.stringify(created),
        );
      }
      outcome = { status: 201, body: { idempotent_replay: false, ...created } };
    });

    return outcome;
  }
}

export default class TenantDOService extends WorkerEntrypoint<Env> {
  async dispatchForOwner(ownerId: string, op: string, payloadJSON: string): Promise<string> {
    if (!ownerId || !ownerId.startsWith("ba:")) {
      return JSON.stringify({ status: 401, body: { error: "invalid owner identity" } });
    }
    const id = this.env.TENANT_DO.idFromName(ownerId);
    const stub = this.env.TENANT_DO.get(id, { locationHint: "apac" });
    return await stub.dispatch(op, payloadJSON);
  }
}
