# 0006 改採 Cloudflare 原生架構（TS Auth/DO 平台層＋Go WASM 核心＋多庫實體隔離）與全鏈路 ZDR 門檻

> **狀態**：`Proposed`（提案中；已完成本機 `workerd` 六項最小 PoC 驗證。**在通過本文第 6 節所有遠端與安全驗收門檻並正式切換前，現行程式碼仍須全面遵守 `ADR-0003`、`ADR-0004`、`ADR-0005` 既有規則**。）
>
> **預計取代範圍（正式切換並升為 `Accepted` 後生效）**：
> - 取代 [`ADR-0003`](0003-standalone-gotrue-with-owned-postgres.md)（獨立 GoTrue 容器與自架 PostgreSQL）。
> - 部分取代 [`ADR-0004`](0004-public-vs-private-llm-routing-and-redacted-import.md)（解除「私人條款與醫療資料必須本機 self-host／本機 PyMuPDF」限制；**保留並強化**零原圖與遮罩圖留存、匯入白名單與台灣 PII 掃描、最敏感分流原則與全鏈路 ZDR 啟用門檻）。
> - 部分取代 [`ADR-0005`](0005-go-backend-baseline.md) 之 PostgreSQL／`pgx`／`sqlc`／`goose` 資料層基線與 GoTrue JWKS 驗章測試；**保留** OpenAPI-first 契約、三層職責分界與三大安全底線測試精神（遷移為 Better Auth Session 撤銷、每戶 DO 隔離與 Demo 唯讀測試）。

## 背景與為何排除 `cloudflare/computer`

BaoDanMap 不打算長期自架維運 Docker、PostgreSQL 與獨立 GoTrue，決定轉向以 **Cloudflare 原生託管**為主的免維運架構。

評估過 `cloudflare/computer`（Durable Object SQLite 虛擬檔案系統＋Agent 執行沙盒）後，決定**不採用**：
- BaoDanMap 的核心資料是高度關聯的結構化業務紀錄（`Policy`、`Coverage`、`ClauseVersion`、`MedicalEvent`、`GuidedContext`、`ClinicalFact`、`event_clause_notes`），且維持低自主度 AI（不做理賠判定），沒有讓模型操作虛擬檔案系統或動態執行程式碼的需求。
- 在僅採 Stable 元件的前提（不依賴 Experimental 的 `ContainerBackend` 與 `WorkerShellBackend`）下，`cloudflare/computer` 無法提供 Linux／Python 解析繁中 PDF 表格；若要以每位使用者一顆 Durable Object 做實體隔離，直接使用 **Durable Object 原生 SQLite** 比多包一層虛擬檔案系統更單純且權限面更小。

## 架構決策

### 1. 執行期與職責邊界（TS 平台層＋Go WASM 核心）

- **TS Auth Worker（Better Auth ＋獨立 `AUTH_DB` D1）**：於 Cloudflare Workers 上運行 Better Auth（搭配 D1 adapter 如 `kysely`＋`kysely-d1` 或 Drizzle D1），負責註冊登入、Session 狀態管理、登出即時撤銷與 Cookie CSRF 防護。
- **Go WASM（核心業務層）**：以標準 Go 編譯為 `GOOS=js GOARCH=wasm`，負責 HTTP 路由、OpenAPI 契約驗證、領域規則與純並排原文對照組裝，**不直接持有任意 SQL 執行權限**。
- **TS Durable Object 儲存層（`TenantDO`）**：管理原生 DO SQLite（`ctx.storage.sql`）生命週期與 schema 遷移，對 Go 層只暴露**完整業務操作 RPC**（例如 `createPolicyWithCoverage`、`updateNote`、`deleteEvent`），嚴禁暴露任意 SQL 或逐行資料庫代理。所有跨表寫入包在單一 `ctx.storage.transactionSync` 內，交易絕不跨多次 Go↔TS RPC。
- **併發安全與生命週期綁定橋接**：Go WASM 呼叫 TS DO bridge 嚴禁使用單一全域 callback。TS 入口於驗證 Session 後建立一次性請求上下文 `reqId → { verifiedOwnerId, targetDoId, active }`，且**唯一信任來源為 TS Auth 驗證結果**；Go 傳回之 `reqId` 與 `ownerId` 須同時符合該記錄，且 `TenantDO` 路由鍵僅由 TS 端 `verifiedOwnerId` 計算。請求正常完成、失敗、逾時或取消時（`finally`／`AbortSignal`），必須立即刪除並作廢該 `reqId`，任何晚到回呼一律拒絕。

