CREATE TABLE IF NOT EXISTS demo_clause_versions (
  id TEXT PRIMARY KEY NOT NULL,
  insurer TEXT NOT NULL,
  product_name TEXT NOT NULL,
  version_label TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type = 'synthetic_demo')
);

CREATE TABLE IF NOT EXISTS demo_clause_sections (
  id TEXT PRIMARY KEY NOT NULL,
  clause_version_id TEXT NOT NULL REFERENCES demo_clause_versions(id) ON DELETE CASCADE,
  article_no TEXT NOT NULL,
  page_no INTEGER NOT NULL CHECK (page_no > 0),
  excerpt TEXT NOT NULL
);

INSERT OR IGNORE INTO demo_clause_versions (id, insurer, product_name, version_label, source_type)
VALUES ('demo-clause-v1', '合成範例人壽', '安心住院醫療終身保險（合成）', '2026-demo', 'synthetic_demo');

INSERT OR IGNORE INTO demo_clause_sections (id, clause_version_id, article_no, page_no, excerpt)
VALUES ('demo-sec-1', 'demo-clause-v1', '第 5 條', 2, '本契約所稱住院，係指被保險人經醫師診斷其疾病或傷害必須入住醫院，且正式辦理住院手續並確實在醫院接受診療者。（合成範例條文，僅供介面體驗）');
