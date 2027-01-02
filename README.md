# BaoDanMap

**English** | [繁體中文](README.zh-TW.md)

**A personal insurance policy map for Taiwan.** Put your own insurance policies in one place, type everyday symptoms like "glaucoma surgery" or "fall" when you need care, and quickly pull up the matching policy clauses, page numbers, and original PDFs side by side.

> [!IMPORTANT]
> **What BaoDanMap will NEVER do**
> - **No claim verdicts, no sales**: It never tells you "this is covered" or "you should buy more insurance." It only helps you find the exact original wording so you can verify with your insurer.
> - **Policy status and clause status stay separate**: Whether a policy is still active (`active` / `lapsed` / `terminated`) and whether you have uploaded its clause text (`ready` / `draft` / `missing`) are never mixed together.
> - **Zero photo storage**: If you snap a photo to fill out a form, the photo is discarded immediately after text extraction—never saved anywhere.

---

## What You Can Do With It

1. **Coverage Map (Home)** — See your policies grouped into 7 common Taiwan coverage areas (Hospital, Surgery, Actual Expense, Cancer, Critical Illness, Accident, Life) plus "Other." Type a keyword and matching cards stay bright while unrelated ones dim in place. An empty box simply means "nothing recorded yet," never "you're uninsured."
2. **Medical Event & Side-by-Side Check** — Answer a few plain-language questions (accident vs. illness, body part, outpatient procedure vs. surgery) to narrow down the closest clauses, then compare your de-identified visit summary on the left against the original clause text and page number on the right.
3. **Policy & Clause Library** — Keep your own policies organized and link each coverage to either a verified public clause or your own uploaded PDF.
4. **1-Minute Interactive Demo** — Try the full workflow with fake sample policies without creating an account or touching any real user data.

---

## How the System Is Built (Plain Overview)

BaoDanMap runs on a **maintenance-free Cloudflare architecture (`cloudflare/`)**.

The core idea is simple: **every person gets their own private mini-database, completely separate from login records and fake demo data.**

```mermaid
flowchart TB
    User["Your Browser<br/>(React Web App)"]
    Gate["Staging Gate<br/>(Cloudflare Access — staging only;<br/>production is open to the public)"]
    FrontDoor["Front Door (edge-auth)<br/>Serves web app · Checks login & invite list"]

    Demo["Demo Desk (demo-public)<br/>Fake sample data only · Read-only"]
    DemoDB[("Fake Data Box<br/>(DEMO_DB)")]

    AuthDB[("Login & Invite Box<br/>(AUTH_DB)<br/>Accounts · Passkeys · Invite list")]

    Core["App Engine (api-go)<br/>Go code running in WebAssembly"]
    Vault[("Your Private Safe (TenantDO)<br/>One separate SQLite DB per user")]

    User --> Gate --> FrontDoor
    FrontDoor -- "Check login / Passkey" --> AuthDB
    FrontDoor -- "Try Demo (no login)" --> Demo --> DemoDB
    FrontDoor -- "Logged-in requests" --> Core --> Vault
```

### Why split it into 4 small services?

| Piece | Folder | What it does (in plain words) |
|---|---|---|
| **Web App** | `frontend/` | The pages you click in the browser. Talks to `/api/*` on the same domain (no extra URL config needed). |
| **Front Door** | `cloudflare/edge-auth/` | The only public web address. Serves the app, handles Google & Passkey login, checks the invite list, and blocks bad requests. |
| **Demo Desk** | `cloudflare/demo-public/` | Handles the "Try Demo" mode. It can only read fake sample policies and has zero access to real users' data. |
| **App Engine** | `cloudflare/api-go/` | Runs the Go business rules safely inside Cloudflare (compiled to WebAssembly). Not directly reachable from the internet. |
| **Private Safe** | `cloudflare/tenant-do/` | One isolated SQLite database per user (`TenantDO`). Your policies live in your own safe, physically separated from everyone else. |

---

## How Data Flows

### 1. Signing In (Google + Passkey)

First-time sign-in uses an invited Google account so we know your email is real. Once inside, you can add your device's Passkey (Touch ID / Face ID) from the top-right account menu and log in without passwords next time.