### 2. 多庫與雙桶實體隔離＋最小權限

- **私人業務資料 → 每位使用者一顆 `TenantDO`（原生 SQLite）**：存放 `policies`、`coverages`、`coverage_effective_periods`、`private_upload` 條款與分段、`medical_events`、`event_guided_contexts`、`clinical_facts`、`event_clause_notes`、`idempotency_keys`、`pending_uploads` 與 `schema_meta`，以實體隔離取代原本 PostgreSQL RLS。
- **公開標準條款 → 獨立 `PUBLIC_CATALOG_DB`（D1）＋獨立 `PUBLIC_CLAUSES_BUCKET`（R2）**：僅存放已核實無個資與簽章之公開條款與原檔。
- **合成範例 → 獨立 `DEMO_DB`（D1）**：僅存放 `synthetic_demo` 合成樣本；匿名 `/api/v1/demo/*` 入口以獨立權限隔離，**不得綁定或存取 `TENANT_DO`、`AUTH_DB`、`PUBLIC_CATALOG_DB` 或 `PRIVATE_CLAUSES_BUCKET`**；只接受固定合成樣本 ID、所有寫入一律失敗，且絕不開放真實檔案上傳 OCR。
- **認證資料 → 獨立 `AUTH_DB`（D1）**：專屬 Better Auth，其他 Worker 不得直接讀寫。
- **私人條款 PDF 原檔 → 獨立 `PRIVATE_CLAUSES_BUCKET`（R2）**：僅授權入口可讀且嚴禁共用快取（`Cache-Control: private, no-store`）；公開讀取與匿名 Demo 入口完全不綁定此桶。
- **零影像留存（原圖與遮罩圖皆禁存）**：保單、診斷書與收據之**原圖與遮罩圖**僅於一次性 OCR 處理期間短暫存在於記憶體中，無論成功、失敗、逾時或取消皆須立即丟棄，**嚴禁寫入 R2、DO、D1、持久佇列、後端日誌、追蹤、瀏覽器快取（`Cache-Control: no-store`）或診斷紀錄**。
- **向量檢索策略**：既有 `embedding` 欄位本為可空且非核心功能依賴，初期不導入 Vectorize，先採戶內關鍵字、保障分類與人工選擇；未來若啟用向量搜尋，私人查詢與向量仍受全鏈路 ZDR 限制（即使檢索目標為公開條款）。

### 3. 三大不可妥協契約

1. **不可偽造身分傳遞契約（TS Auth ↔ Go API ↔ `TenantDO`）**
   - **唯一驗證模式（鎖定）**：採「**TS Auth Worker 內部 Session 驗證**（經 Service Binding 即時查驗 `AUTH_DB` 有效 Session 與撤銷狀態）」，確保登出後舊憑證立即失效（若未來改採非對稱 JWT＋JWKS，必須另以 ADR 修訂明定可信內部 JWKS 端點與撤銷機制）。
   - 以已驗證之 `issuer + subject`（Better Auth 內部穩定 `user.id` 加上固定命名空間前綴）映射穩定內部 `owner_id` 作為 DO 路由鍵；**嚴禁信任客戶端傳入之 `X-Owner-Id` 或 DO ID**。
   - 缺憑證、已登出憑證、偽造標頭或過期 Session 一律回 `401`，絕不靜默降級為 Demo。
