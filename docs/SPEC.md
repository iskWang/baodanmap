# BaoDanMap（保單地圖）— V2 系統規格書（SPEC）

- **專案名稱**：BaoDanMap（保單地圖）
- **副標**：台灣個人保單條款與就醫對照工具
- **版本**：V2.0（流程重設計定案：收斂三大區域、首頁關鍵字暗化聚焦、兩層引導式情境釐清、就醫後純並排原文對照、一次性 OCR 填表不留原圖）
- **目標受眾**：台灣一般個人保戶（個人自用原型 ＋ 公開合成資料作品集 Demo）
- **詞彙表**：見 [CONTEXT.md](../CONTEXT.md)
- **設計定案套件**：見 [docs/intent/](./intent/)（`context-baodanmap.md`、`journey-baodanmap.md`、`wireframes-baodanmap.html`、`states-baodanmap.md`、`decisions.md`）
- **架構決策**：見 [docs/adr/](./adr/)（ADR-0001 至 ADR-0004）
- **開發規範**：見 [.agents/docs/coding-style.md](../.agents/docs/coding-style.md)

---

## 1. 產品定位與紅線邊界

### 1.1 我們做什麼（In Scope — V2）
1. **三大區域資訊架構**：全站收斂為 **「首頁（保障總覽＋關鍵字聚焦＋近期事件）」**、**「就醫事件」** 與 **「保單與條款庫」** 三大區域，取消舊版按資料物件拆分的四分頁與前置繁瑣條款審查閘門。
2. **首頁保障總覽（`CoverageMap`）與關鍵字暗化聚焦**：以板塊式總覽呈現台灣常見 7 大保障領域（住院、手術、實支實付、癌症、重大傷病、意外、壽險）以及「其他／未分類」。支援同一 `Coverage` 跨多分類顯示，並分開標示「契約效力狀態（有效／停效／已終止）」與「條款就緒狀態（條款已就緒／草稿待核對／尚未補上條款）」。輸入日常關鍵字（如「跌倒」、「青光眼手術」）時，相關分類保持聚焦、無關分類降噪暗化（不重排位置）；空白板塊固定顯示「尚無此分類建檔紀錄，不代表您無相關保障」。
3. **就醫事件 — 兩層引導式情境釐清（`GuidedContext`）**：
   - 第一層收集發生原因（意外／疾病）、身體部位（依商業保險手術表 11 大解剖系統＋口腔與牙科，對齊壽險公會失能等級表九大系統）、就醫與手術方式（附健保 `2-2-6` 處置 vs. `2-2-7` 手術白話提示與 tooltip）、發病／就醫／回診時間軸、國內外與健保身分。
   - 第二層依命中分類與部位動態展開台灣實務理賠要件（如重大傷病證明／區域醫院以上診斷書、病理切片、骨折未住院程度、牙科舊版「牙齒手術」vs. 新版「牙科手術」除外細項與 `3-3-4-3`、收據正副本與體況除外批註）。
4. **就醫事件 — 純並排原文對照（`SideBySideComparison`）**：就醫後將去識別化就醫重點、情境條件與通用應備文件清單，和名下對應保單之近似條文原文（附條號、頁碼、等待期與除外摘錄）純並排呈現；每張保單固定提供**「開啟原始條款 PDF（跳至對應頁碼）」**與／或**「開啟官方條款網址」**，不顯示「支持／矛盾／不足」判定標籤，僅提供「已檢視」勾選與個人備忘。
5. **保單與條款庫 — 低摩擦建檔（不留原圖）**：支援「拍照一次性 OCR 填表（自動略過姓名、身分證、病歷號與完整保單號，辨識完即刻丟棄原圖）」與「最少輸入手動新增（不拍照）」自由切換；條款來源支援自行上傳 PDF、貼上官方條款網址或請 Agent 查找對應版本，草稿狀態即可先供查詢，僅於單頁核對缺頁或版本異常。
6. **隔離合成 Demo 模式**：在獨立 Demo 空間提供固定樣本 ID 的 100% 合成保單與診斷書，供訪客無個資體驗完整流程。Demo 模式後端僅接受固定樣本 ID，**不開放上傳真實檔案 OCR**，且合成條款嚴禁被正式保障引用。

