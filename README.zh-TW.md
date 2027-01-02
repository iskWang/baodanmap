# BaoDanMap（保單地圖）

[English](README.md) | **繁體中文**

**給台灣保戶用的個人保單整理與條文對照工具。** 平常把自己的保單整理在這裡；需要看醫生或手術前後，直接輸入白話關鍵字（例如「青光眼手術」、「跌倒」），就能把相關保單挑出來，把就醫重點跟**條文原文、頁碼、原始 PDF** 並排對照。

> [!IMPORTANT]
> **這個工具絕對不會做的三件事**
> - **不做理賠判定、不推銷保單**：絕不告訴你「這筆一定會賠」或「你保障不夠該加買」，只幫你快速找到條文原文，方便自己向保險公司確認。
> - **不混淆「保單有效」跟「有沒有條款」**：保單有沒有繳費有效，跟你有沒有上傳條款原文，永遠分開標示。
> - **不存你的照片**：拍照辨識表單只做一次性抽字，抽完立刻丟掉照片，原圖跟遮罩圖都不會存進伺服器。

---

## 這個網站能做什麼？

1. **保障總覽（首頁）**：把保單分進台灣常見的 7 大保障（住院、手術、實支實付、癌症、重大傷病、意外、壽險）＋「其他」。輸入病症關鍵字時，相關卡片保持亮著、無關卡片變暗；空白只代表「還沒建檔」，不代表沒有保障。
2. **就醫事件與原文並排**：回答幾個白話問題（意外還是疾病、哪個部位、門診處置還是手術），幫你縮小可能相關的條文；看診後左邊放去識別化的就醫重點、右邊放條文原文與頁碼，自己核對並記下要問業務或客服的備忘。
3. **保單與條款庫**：整理名下主約與附約，可以自己上傳條款 PDF，或連結公開的標準條款。
4. **1 分鐘操作範例（Demo）**：不用註冊、不留資料，直接用假保單體驗整個流程。

---

## 系統怎麼組成的？（白話版架構）

這個專案採用 **Cloudflare 託管架構（`cloudflare/`）**。

整個設計的核心概念只有一句話：**每個人的保單都放在各自獨立的小保險箱裡，跟登入帳號表、還有公開的假資料完全分開。**

```mermaid
flowchart TB
    User["你的瀏覽器<br/>（React 網頁）"]
    Gate["測試站外門<br/>（Cloudflare Access，只擋 staging；<br/>未來正式站直接對外開放）"]
    FrontDoor["網站大門（edge-auth）<br/>提供網頁 · 管 Google／Passkey 登入與白名單"]

    Demo["範例專區（demo-public）<br/>只讀假資料 · 禁止寫入"]
    DemoDB[("假資料箱<br/>（DEMO_DB）")]

    AuthDB[("帳號與名單箱<br/>（AUTH_DB）<br/>帳號 · Passkey · 受邀白名單")]

    Core["核心引擎（api-go）<br/>用 Go 寫的業務規則（WASM）"]
    Vault[("你的專屬小保險箱（TenantDO）<br/>每人一顆獨立 SQLite 資料庫")]

    User --> Gate --> FrontDoor
    FrontDoor -- "查登入狀態與白名單" --> AuthDB
    FrontDoor -- "點 1 分鐘範例（免登入）" --> Demo --> DemoDB
    FrontDoor -- "登入後的個人操作" --> Core --> Vault
```

### 四個元件各自負責什麼？

| 角色 | 資料夾 | 白話說明 |
|---|---|---|
| **網頁畫面** | `frontend/` | 你在瀏覽器看到的畫面，直接呼叫同網域的 `/api/*`（不用額外設定網址）。 |
| **網站大門** | `cloudflare/edge-auth/` | 唯一對外的入口。負責給出網頁、處理 Google 與 Passkey 登入、檢查白名單，並擋掉不合法請求。 |
| **範例專區** | `cloudflare/demo-public/` | 專門處理「1 分鐘範例」。只能讀假資料，連不到任何真實用戶的資料庫。 |
| **核心引擎** | `cloudflare/api-go/` | 藏在內部（沒有公開網址），用 Go 處理保單與保障規則。 |
| **專屬保險箱** | `cloudflare/tenant-do/` | 每位使用者各自一顆獨立 SQLite（`TenantDO`），物理上跟別人的保單分開，不會看錯戶。 |

---

## 資料怎麼跑？

### 1. 登入與綁定 Passkey 流程

第一次登入必須使用「白名單內的 Google 帳號」確認身分；登入後就能在右上角帳號選單新增裝置的 Passkey（指紋／Face ID），之後不用打密碼直接一鍵登入。