2. **DO ↔ D1 跨庫公開條款引用、撤回與戶內一致性契約**
   - DO 內 `coverages` 明確區分私人條款引用（戶內外鍵）與公開條款引用（必須保存不可變 `public_clause_version_id`、`revision` 與內容 `sha256` 雜湊，不可只存無來源 UUID）。
   - **跨庫撤回與讀取降級規則**：綁定寫入前須驗證 `PUBLIC_CATALOG_DB` 中該版本為 `active`；為處理「查驗後、DO 寫入前條款被撤回」的跨庫競態，**所有會將條款標示為「條款已就緒」或引用條文的讀取路徑（含保障總覽 `CoverageMap`、保障明細與純並排對照）皆須向 `PUBLIC_CATALOG_DB` 核對該版本現行狀態**，若已撤回則立即標示為「條款已撤回待核對」並禁止當作有效條款使用。若 `PUBLIC_CATALOG_DB` 暫時不可用，禁止新綁定與重新驗證，既有畫面僅可唯讀顯示先前記錄之條款版本識別並加上「無法驗證公開目錄最新狀態」降級警示，嚴禁綁定 `synthetic_demo`。
   - 更換條款時清除已驗證狀態，且舊條款已刪除不得阻擋保障刪除。
   - 戶內保留同戶同事件約束、不可更換之事件／保障身分、`event_clause_notes` 樂觀鎖版本號（版本不符回 `409 Conflict`）與 `idempotency_key` 防重送重複建檔。
3. **R2＋DO 上傳孤兒清除、刪除補償、防復活與多戶遷移契約**
   - **上傳中斷與逾時競態防孤兒**：私人條款 PDF 每次上傳一律由伺服器端產生**全域唯一且不可重用之隨機 `r2_key`**（如 UUIDv7，嚴禁重用既有或已刪除之 key），並採兩階段——先於 DO 寫入 `pending_uploads(r2_key, expires_at, state='pending')`，再寫入 `PRIVATE_CLAUSES_BUCKET`，完成後於 DO 單一原子交易內僅允許由 `pending → active`。排程清掃逾期項目時，必須先於 DO 單一原子交易內以條件更新（`WHERE state = 'pending' AND expires_at < now`）將紀錄轉為 `expired`，**僅在成功轉為 `expired` 後才可刪除對應 R2 物件**（防止清掃依舊狀態誤刪剛轉為 `active` 的 PDF）；若在途的 R2 寫入於清掃後才完成，DO 必須拒絕將 `expired` 轉為 `active` 並觸發補刪該 R2 物件；另由定期對帳清掃處理未登記孤兒物件時，**同樣必須先經同一個 DO 原子操作取得刪除資格（對逾時 `pending` 原子轉為 `expired`；對未登記且逾寬限期之物件，原子寫入該 `r2_key` 為 `expired` 鎖定禁止後續重新登記或啟用）後才可刪除 R2 物件**，嚴禁依舊快照直接刪檔。
   - **刪除帳本先落盤、線上補償與備份還原防復活**：刪除私人資料必須**先以冪等鍵持久寫入獨立於 DO 備份之外的 `DELETION_LEDGER_DB` 並確認寫入成功**（帳本寫入失敗即回報刪除失敗，不得視為完成），再於 DO 標記 `deleted_at` 並遞增 `delete_generation` 撤銷存取，最後回報成功並由可重試清掃任務移除 `PRIVATE_CLAUSES_BUCKET` 物件與索引。若帳本寫入成功後、DO 標記刪除前程序中斷，**線上 `TenantDO` 啟動與背景對帳補償皆須檢查並重播該租戶未同步之帳本刪除紀錄**（不限於備份還原），確保已寫入帳本的刪除必定生效。任何 DO 備份還原於重新對外提供服務前，亦須先依 `DELETION_LEDGER_DB` 重套該租戶所有刪除紀錄並確認對應 R2 物件已清除，防止舊備份讓已刪資料復活。
   - **晚到任務防復活**：非同步條款解析提交時，須於 DO 同一交易檢查 `deleted_at IS NULL`、預期 `revision` 與任務世代；晚到或重送任務一律拒收（`410`／不發布）。
   - **多戶獨立遷移**：每顆 DO 維護 `schema_meta(version)`，於 `blockConcurrencyWhile` 搭配 `transactionSync` 執行單戶原子升級；單戶升級失敗必回滾，不得影響其他租戶存取或升級。