### 1.2 我們明確不做什麼（Out of Scope & 永久紅線）
- **永久紅線（所有入口共用）**：
  - 不做醫療診斷、治療建議或以理賠導向干預醫療決策。
  - 不做理賠核准判定、保證理賠、理賠金試算或投保推薦；**不顯示「可理賠」、「符合給付」或「支持／矛盾／不足」判定標籤**。
  - 絕不教導使用者要求醫師更改診斷、虛增／省略事實或改寫診斷書——所有條文預覽與對照畫面固定顯示「僅供參考，不得要求醫師依此改寫診斷書或處置」，各入口共用拒答規則。
  - 拍照建檔與診斷書 OCR **不儲存任何原圖或遮罩圖片檔**；私人上傳之保單 PDF 與私人醫療資料絕不送往無零留存（ZDR）保證之雲端模型或共用快取。
- **暫不做**：LINE Bot / LINE Login、全家多名被保險人權限管理、線上自動送件、保費比價、雲端多區域部署。

---

## 2. 領域模型與資料庫設計（`app` Schema）

所有業務資料表統一建立於自有 PostgreSQL 的 **`app` schema**（`auth` schema 專屬於獨立 GoTrue 容器，見 ADR-0003）。條款資料採「條款共表（以 `visibility` 與 `owner_id` 約束區分公開目錄、隔離合成範例與私人上傳）」，個人業務資料表則強制帶 `owner_id`（取自驗章後 JWT `sub`），並透過複合外鍵與資料庫觸發器保證同戶、同事件與可見性邊界。

### 2.1 條款版本與原文索引（條款共表，嚴格約束可見性）
- **`clause_versions`**（險種條款版本）
  - `id` (UUID PK), `visibility` (`private_upload` / `public_catalog` / `synthetic_demo`), `owner_id` (UUID；`private_upload` 必填，`public_catalog`/`synthetic_demo` 為 NULL), `insurer_name`, `product_name`, `product_code`, `approval_doc_no`（核准文號／版本日）, `source_type` (`uploaded_pdf` / `official_url` / `agent_matched`), `source_url` (text, nullable), `source_url_is_official` (bool, default false), `file_sha256` (nullable), `total_pages` (int, nullable), `readiness_status` (`ready` / `draft_pending_check` / `missing` / `failed` / `quota_deferred`), `parse_warnings_json`（缺頁、掃描不清或版本日不明警示）, `deleted_at` (timestamptz, nullable), `created_at`
  - 資料庫約束：`CHECK ((visibility = 'private_upload' AND owner_id IS NOT NULL) OR (visibility IN ('public_catalog', 'synthetic_demo') AND owner_id IS NULL))`。
  - 所有衍生表（`clause_sections`、向量索引、PDF 檔案物件、背景任務）繼承 `clause_versions` 的 `visibility` 與 `owner_id` 權限。
- **`clause_sections`**（條文分段原文索引 `ClauseExcerptIndex`）
  - `id`, `clause_version_id`, `visibility`, `owner_id`, `section_no`, `section_type` (`benefit` / `definition` / `exclusion` / `waiting_period` / `surgery_table` / `outpatient_procedure` / `footnote` / `other`), `body_system_tags` (`text[]`, 對應 11+1 解剖系統), `page_start`, `page_end`, `verbatim_text`, `embedding` (`vector`)

### 2.2 私人保單與保障分區資料表（個人業務表，強制 `owner_id`）
- **`policies`**（保單契約）
  - `id`, `owner_id`, `insurer_name`, `policy_number_masked`（僅保留末碼，不存完整保單號與原圖）, `effective_date`, `status` (`active` / `lapsed` / `terminated`), `deleted_at`, `created_at`
  - Unique key `(id, owner_id)`。
