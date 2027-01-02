import { WorkerEntrypoint } from "cloudflare:workers";

export interface Env {
  DEMO_DB: D1Database;
}

const FIXED_DEMO_CLAUSE_IDS: Record<string, true> = {
  "demo-clause-v1": true,
};

const FIXED_DEMO_ID_LIST = Object.keys(FIXED_DEMO_CLAUSE_IDS);

export default class DemoPublicService extends WorkerEntrypoint<Env> {
  async fetch(): Promise<Response> {
    return Response.json({ error: "internal rpc only" }, { status: 404 });
  }

  async handleDemoRequest(method: string, pathname: string): Promise<string> {
    if (method !== "GET") {
      return JSON.stringify({ status: 405, body: { error: "demo mode is read-only" } });
    }

    if (pathname === "/api/v1/demo/clause-versions") {
      const placeholders = FIXED_DEMO_ID_LIST.map(() => "?").join(", ");
      const rows = await this.env.DEMO_DB.prepare(
        `SELECT id, insurer, product_name, version_label, source_type
         FROM demo_clause_versions
         WHERE source_type = 'synthetic_demo' AND id IN (${placeholders})
         ORDER BY id`,
      )
        .bind(...FIXED_DEMO_ID_LIST)
        .all();
      return JSON.stringify({ status: 200, body: { items: rows.results } });
    }

    const match = pathname.match(/^\/api\/v1\/demo\/clause-versions\/([^/]+)\/sections$/);
    if (match) {
      let clauseId: string;
      try {
        clauseId = decodeURIComponent(match[1]);
      } catch {
        return JSON.stringify({ status: 400, body: { error: "invalid url encoding" } });
      }
      if (!Object.hasOwn(FIXED_DEMO_CLAUSE_IDS, clauseId)) {
        return JSON.stringify({ status: 404, body: { error: "unknown synthetic demo sample id" } });
      }
      const rows = await this.env.DEMO_DB.prepare(
        `SELECT id, clause_version_id, article_no, page_no, excerpt
         FROM demo_clause_sections
         WHERE clause_version_id = ?
         ORDER BY page_no, id`,
      )
        .bind(clauseId)
        .all();
      return JSON.stringify({ status: 200, body: { items: rows.results } });
    }

    return JSON.stringify({ status: 404, body: { error: "not found" } });
  }
}
