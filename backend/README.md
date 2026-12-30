# BaoDanMap 後端

Go 1.25 以上，PostgreSQL 16 + pgvector。架構決策見 [ADR-0005](../docs/adr/0005-go-backend-baseline.md)。

## 啟動與遷移

在專案根目錄準備好 `.env` 後執行 `docker compose up --build api`。Compose 等 PostgreSQL 初始化、`migrate` 成功退出及 GoTrue 健康後才啟動 API。預設入口為 [Scalar](http://localhost:8000/docs)、[OpenAPI JSON](http://localhost:8000/openapi.json) 和 [健康檢查](http://localhost:8000/health)。

**既有資料庫先備份，停止舊版寫入。** `migrations/` 內的 goose SQL 只支援向前升級。第二支會移除舊版判定與稽核資料表，遇到舊 OCR 來源、無效頁碼或保障日期會拒絕遷移；回復須還原備份。`cmd/migrate` 只接受 `migrator_role` 的 `MIGRATOR_DATABASE_URL`（`postgresql://`），並以 `app.goose_db_version` 追蹤遷移版本。

新庫須先套用 [初始化腳本](../infra/postgres/init/01-roles-and-schemas.sh)，建立 `app`、`auth`、擴充及分權角色。`internal/store/bootstrap.sql` 只供 sqlc 建立分析用 schema，不是資料庫初始化腳本。

## 契約與資料流

[openapi.yaml](openapi.yaml) 是唯一 HTTP 契約。`cmd/api` 使用 `DATABASE_URL`、`GOTRUE_JWKS_URL`、`GOTRUE_JWT_ISSUER`、`GOTRUE_JWT_AUDIENCE` 與 `FRONTEND_URL`。執行時只用 `api_role`，不交付遷移帳號。

- `internal/handler`：`net/http` 掛載生成介面，驗證請求、呼叫 `internal/auth` 驗證 GoTrue JWT，映射錯誤。`GET /health` 公開，`GET /api/v1/me` 回傳已驗證的使用者 ID。
- `internal/service`：以已驗證的使用者 ID 編排交易，處理保單、保障、效力區間、條款、醫療事件、引導條件、就醫重點、備忘及純並排對照，不產生理賠判定。文案與對照表在 `data/`。
- `internal/store`：`pgxpool` 每次借用連線都在交易內以 `set_config(..., true)` 設定身分和 Demo 權限。保單、保障、事件刪除及備忘新增／更新使用每戶交易鎖。SQL 位於 `queries/`，生成的 `db/` 不手改。
- `GET /api/v1/demo/clause-versions` 與其 `/{clause_version_id}/sections` 不需 JWT，只用唯讀交易，查詢限定 `synthetic_demo`。一般條款查詢則限個人上傳與公開目錄。
- `internal/pdf` 只定義輸入串流與帶 `page_no` 的原文分段，不綁定 OCR 工具。未啟用背景 worker。

`app` 的九張業務表皆啟用 RLS：`policies`、`coverages`、`coverage_effective_periods`、`clause_versions`、`clause_sections`、`medical_events`、`event_guided_contexts`、`clinical_facts`、`event_clause_notes`。

## 生成與驗證

在 `backend/` 執行。安全驗收使用**獨立、已初始化且庫名以 `_test` 結尾**的 PostgreSQL。設定 `TEST_MIGRATOR_DATABASE_URL`（`migrator_role`）與 `TEST_DATABASE_URL`（`api_role`）指向同一測試庫。測試保留固定的不可變合成條文，不使用開發或正式資料。兩個變數都未設定時，資料庫測試會跳過，不能視為安全驗收通過。

```sh
go tool sqlc generate
go tool oapi-codegen -config oapi-codegen.yaml openapi.yaml
MIGRATOR_DATABASE_URL="${TEST_MIGRATOR_DATABASE_URL:?}" go run ./cmd/migrate
go vet ./...
go test -count=1 -v ./...
```

確認 `TestPostgresIsolation` 的 `tenant`、`demo` 與 `TestGoTrueHTTP` 均通過。前者以單一實體連線測試跨戶讀寫、回滾與 Demo 唯讀；後者用本機 JWKS 伺服器測試有效憑證及四種 401。

在 `frontend/` 執行：

```sh
bun run generate:api
bun run typecheck && bun run test && bun run build
```