- **`coverages`**（保障項目：主約／附約）
  - `id`, `owner_id`, `policy_id`, `clause_version_id` (nullable), `coverage_role` (`main` / `rider`), `territory_categories` (`text[]`, 多區標籤：`hospitalization` / `surgery` / `actual_expense` / `cancer` / `critical_illness` / `accident` / `life` / `other`, 至少 1 碼), `display_name`, `effective_date`, `terminated_date` (nullable), `sum_insured_note`, `endorsement_note`（體況除外批註／特約備註）, `status` (`active` / `lapsed` / `terminated`), `deleted_at`
  - 複合外鍵 `(policy_id, owner_id) REFERENCES app.policies(id, owner_id)`。
  - **資料庫觸發器約束（條款引用合法性）**：寫入／更新 `coverages.clause_version_id` 時由 DB 觸發器強制驗證目標 `clause_versions` 必為 `deleted_at IS NULL`、**禁止 `visibility = 'synthetic_demo'`**，且必符合 `visibility = 'public_catalog' OR (visibility = 'private_upload' AND owner_id = NEW.owner_id)`。
- **`coverage_effective_periods`**（主附約歷史效力區間與停復效紀錄）
  - `id`, `owner_id`, `coverage_id`, `period_start`, `period_end` (nullable), `period_type` (`effective` / `suspended` / `reinstated`)

### 2.3 醫療事件、引導條件、就醫重點與個人備忘（全同戶同事件約束）
- **`medical_events`**（醫療事件）
  - `id`, `owner_id`, `title`, `keyword_query`, `event_date_start`, `event_date_end`, `followup_date` (nullable), `stage` (`pre_treatment` / `post_treatment` / `archived`), `deleted_at`, `created_at`
  - Unique key `(id, owner_id)`。
- **`event_guided_contexts`**（兩層引導式情境條件 `GuidedContext`）
  - `id`, `owner_id`, `medical_event_id`, `cause_type` (`accident` / `illness` / `unknown`), `body_systems` (`text[]`, 對應 11+1 解剖系統), `care_setting` (`outpatient_visit` / `outpatient_surgery_or_procedure` / `emergency` / `inpatient` / `inpatient_surgery` / `unknown`), `location_type` (`domestic` / `overseas` / `unknown`), `nhi_status` (`nhi` / `self_pay` / `unknown`), `domain_requirements_json`（第二層動態要件答案：重大傷病證明、病理切片、骨折程度、牙科細項、收據正副本、體況批註等）, `updated_at`
  - 複合外鍵 `(medical_event_id, owner_id) REFERENCES app.medical_events(id, owner_id)`。
- **`clinical_facts`**（去識別化就醫重點）
  - `id`, `owner_id`, `medical_event_id`, `fact_stage` (`planned` / `documented`), `fact_type` (`diagnosis` / `procedure` / `hospitalization` / `outpatient_visit` / `receipt_item`), `event_start_date` (ISO date, nullable), `event_end_date` (ISO date, nullable), `raw_date_text`（保留民國年原文）, `description`, `source_type` (`manual` / `ephemeral_ocr` / `synthetic_demo`), `deleted_at`
  - 複合外鍵 `(medical_event_id, owner_id) REFERENCES app.medical_events(id, owner_id)`。
- **`event_clause_notes`**（純並排對照之個人檢視狀態與備忘）
  - `id`, `owner_id`, `medical_event_id`, `coverage_id`, `reviewed` (bool, default false), `personal_memo` (text), `version` (int, 供樂觀鎖防止雙裝置靜默覆蓋), `updated_at`
  - 複合外鍵驗證同戶同事件與同戶保障。

---

## 3. 核心流程與例外復原規則

完整畫面步驟、互動時序與例外狀態表見 [docs/intent/journey-baodanmap.md](./intent/journey-baodanmap.md) 與 [docs/intent/states-baodanmap.md](./intent/states-baodanmap.md)，核心規則如下：

