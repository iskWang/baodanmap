# 0003 獨立 GoTrue 容器搭配自有 PostgreSQL 維持資料庫主權與角色分離

> **Proposed to be superseded by [`ADR-0006`](0006-cloudflare-native-architecture.md)**：在 ADR-0006 通過安全與遠端驗收並正式切換前，本文件所有安全與隔離規則持續有效；正式切換後，將由 Cloudflare 原生架構（Better Auth＋獨立 Auth D1、每戶原生 DO SQLite、公開與 Demo 分離 D1 與雙 R2 桶）取代。

我們需要成熟、高星數且經過資安驗證的多使用者認證機制，但不願自幹密碼雜湊、Session 與 OAuth 流程，也不願將資料庫鎖定在特定雲端託管平台。我們決定在 Docker Compose 中部署獨立的 `supabase/auth`（GoTrue）容器，連線至我們自行管理與完全擁有的 PostgreSQL（含 `pgvector`）。

資料庫採嚴格 Schema 與最小權限角色分離：
- **`auth` schema**：專屬於 GoTrue 使用的 `gotrue_role` 管理，API 與 Worker 角色不得直接讀寫 `auth.*`。
- **`app` schema**：統一存放所有業務資料表——其中條款相關表採「條款共表（以 `visibility` 與 `owner_id` 約束區分公開目錄、隔離合成範例與私人上傳）」，與「個人業務表（`policies`、`coverages`、`medical_events`、`clinical_facts`、`procedure_mappings`、`evidence_links`）」分離保存。由專屬 `migrator_role` 執行 goose SQL migration；`api_role` 與 `worker_role` 僅擁有所需資料表的最小 DML 權限，**絕不使用 superuser**。
- **JWT 驗章**：GoTrue 固定採用非對稱簽章（ES256 / RS256），後端 API 只從受信任內部端點抓取 JWKS，嚴格驗證 `iss`、`aud`、`exp` 與簽章，且所有私人資料的 `owner_id` 唯一來源為驗章後的 JWT `sub`。

## Consequences

- 系統管理員握有 100% PostgreSQL 備份、遷移與所有權，同時執行期服務受最小權限保護。
- 不得手動修改 `auth` schema 內的資料表結構，避免 GoTrue 升級時 migration 失敗；應用程式僅在邏輯層或外鍵參照 `auth.users(id)`。
