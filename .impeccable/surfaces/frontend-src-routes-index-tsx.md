---
version: 1
slug: "frontend-src-routes-index-tsx"
primary_target: "frontend/src/routes/index.tsx"
related_targets: ["frontend/src/routes/events.tsx","frontend/src/routes/policies.tsx","frontend/src/components/AppShell.tsx","frontend/src/styles.css"]
---

# Surface Brief: BaoDanMap V2 Three-Zone Workspace (`frontend/src/routes/index.tsx`)

- **Scope**: Full BaoDanMap V2 three-zone web workspace — Home (`/` 保障總覽＋關鍵字暗化聚焦＋近期事件), Medical Events (`/events` 兩層引導式情境釐清＋就醫後純並排原文對照), and Policies & Clauses Library (`/policies` 保單與條款庫・一次性 OCR 不留原圖／手動新增／條款來源管理), plus shared `AppShell` and `styles.css`.
- **Visitor Mode**: Operate (台灣一般個人保戶平常整理名下保單，並於就醫前後在手機或桌機快速鎖定相關保障、完成兩層情境引導與並排核對條文原文).
- **Constraints**:
  - 頂部固定收斂為三大區域導覽（首頁總覽、就醫事件、保單與條款庫），手機端自動適配好按的導覽與單手操作。
  - 首頁必含 8 個台灣保障領域（住院、手術、實支實付、癌症、重大傷病、意外、壽險、其他／未分類）；輸入關鍵字時相關分類亮起聚焦、無關分類平順暗化（`opacity: 0.28`–`0.38`）且**不重排位置**。
  - 空白分類固定顯示：`尚無此分類建檔紀錄，不代表您無相關保障`。
  - 契約效力狀態（有效／停效／已終止，`●` 圓點）與條款就緒狀態（條款已就緒／草稿待核對／尚未補上條款，`■`/`□`/`▫` 方形）永遠分開顯示，不單靠顏色區分。
  - 嚴禁出現缺口推銷、理賠裁決、理賠試算、投保推薦或「支持／矛盾／不足」「可理賠」「符合給付」等判定標籤；條文預覽與對照區固定顯示：`僅供參考，不得要求醫師依此改寫診斷書或處置`。
  - 拍照建檔與診斷書上傳採一次性 OCR 填入表單，**辨識後即刻丟棄原圖、不留原圖或遮罩圖**，同時提供一鍵切換手動輸入與三種條款來源（上傳 PDF／官方網址／Agent 查找）。
  - 保留隔離合成範例（Synthetic Demo）模式與個人空態切換，正式空間與合成空間清楚區隔；Demo 模式不開放上傳真實檔案 OCR。
  - 嚴禁 `dangerouslySetInnerHTML`，TypeScript `strict: true` 零 `any`，遵循 `prefers-reduced-motion: reduce`。

## Direction contract

- **THESIS:** Replace both the discarded V1 orienteering map and generic all-blue SaaS card walls with a bright, low-prose Taiwanese/Japanese-grade personal medical-insurance workspace anchored by a single-row 8-domain SVG icon dock above a wide 50/50 split desk, where keyword search smoothly dims unmatched domains in place and opens matched policies beside live guided-clarification and side-by-side clause verification.
- **OWN-WORLD:** Sunlit warm-neutral porcelain ground (`#f7f8f6`), crisp pure-white elevated work panes (`#ffffff`), hairline sage-stone borders (`#e1e5e0`), deep slate-charcoal ink (`#172126`), deep teal-jade (`#0f766e`) for active focus and primary actions, and warm persimmon-amber (`#c95f2b`) strictly for active medical-event stages and clinic callouts—eliminating monochrome blue while keeping every screen bright, calm, and unified by one 20px geometric stroke SVG icon set.
- **STORY:** Policyholders scan all 8 coverage domains in one uncluttered horizontal dock (4x2 on mobile), type an everyday symptom like 「跌倒」 or 「青光眼手術」 to watch unmatched domains smoothly dim in place without shifting layout, inspect matched policies on the left while jumping straight into 2-layer guided clarification or post-visit side-by-side clause comparison on the right, and manage policies via one-shot OCR (discarding photos immediately) or manual entry in the library.
- **FIRST VIEWPORT:** A clean 64px white top bar with the BaoDanMap geometric shield-index mark, integrated keyword focus input, 3-zone segmented switcher (`首頁總覽` / `就醫事件` / `保單與條款庫`), and Synthetic Demo toggle; immediately beneath sits the full-width 8-domain SVG icon dock with animated active lift and in-place dimming; below the dock, a balanced 50/50 two-column workspace displays focused coverage policies (with dot/square dual-status badges and expandable source links) on the left and recent medical events plus a live side-by-side clause preview card on the right, grounded by the neutral product-boundary footer.
- **FORM:** Bright Single-Row Icon Dock & Split Desk (`grounded-azure-drawer`, safer-register candidate 2 chosen by user with non-monochrome-blue palette steer), `seed:fa3b1468cd26e18a`.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