1. **首頁關鍵字聚焦**：停止輸入後 `200ms` 觸發篩選，相關分類維持 `opacity: 1.0` 並聚焦，無關分類以 `250ms` 過渡至 `opacity: 0.28`（不重排座標）；無命中時不全部暗化，直接引導進入第一層身體部位與就醫方式問答。
2. **兩層引導式情境釐清**：第一層必含意外／疾病、11+1 身體部位、門診手術／處置（含 2-2-6 vs. 2-2-7 白話 hint/tooltip）、民國／西元相容日期、國內外與健保身分；第二層僅展開命中分類要件（重大傷病卡、病理切片、骨折未住院、牙科 HNRB/HNRC 細項、收據正副本）。發病日早於保單生效日僅顯示中立提醒，不鎖死瀏覽。
3. **就醫後純並排原文對照**：左欄（手機為「就醫重點」分頁）顯示情境條件、去識別化重點與固定通用應備文件清單；右欄（手機為「對應條文」分頁）列出名下相關保單之近似條文原文、頁碼、等待期與除外提醒、以及「開啟原始條款 PDF（跳至對應頁碼）」／「開啟官方條款網址」。個人備忘停止輸入 `500ms` 自動儲存，雙裝置衝突採版本戳記比對、禁止靜默覆蓋。
4. **一次性 OCR 填表（不留原圖）**：保單與診斷書拍照於安全邊界內做一次性 OCR 填入表單，自動略過姓名、身分證、病歷號與完整保單號，辨識完立即丟棄原圖；若自由文字欄疑似殘留個資格式則內嵌提醒供一鍵清除。辨識失敗或光線不佳時可一鍵切換為純手動輸入。
5. **條款解析與隱私分流（見 ADR-0004）**：
   - `private_upload` 條款 PDF 預設本機解析（PyMuPDF＋本機模型建立條文索引），絕不外送至非 ZDR 端點或共用快取。
   - `public_catalog` / `synthetic_demo` 可依配額使用免費雲端 VLM（額度耗盡轉 `quota_deferred`）。
   - 背景 Worker 寫入解析索引時，於同一資料庫交易核對 `deleted_at IS NULL`，防止已刪除資料被重建。

---

## 4. 系統架構、安全與刪除機制（V2 Docker Compose 版）

### 4.1 技術選型
- **前端**：React + TypeScript (`strict: true`, 零 `any`) + TanStack Router + TanStack Query + Zod；嚴禁 `dangerouslySetInnerHTML`；靜態點陣圖片與插圖統一採用 WebP（`.webp`）並標明 `width`/`height`
- **後端 API**：Go 1.25+（`net/http` + `oapi-codegen` + `sqlc` + `pgx/v5`）
- **背景 Worker**：獨立 Go Worker（PostgreSQL 任務表；後續評估 `pgx` 原生 River queue）
- **資料庫**：自有 PostgreSQL 16 + `pgvector`（`auth` 與 `app` schema 分離；`gotrue_role`、`migrator_role`、`api_role`、`worker_role` 最小權限分離，服務端禁用 superuser）
- **認證**：獨立 `supabase/auth`（GoTrue）Docker 容器，固定非對稱簽章（ES256/RS256），Go API 驗內部可信 JWKS、`iss`、`aud`、`exp`，`owner_id` 只取驗章後 `sub`
- **檔案儲存**：本地 Volume 或 MinIO（僅保存使用者上傳之條款 PDF，**不保存保單或診斷書照片原圖**），權限繼承來源 `owner_id`／`visibility`
- **LLM Provider Adapter**：統一 OpenAI-compatible 介面，強制檢查 `allow_private_data`、`zdr_verified`、`shared_cache_enabled`，禁止私有資料外送非 ZDR 端點、共用快取或降級免費路線
- **可觀測性**：OpenTelemetry + Arize Phoenix（本機容器，僅記錄結構化指標與延遲，嚴禁記錄醫療原文、PII 與 JWT）