### 4. AI、TypeSafe AI（Jev）與雲端 PDF／OCR 之全鏈路 ZDR 門檻

- **全鏈路 ZDR 啟用條件**：不得以「付費方案」推定符合零留存；啟用任何處理私人資料（含去識別化症狀文字與私人條款 PDF）之雲端模型前，必須具備實際供應商、模型、端點、帳戶方案與所有中介服務（閘道、日誌、追蹤、快取、佇列、重試）之零留存條款，以及停用內容日誌、共用快取與非 ZDR 自動備援的設定證據。**未取得證明前，相關功能維持停用（但不阻擋本 ADR 定案）**。
- **保留匯入過濾與 OCR 外送界線**：模型零留存不取代匯入過濾；繼續適用 `ADR-0004` 與 `PRODUCT.md` 之 `RedactedImport` 規則（OCR 自動略過姓名、身分證字號、病歷號與完整保單號，前後端欄位白名單驗證與台灣 PII 掃描阻擋）。即便取得全鏈路 ZDR 證明，保單、診斷書與收據影像在送往 ZDR 雲端 OCR 前仍須預設於裝置端／瀏覽器端先做個資欄位遮罩（未遮罩原圖不得送出），且原圖與遮罩圖在成功、失敗、逾時、取消四種結束狀態下皆即時丟棄。
- **混合資料採最敏感分流原則**：凡模型輸入或檢索查詢包含任一私人資料（私人條款、私人醫療事實或去識別化症狀文字），即使同時引用 `public_catalog` 公開條款，整份請求**一律強制走全鏈路 ZDR 核准路徑，嚴禁走公開端點或共用快取**；無核准 ZDR 端點時，退回戶內關鍵字搜尋與手動對應（既有 `ADR-0004` 之「混合資料僅限本機」於取得全鏈路 ZDR 證明後放寬為「全鏈路 ZDR 核准端點」，未取得證明前仍禁止外送）。
- **公開條款（`public_catalog`）**：僅限已核實不含任何個資頁與簽章的公開文件，允許使用 Cloudflare Workers AI 處理複雜表格；不得因私人上傳檔看似標準條款就改走公開模型。
- **私人條款 PDF 與一次性照片 OCR**：取得全鏈路 ZDR 證明後，才可啟用付費雲端 VLM；未驗證前，**文字型 PDF 退回前端瀏覽器抽字（如 `pdf.js`）＋手動核對，掃描型 PDF 與照片一律退回手動輸入**（`pdf.js` 抽字不得充當掃描圖片 OCR）。
- **TypeSafe AI（Jev）邊界**：未驗證全鏈路 ZDR 前維持停用；驗證通過後，亦**僅限用於 `GuidedContext` 產生中立澄清問題**，系統保留 `unknown`、由使用者自行點選事故經過，**不得顯示病因機率百分比、不得自動填寫原因、不得改變路由或隱藏任何保障，亦絕不改寫固定通用之 `PreTreatmentChecklist`**。

## 5. 本機 PoC 驗證紀錄（2027-01-02）