```mermaid
sequenceDiagram
    actor You
    participant App as Web App
    participant Door as Front Door (edge-auth)
    participant LoginBox as Login Box (AUTH_DB)
    participant Google as Google Login

    You->>App: Click "Continue with Google"
    App->>Door: Ask for Google login link
    Door-->>App: Send official Google link
    You->>Google: Sign in with invited Google account
    Google->>Door: Send login result back
    Door->>LoginBox: Is this email on the invite list?
    alt Yes, invited
        Door-->>App: Issue secure browser cookie (HttpOnly)
        opt Optional: Add Passkey later
            You->>App: Account menu -> Manage Passkey -> Add
            App->>Door: Save device Passkey (requires active login)
            Door->>LoginBox: Store Passkey for future 1-tap login
        end
    else Not on invite list
        Door-->>App: Reject login and return to /auth
    end
```

### 2. Fake Demo vs. Your Private Policies

```mermaid
flowchart LR
    subgraph Fake["Try Demo (Anyone)"]
        A1["Browser asks for /api/v1/demo/*"] --> A2["Front Door strips cookies & forwards path"] --> A3["Demo Desk reads fake samples only"]
    end

    subgraph Real["Your Policies (Signed In)"]
        B1["Browser sends /api/v1/* + Cookie"] --> B2["Front Door checks:<br/>1. Logged in?<br/>2. Still on invite list?<br/>3. Same account as this tab?"] --> B3["App Engine -> Opens ONLY your Private Safe"]
    end
```

---

## How Privacy & Safety Are Enforced

- **Minimal login endpoints**: Only the 10 exact login/Passkey paths the app uses are open; all unused Better Auth endpoints return `404`.
- **Tokens stay out of browser JavaScript**: Login sessions live in `HttpOnly` cookies; raw session tokens are stripped from JSON responses.
- **Instant invite removal**: If an email is removed from the invite list, private APIs and Passkey management immediately stop working without renewing the old session.
- **Cross-tab safety**: Private calls check that the browser's active login still matches the account shown in that tab (mismatch returns `409`). Clicking Sign Out clears the session immediately across tabs.
- **No AI data leaks**: Private medical notes and policy PDFs are never sent to cloud AI models without verified zero-data-retention (ZDR) guarantees.

---

## Folder Map

```text
baodanmap/
├── frontend/               # React web app (pages, login UI, Passkey modal, tests)
├── cloudflare/             # Cloudflare Workers (Front Door, Demo Desk, Go WASM engine, Private Safe)
│   └── schemas/            # SQL table definitions for Login Box (auth.sql) and Demo Box (demo.sql)
├── docs/                   # Detailed specs and architecture decisions (ADR 0001–0006)
├── .github/workflows/      # Automatic staging deploy on push to main (production is manual)
├── PRODUCT.md              # Product goals & strict non-goals
├── CONTEXT.md              # Taiwan insurance glossary
└── DESIGN.md               # Visual & accessibility guide
```

---

## Run & Test Locally

You need **Bun** (`>= 1.3`) and **Go** (`>= 1.25`).

### Frontend

```bash
cd frontend
bun install --frozen-lockfile
bun run typecheck   # Type check
bun run test        # Run unit tests
bun run build       # Production build
bun run dev         # Local dev server (proxies /api and /health to localhost:8787)
```

### Cloudflare Workers

```bash
cd cloudflare
bun install --frozen-lockfile
bun run typecheck         # Type check all Workers
bun run build:go          # Compile Go core to WebAssembly
bun run dry-run:staging   # Verify staging bundle without deploying
```

> Pushing to `main` automatically deploys to **staging** via `.github/workflows/deploy.yml`. Deploying to **production** is manual only.

---

## More Docs (For Deep Dives)

- [`PRODUCT.md`](PRODUCT.md) — Product scope and red lines
- [`CONTEXT.md`](CONTEXT.md) — Taiwan insurance terms
- [`DESIGN.md`](DESIGN.md) — UI & accessibility guidelines
- [`.agents/docs/coding-style.md`](.agents/docs/coding-style.md) — Coding conventions and test commands
- [`docs/SPEC.md`](docs/SPEC.md) — Full system specification
- [`docs/adr/0006-cloudflare-native-architecture.md`](docs/adr/0006-cloudflare-native-architecture.md) — Full technical details of the Cloudflare architecture
