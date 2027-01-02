# 0005 後端採用 Go 之最低架構基線（sqlc + pgx + OpenAPI-first）

> **Proposed to be partially superseded by [`ADR-0006`](0006-cloudflare-native-architecture.md)**：在 ADR-0006 通過驗收並正式切換前，本文件基線與三條安全底線測試持續有效；正式切換後，PostgreSQL／`pgx`／`sqlc`／`goose` 資料層與 GoTrue JWKS 驗章測試將由「TS Better Auth／DO 原生 SQLite 平台層＋Go WASM 核心」及對應安全驗收取代，**保留** OpenAPI-first 契約與職責分界原則。

考量 V2 產品規格仍在收斂中，我們選擇以 Go 作為後端主力語言，並先鎖定「最低架構基線」，確保型別契約、資料隔離與安全底線從第一天就到位，同時避免過早過度設計。

我們決定採用以下 Go 後端最低基線：

1. **資料存取層（無 ORM）**：採用 **`sqlc` + `pgx/v5`**。透過純 `.sql` 查詢檔自動生成強型別 Go 程式碼，避免 ORM 魔法，並原生支援現行資料庫重度依賴的 PostgreSQL RLS（交易區域 `set_config`）、`text[]`、`jsonb` 與 `pgvector`。
2. **Schema 遷移**：使用 `goose` 管理純 `.sql` 向前遷移檔，完整保留 PostgreSQL RLS、複合外鍵與觸發器，並僅由 `migrator_role` 執行。
3. **API 契約與文件（OpenAPI-first）**：以單一 OpenAPI 規格為真源，後端用 **`oapi-codegen`** 生成 Go server interface，前端搭配 **`openapi-typescript`** 生成型別，並使用 **Scalar** 提供互動式 API 文件。
4. **防義大利麵三層分界**：強制區分 `handler`（HTTP 綁定、認證依賴與錯誤映射）、`service`（商業邏輯與交易編排）與 `store`（`sqlc` 生成查詢與資料庫存取）；靜態參數、對照表與假資料一律抽成獨立 `.json` 或資料檔，禁止夾在 handler 或邏輯層。
5. **PDF／OCR 介面契約**：僅先在 Go 定義解析介面（輸入 PDF → 產出含 `page_no` 之結構化條文分段），不預先綁死外部 CLI，後續依繁中表格與頁碼實測結果再決定實作（如 VLM 逐頁處理或獨立解析工具）。
6. **背景任務最低限制**：不引進 Redis 或獨立佇列服務；沿用既有 PostgreSQL 管理任務狀態（未來實作非同步任務時優先評估 `pgx` 原生之 River queue）。
7. **3 條不可妥協的安全底線測試**：
   - **跨戶 RLS ＋ `pgxpool` 連線複用隔離**：驗證 User A 無法讀寫 User B，且連線池複用同一條連線時不會殘留 `app.current_owner_id` 或 Demo 權限。
   - **Demo 唯讀隔離**：驗證免 JWT 之 `/api/v1/demo/*` 只能讀 `synthetic_demo`，無法讀取私有資料且任何寫入皆失敗。
   - **GoTrue JWKS 驗章**：驗證壞簽章、過期、錯誤 `iss` 或 `aud` 之 token 一律回 `401`。

## Consequences

- 透過 `sqlc` + OpenAPI-first 在編譯期鎖住 DB 與前後端型別契約。
- 安全風險由上述 3 條不可妥協的底線測試兜底，其餘 CRUD 細節測試隨 V2 規格定案持續補齊。