於本機真實 Workers runtime（`wrangler 4.135.0` / `workerd`，`go 1.27.3`，`better-auth@1.7.32`＋`kysely-d1@0.4.0`）完成六項最小 PoC 門檻驗證：
1. **真實執行與持久化**：Go WASM → TS `TenantDO` 原生 SQLite 讀寫，完全關閉並重啟 `wrangler dev` 後，既有保單、保障與 `schema_version=2` 完整保留。
2. **單 DO 原子交易**：`createPolicyWithCoverage` 第二筆違反 `CHECK` 約束時，第一筆保單同步回滾。
3. **競態、重送、防復活**：兩裝置同版號並發改備忘回 `[200, 409]`；同 `idempotency_key` 重送回 `200` 不重複建檔；刪後晚到更新回 `410`。
4. **身分隔離與 Auth**：未登入與偽造 `X-Owner-Id`／Cookie 皆回 `401`（不降級 Demo）；跨戶隔離通過；Better Auth 註冊登入與 CSRF `Origin` 防護正常運作。
5. **體積與延遲**：`api.wasm` 4.3 MB（gzip **1.16 MiB**）；總上傳 6.04 MiB（gzip **1.50 MiB**）；WASM 冷啟動 **16 ms**；暖 `CoverageMap`（n=10）平均 **4.75 ms**、最高 **5.75 ms**。
6. **多戶 DO 遷移**：單戶注入升級失敗乾淨回滾至 `v1`，他戶獨立升至 `v2` 不受影響，重試後恢復升至 `v2`。

> 本機 PoC **不等於**遠端生產驗收，亦**不構成**任何供應商之 ZDR 證明。

## 6. 正式切換與升為 `Accepted` 前之必過驗收門檻

1. **遠端效能與體積預算**：部署至 Cloudflare 遠端預覽環境實測，總 Worker gzip 體積須 `< 2.5 MiB`（Free 3 MiB 安全餘裕；若採 Paid 方案須 `< 8.0 MiB`），冷啟動 `< 500 ms`，暖 `CoverageMap` P95 `< 150 ms`。
2. **安全與隔離負向驗收清單（全數自動化測試通過）**：
   - 已登出 Session 重用、缺憑證、偽造標頭、過期憑證皆回 `401` 且絕不降級 Demo。
   - 兩戶並發交錯請求零串戶；請求取消／逾時後收到晚到 `reqId` 回呼必遭拒絕。
   - 匿名 `/api/v1/demo/*` 僅接受固定合成樣本 ID、所有寫入必失敗、無法存取 `TENANT_DO`／`AUTH_DB`／`PUBLIC_CATALOG_DB`／`PRIVATE_CLAUSES_BUCKET`。
   - 跨庫公開條款撤回後，保障總覽與純並排對照必顯示撤回警示、D1 故障時禁止新綁定；刪除帳本寫入失敗不得回報刪除成功，且帳本寫入成功後 DO 標記中斷必由線上補償重播完成刪除；上傳先啟用、清掃或定期對帳稍後到達皆不可誤刪有效 PDF，對帳先取得刪除資格後新上傳／重試嘗試重用同一 `r2_key` 必遭拒絕，且 R2 寫入晚於逾時清掃必拒啟用並補刪；DO 備份還原重套 `DELETION_LEDGER_DB` 測試通過。
   - 無全鏈路 ZDR 證明時，Jev 與私人雲端 VLM 端點在程式層強制停用，混合私人與公開資料之請求絕不走公開端點或共用快取；取得 ZDR 後，OCR 在成功、失敗、逾時、取消四種結束狀態下，瀏覽器快取、R2、DO、D1、日誌與追蹤皆無原圖或遮罩圖殘留。

## Consequences

- 既有 `backend/` 的 PostgreSQL 遷移、`pgx`／`sqlc` 查詢與 RLS 測試無法原封移植，須重寫為 `TenantDO` SQLite schema、TS DO 業務 RPC 與第 6 節安全驗收測試；`openapi.yaml` 契約與核心領域規則可延續。
- SQLite 缺少 PostgreSQL 原生型別與部分約束，應用層與 SQLite `CHECK` 須明確規範 UUID、日期格式與先後順序、布林、陣列與 JSON 驗證，保留保障分類非空、合法值、警告陣列與就緒來源限制。
- 歷史資料搬遷須維持既有安全門檻：無法證明零原圖留存之舊 OCR 資料不可透過重新命名直接轉為有效來源。
- 執行期元件須持續分離公開讀取、匿名 Demo、私人 API、解析任務與清除能力之權限綁定，避免單一對外入口同時握有所有 DO、D1 與 R2 權限。
