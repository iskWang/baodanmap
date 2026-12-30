# 0002 決定性條款規則引擎搭配兩大人工確認閘門與版本失效機制

> **Superseded by V2 ([`docs/SPEC.md`](../SPEC.md))**：V2 改為並排對照條款原文，不再做決定性理賠判定，並移除 `ClauseRule`、`ProcedureMapping` 與 `EvidenceLink`。

多數 AI 保單工具直接讓 LLM 讀條款並回答「能不能賠」，容易產生幻覺且無法追溯，也踩到理賠裁決紅線。我們決定在 BaoDanMap 採用決定性規則引擎，搭配**兩大閘門、三次人工確認**，並強制規則集與輸入依據保留不可變歷史版本：

1. **閘門一（條款規則確認）**：條款解析或手動建立的 `ClauseRule`（附條文編號、原文、來源定位與逐頁解析完整度標記）須綁定「使用者＋修訂版」確認後才生效；使用者確認前必須同時檢視解析缺頁警告與除外／限制條款清單。即使使用者勾選已知悉缺頁，受缺頁或無法辨識頁影響範圍不明之條款仍不可輸出 `supports`。
2. **閘門二（醫療事實確認 ＋ 手術對應確認）**：診斷書／收據產生的 `ClinicalFact`（含起訖日、就醫場域、民國年原文與描述）須由使用者核對確認；針對處置項目，`ProcedureMapping` 綁定 `clinical_fact_version` 與 `coverage_version`，AI 僅能提出候選，由使用者明確選擇 `confirmed` 或 `no_match` 後，才交由決定性規則引擎比對。

規則引擎僅檢查有型別的客觀條件，明確區分三態：`supports`（單一條款客觀條件成立）、`contradicts`（明確違反客觀條件，如處置日落於等待期限制內或明確命中除外條款）、`insufficient`（缺少事實、事實互相矛盾、效力／批註不明、缺頁影響、無對應或主觀條文）。`supports` 僅代表單一條款，絕不彙總成「可理賠」或建議。

## Consequences

- 任一依據（條款修訂版、保障效力／綁定版本、臨床事實新增／修改／刪除、或**單獨變更／撤回手術對應如 `confirmed` → `no_match` → 純撤回**）異動時，系統於同一資料庫交易中**先將受影響之有效 `ProcedureMapping` 舊列單次寫入 `superseded_at`（原 `mapping_status` 保持不可變，失效由 `superseded_at IS NOT NULL` 推導）**，再插入新決策列（純撤回不插），以 `WHERE superseded_at IS NULL AND mapping_status IN ('confirmed', 'no_match')` 部分唯一索引保證同一組輸入僅有一筆有效決策，並按 `(medical_event_id, coverage_id)` 將所有受影響 `EvidenceLink` 設為 `is_superseded = true`，強制重核與重算。
- 透過不可變歷史版本列（`coverage_revisions`、`clinical_fact_revisions` 與保留原始 `mapping_status` 之 `procedure_mappings`）保留快照，確保過往 `EvidenceLink` 可完整重現當時輸入與原對應狀態。
- 背景 Worker 必須在同一資料庫交易中以鎖定原子核對最新 `revision` 與 `deleted_at IS NULL` 後才寫入，避免舊任務回寫新版或已刪除資源。