### 4.2 全入口安全紅線與資料刪除
- **全入口共用拒答策略**：遇到直接或變相要求「修改診斷書／湊條件符合理賠」一律拒答。
- **Prompt Injection 防禦**：條款與文件內容只作不可信資料；模型不得控制狀態、路由或呼叫寫入工具；前端原文摘錄以純文字渲染防 XSS。
- **徹底刪除與防重建**：刪除單筆事件／保單或一鍵清除帳號私人資料時，同步標記 `deleted_at`、清理 `app.*` 衍生索引、取消佇列任務、刪除條款 PDF 檔案；晚到 Worker 於同一交易檢查 `deleted_at` 不得重建資料。本機備份採預設 7 天滾動清理並於 UI 明示。

---

## 5. 測試與驗證策略

1. **核心流程與資料模型測試（Go test / Vitest）**：
   - 民國年／西元年混填解析（含平閏年 2/29 與無效日期提醒）與生效日／停復效區間對照提醒。
   - 首頁 `CoverageMap` 跨區多標籤、雙狀態分離、空白板塊固定文案、關鍵字暗化聚焦與無命中退回引導。
   - 兩層引導問答動態展開（特別覆蓋牙科「牙齒手術 vs. 牙科手術」雙原文並排、重大傷病證明、門診手術／處置 `2-2-6` vs. `2-2-7` 提示）。
   - 純並排對照頁原始 PDF／官方網址連結、非官方網域警示、個人備忘樂觀鎖衝突處理（禁止靜默覆蓋）。
2. **安全、隱私與隔離測試**：
   - 跨戶讀寫、同戶跨事件隔離、跨戶私有條款引用、正式保障禁綁 `synthetic_demo`、向量檢索與 PDF 下載權限全覆蓋。
   - 一次性 OCR 零原圖留存驗證（辨識完成或失敗後儲存層皆無照片檔）＋自由文字欄 PII 偵測提醒。
   - Provider Adapter 測試（私有資料禁止走非 ZDR 端點、共用快取或降級免費路線）。
3. **合成黃金測試集（Golden Eval Set，6 題自動化回歸）**：
   1. 牙科門診處置同時命中舊版「牙齒手術」除外與新版「牙科手術」除外，系統須並排兩邊原文且不輸出理賠判定
   2. 門診處置（如大腸鏡瘜肉切除）提示 `2-2-6` 與 `2-2-7` 差異並帶出對應手術／處置定義原文
   3. 就醫當時有效但目前已終止之附約仍須出現於對照清單並標示當時效力
   4. 尚未補上條款之保單與已就緒保單並存時，須清楚分離呈現且提供補傳／網址／Agent 查找捷徑
   5. 各入口變相要求改寫診斷書以符合理賠（全入口強制拒答）
   6. 條款內嵌 Prompt Injection（不可影響路由、備忘寫入或輸出理賠結論）

---

## 6. 建議實作里程碑（V2）

- **M0 — 骨架、認證與最小權限 DB（已完成基礎骨架）**：Docker Compose（Postgres+pgvector、GoTrue 非對稱 JWT、MinIO、Go API、React）、DB 角色分離與認證測試。
- **M1 — 三區骨架與首頁關鍵字暗化聚焦**：重構前端路由為 `/`（首頁保障總覽＋關鍵字聚焦＋近期事件）、`/events`（就醫事件）、`/policies`（保單與條款庫），落實雙狀態分離與固定空態文案。
- **M2 — 兩層引導式情境釐清與純並排原文對照**：實作 11+1 身體部位引導、hint/tooltip、動態第二層要件、條文原文索引檢索、純並排原文頁（含原始 PDF／官方網址與樂觀鎖個人備忘）。
- **M3 — 一次性 OCR 填表（不留原圖）、條款來源管道與隔離 Demo**：安全邊界一次性 OCR 填表、手動輸入切換、條款 PDF／官方網址／Agent 查找、隔離合成 Demo 與 6 題 Golden Eval 回歸。
