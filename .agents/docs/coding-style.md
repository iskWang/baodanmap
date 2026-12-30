# BaoDanMap Coding Style & Engineering Standards

本文件只定義 `BaoDanMap（保單地圖）` 的日常程式碼寫法、模組拆解原則與實際可執行的檢查指令。

## 1. 權威文件索引（不重複抄寫規格）

遇到產品邊界、領域詞彙、畫面文案、資料庫結構或測試情境，一律以權威文件為準；若本文件與下列文件衝突，以權威文件為準（V2 規格細節另案持續收斂）：

- **領域詞彙與邊界**：[CONTEXT.md](../../CONTEXT.md)
- **視覺、動效與無障礙系統**：[DESIGN.md](../../DESIGN.md)
- **產品定位與永久紅線**：[PRODUCT.md](../../PRODUCT.md)
- **系統規格書（Schema、流程、日期規則與測試）**：[docs/SPEC.md](../../docs/SPEC.md)
- **後端 Go 最低架構基線**：[docs/adr/0005-go-backend-baseline.md](../../docs/adr/0005-go-backend-baseline.md)
- **後端現行架構總覽**：[backend/README.md](../../backend/README.md)

## 2. 日常寫法與防義大利麵原則

### 通用原則
- **命名不含版號**：新檔名、元件、函式、常數、CSS class 與 storage / channel key 一律採語意命名，不加 `v1`、`v2` 等版號前後綴。現有 `v2*` 檔案／CSS class 與線上 `/api/v1` HTTP 路由屬於既有遺留面，新程式碼不可仿效；重構相關模組時順手改為語意命名。
- **資料、呈現與邏輯無條件分離（前後端通用，不受行數限制）**：
  - 靜態參數、設定對照表、文案表與測試假資料（fixture）一律抽成獨立 `.json` 或專用資料模組，禁止夾雜在邏輯、狀態管理或 Router 裡。
  - 呈現與邏輯分離：前端 HTML/JSX 標記抽成純 Presentation 元件（只接 props、不含資料抓取與商業邏輯），狀態與資料抓取放獨立 hook 或 state 模組；後端 `internal/handler` 處理 HTTP、認證與錯誤映射，`internal/service` 負責商業規則與交易編排，`internal/store` 管理 SQL 與交易。
- **軟性檔案行數提醒**：單檔超過約 **250–300 行** 視為檢視訊號，優先按「職責與可獨立測試邊界」拆檔，而非為了湊行數把高內聚流程硬切碎。
- **最小變更與查資料原則**：優先使用專案現有程式碼與語言標準庫（YAGNI）；只有在準備新增外部依賴，或對 API 行為有疑慮時，才查閱官方文件。

### 後端（Go）
- **契約優先**：修改 `backend/openapi.yaml` 或 `backend/internal/store/queries/*.sql` 後重新生成，不手改生成檔。Schema 由 goose 純 SQL 遷移管理。依 [後端驗證指令](../../backend/README.md) 使用獨立 PostgreSQL 驗證 RLS、連線複用、Demo 唯讀與 JWKS。
- **共通不變原則**：晚到背景任務寫入須在同一資料庫交易內原子檢查 `deleted_at IS NULL` 防重建；嚴禁在 logs、traces 或錯誤訊息中記錄原始醫療文字、PII 或 JWT。

### TypeScript / React / 前端
- **型別與 XSS 防護**：TypeScript `strict: true`，禁止使用 `any`；所有外部或擷取原文一律以純文字渲染，嚴禁 `dangerouslySetInnerHTML`。
- **避免以 `useEffect` 做狀態同步**：衍生值在 render 直接計算；使用者觸發的副作用寫在 event handler；外部 store 改用 `useSyncExternalStore`。`useEffect` 僅用於同步外部系統（DOM、計時器、`ResizeObserver` 等）與 unmount 清理。
- **UI 狀態與動效（CSS 優先，按需用 GSAP）**：實作元件前先盤點適用狀態（`default`、`hover`、`focus`、`active`、`disabled`、`loading`、`error`、`empty`）。一般 hover、focus 與狀態過場**預設使用 CSS transition**；僅在需要連續重播（如錯誤搖晃）、可中斷或跨元素時間軸編排時，透過 `frontend/src/lib/motion.ts` 與 `frontend/src/lib/microMotion.ts` 使用 GSAP，並一律遵守 `prefers-reduced-motion`（詳見 [DESIGN.md](../../DESIGN.md)）。

## 3. 實際可執行的檢查指令

以下指令皆對應目前 repo 實際已安裝與設定的工具，修改對應目錄前須確認通過：

- **後端（`cd backend`）**：
  - `go tool sqlc generate`
  - `go tool oapi-codegen -config oapi-codegen.yaml openapi.yaml`
  - `go vet ./...`
  - `go test ./...`（安全驗收必須設定測試資料庫，見後端 README）
- **前端（`cd frontend`）**：
  - `bun run generate:api`
  - `bun run typecheck`
  - `bun run test`
  - `bun run build`

> 前端 lint/format（`biome`／`eslint`）尚未納入 [frontend/package.json](../../frontend/package.json)。