```mermaid
sequenceDiagram
    actor You as 你
    participant App as 網頁畫面
    participant Door as 網站大門（edge-auth）
    participant LoginBox as 帳號與名單箱（AUTH_DB）
    participant Google as Google 登入

    You->>App: 點「使用 Google 繼續」
    App->>Door: 取得 Google 授權網址
    Door-->>App: 回傳固定網域的授權網址
    You->>Google: 選擇受邀的 Google 帳號
    Google->>Door: 授權完成、導回網站
    Door->>LoginBox: 檢查信箱有沒有在白名單裡
    alt 在白名單內
        Door-->>App: 發給瀏覽器安全通行證（HttpOnly Cookie）
        opt 選配：綁定這台裝置的 Passkey
            You->>App: 右上角選單 → 管理 Passkey → 新增
            App->>Door: 驗證目前登入身分並註冊 Passkey
            Door->>LoginBox: 存下公鑰，下次就能直接用指紋／Face ID 登入
        end
    else 不在白名單內
        Door-->>App: 拒絕建立帳號，退回登入頁提示
    end
```

### 2. 看假範例 vs 看自己的保單

```mermaid
flowchart LR
    subgraph Fake["看 1 分鐘範例（任何人）"]
        A1["瀏覽器請求 /api/v1/demo/*"] --> A2["網站大門不帶登入資訊，只轉交路徑"] --> A3["範例專區回傳固定假保單"]
    end

    subgraph Real["看自己的保單（已登入）"]
        B1["瀏覽器請求 /api/v1/* + 通行證"] --> B2["網站大門依序把關：<br/>1. 有登入嗎？<br/>2. 還在白名單嗎？<br/>3. 沒換錯帳號嗎？"] --> B3["核心引擎 → 只打開你自己的小保險箱"]
    end
```

---

## 隱私與安全怎麼把關？

- **大門只開必要入口**：登入系統只開放網站實際用到的 10 條路徑，其他沒用到的預設功能一律直接回 `404` 關閉。
- **通行證不讓網頁程式偷看**：登入憑證鎖在瀏覽器 `HttpOnly Cookie` 裡，回傳給畫面的資料會先拿掉原始 Token。
- **踢出白名單立刻失效**：只要把某個信箱移出白名單，舊通行證立刻不能看個人保單、不能管 Passkey，也不會被偷偷延長期限。
- **多分頁防寫錯人、登出乾脆俐落**：讀寫個人資料時會核對分頁帳號有沒有被換掉（不符回 `409`）；按下「登出」就一律清掉本機畫面、通知其他分頁並把瀏覽器通行證清乾淨。
- **不亂送雲端 AI**：沒有供應商「零資料留存（ZDR）」保證前，私人醫療紀錄與保單 PDF 絕不外送到雲端模型。

---

## 資料夾一覽

```text
baodanmap/
├── frontend/               # React 前端網頁（畫面、Google／Passkey 登入、測試）
├── cloudflare/             # Cloudflare Workers（網站大門、範例專區、Go 核心、專屬保險箱）
│   └── schemas/            # 帳號箱（auth.sql）與假資料箱（demo.sql）的資料表定義
├── docs/                   # 規格書與架構決策紀錄（ADR 0001–0006）
├── .github/workflows/      # 推上 main 自動部署 staging（production 採手動觸發）
├── PRODUCT.md              # 產品定位與紅線
├── CONTEXT.md              # 台灣保險名詞對照
└── DESIGN.md               # 視覺與無障礙規範
```

---

## 本機開發與測試

電腦需要安裝 **Bun**（`>= 1.3`）與 **Go**（`>= 1.25`）。

### 跑前端

```bash
cd frontend
bun install --frozen-lockfile
bun run typecheck   # 型別檢查
bun run test        # 跑單元測試
bun run build       # 打包正式檔案
bun run dev         # 本機開發（自動把 /api 與 /health 轉到 localhost:8787）
```

### 檢查 Cloudflare Workers

```bash
cd cloudflare
bun install --frozen-lockfile
bun run typecheck         # 檢查所有 Worker 型別
bun run build:go          # 把 Go 核心編譯成 WASM
bun run dry-run:staging   # 模擬打包 staging（不會真的部署）
```

> 推送到 `main` 後，GitHub Actions（`.github/workflows/deploy.yml`）會自動部署到 **staging**；**production** 需要手動按觸發才會上線。

---

## 想看更深入的技術文件

- [`PRODUCT.md`](PRODUCT.md) — 產品目標與紅線
- [`CONTEXT.md`](CONTEXT.md) — 台灣保險與就醫領域名詞
- [`DESIGN.md`](DESIGN.md) — 畫面設計與無障礙規範
- [`.agents/docs/coding-style.md`](.agents/docs/coding-style.md) — 程式碼風格與檢查指令
- [`docs/SPEC.md`](docs/SPEC.md) — 完整系統規格
- [`docs/adr/0006-cloudflare-native-architecture.md`](docs/adr/0006-cloudflare-native-architecture.md) — Cloudflare 架構的完整技術與安全細節
