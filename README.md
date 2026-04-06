# Content Creator Helper

A small **content-creation assistant** you use while browsing: it reads the **active tab** (title, meta tags, headings, text sample) and suggests **hashtags**, **keywords**, and **SEO tips** via an LLM (OpenAI). With the **backend** enabled, the API also exposes **team trending hashtags** — counts aggregated from hashtags stored in `local/data/analytics.jsonl` for each `/suggest` call (not global social-network trends).

**Local-only data:** server writes analytics to `**local/data/`** inside this clone; optional secrets go in `**local/.env**`. Paths like `CCH_WEB_DIST` must stay under the repo unless you set `CCH_ALLOW_EXTERNAL_PATHS=1`. See [local/README.md](local/README.md).

**Demo (video):** [How the application works — YouTube](https://youtu.be/T2EIZj0ZeBc)

The project has three parts:


| Part                 | What it is                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Chrome extension** | Side panel UI, options, content script, service worker (Manifest V3, Vite + TypeScript).                              |
| **Python API**       | FastAPI server: OpenAI proxy, rate limits, optional analytics log, Stripe / Meta / X **stubs** for a premium roadmap. |
| **Web app**          | Static marketing page + **analytics dashboard**; files live in `web/` and are served by the API at `/app/`.           |


---

## Architecture

```mermaid
flowchart TB
  subgraph browser [Chrome]
    Tab[Website tab]
    CS[Content script]
    SP[Side panel]
    Opt[Options page]
    SW[Service worker]
    Tab --> CS
    SP --> SW
    Opt --> SW
    CS <-->|messages| SW
  end

  subgraph local [Your machine]
    API[FastAPI :3847]
    Web[web/dist static]
    Log[local/data/analytics.jsonl]
    API --> Web
    API --> Log
  end

  subgraph cloud [External]
    OAI[OpenAI API]
  end

  SW -->|BYOK| OAI
  SW -->|backend mode| API
  API --> OAI
```



**Data flow (analyze one page)**

1. You open the **side panel** and click **Analyze this tab**.
2. The **service worker** asks the **content script** on that tab for a **page snapshot** (or reinjects the script if the tab had no listener).
3. Either:
  - **BYOK:** the worker calls **OpenAI** from the extension with your key from `chrome.storage.local`, or  
  - **Backend:** the worker `POST`s the snapshot to `**/api/v1/suggest`**; the server calls OpenAI with `**OPENAI_API_KEY**` on the server.
4. Results show in the side panel (copy sections, export CSV, open dashboard link).

---

## User flows

### Flow A — Extension only (BYOK)

1. Build and load `**extension/dist**` (see below).
2. **Options** → enter **OpenAI API key** and model (default `gpt-4o-mini`).
3. Leave **Use backend proxy** off.
4. Open any normal **https/http** page → side panel → **Analyze this tab**.
5. A **local daily cap** applies to new OpenAI calls (cached results for the same URL within a few minutes do not consume the cap).

### Flow B — Extension + API (keys on server)

1. Build `**web/`**, set `**OPENAI_API_KEY**`, run `**server/run.ps1**` (use `**torch_env**`; see [server/README.md](server/README.md)).
2. **Options** → enable **Use backend proxy** → **Backend base URL** e.g. `http://127.0.0.1:3847` → optional **Bearer** token.
3. **Grant host** is only needed for HTTPS backends on non-localhost origins if Chrome still blocks calls (with `<all_urls>` it is usually unnecessary for typical HTTPS APIs).
4. Analyze as in Flow A; the server may **append** a line to `**local/data/analytics.jsonl`** per request (inside this repo only).

### Flow C — Premium analytics dashboard

1. Same server as Flow B, with `**web/dist**` built.
2. Open `**http://127.0.0.1:3847/app/**` (marketing) or `**http://127.0.0.1:3847/app/dashboard.html**`.
3. Paste the **same Bearer token** as in extension options (if you use one) → **Load events**.
4. If `**CCH_PREMIUM_TOKENS`** is set, only those tokens can read analytics; if **empty**, any non-empty bearer works (**dev**). Those tokens also get a **higher** hourly rate limit on `/api/v1/suggest`.
5. The dashboard and extension side panel (backend mode + bearer token) show **trending hashtags** derived from recent logged analyses.

### Optional: brand voice & CSV

- **Brand voice** (Options) is appended to the model user prompt so tone/audience/constraints stay consistent.
- **Platform preset** (Options: Generic, X, LinkedIn, Instagram) adds channel-specific instructions; the backend `/api/v1/suggest` accepts optional `platform_preset` and `variant` in the JSON body.
- Side panel **Recent analyses** stores the last few full results locally; **Regenerate** asks for a fresh variant (higher temperature + alternate-angle instructions).
- **Post workflow**: checkboxes from SEO tips, **Copy caption** (title + hashtags), and keyboard shortcut **Ctrl+Shift+U** (Mac: **⌘⇧U**) — change under `chrome://extensions/shortcuts`.
- Side panel **Download CSV** saves hashtags, keywords, and SEO tips (uses the **downloads** permission).

---

## Quick start (order matters)

1. **Build frontends**
  ```powershell
   .\scripts\build-all.ps1
  ```
   Or: `npm install` + `npm run build` in `**extension/**`, then in `**web/**`.
2. **Run API** (from repo root or `server/`)
  ```powershell
   $env:OPENAI_API_KEY = "<paste-key-then-remove-when-done>"   # or use server/.env instead
   .\server\run.ps1
  ```
3. **Load extension** in Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → `**extension/dist`**.
4. **Open** `http://127.0.0.1:3847/` for API status, `http://127.0.0.1:3847/app/` for the web UI, `http://127.0.0.1:3847/docs` for OpenAPI.

---

## Prerequisites

- **Node.js 18+** — `extension/` and `web/`
- **Conda env `torch_env`** — all Python for `server/` ([server/README.md](server/README.md))
- **Chrome** (Chromium-based) for the extension

---

## Configuration reference


| Setting                    | Where                       | Purpose                                                                                            |
| -------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------- |
| OpenAI API key             | Extension Options           | BYOK direct calls from the extension                                                               |
| OpenAI model               | Extension Options           | e.g. `gpt-4o-mini`                                                                                 |
| Use backend                | Extension Options           | Send snapshots to your API instead of BYOK                                                         |
| Backend URL                | Extension Options           | e.g. `http://127.0.0.1:3847`                                                                       |
| Bearer token               | Extension Options           | Sent to API; used for rate tier + analytics auth                                                   |
| Brand voice                | Extension Options           | Extra prompt instructions                                                                          |
| Dashboard URL              | Extension Options           | Side panel **Dashboard** link (default `http://localhost:3847/app/`)                               |
| `OPENAI_API_KEY`           | Server env                  | Required for `/api/v1/suggest` on the server                                                       |
| `CCH_PREMIUM_TOKENS`       | Server env                  | Comma-separated bearer secrets for premium rate + analytics                                        |
| `CCH_WEB_DIST`             | Server env                  | Override path to `web/dist` (must stay **inside** the repo unless `CCH_ALLOW_EXTERNAL_PATHS=1`)    |
| `CCH_ALLOW_EXTERNAL_PATHS` | Server env                  | Set to `1` only if you intentionally point `CCH_WEB_DIST` outside the clone                        |
| `CCH_BIND`                 | PowerShell before `run.ps1` | Uvicorn host; default `127.0.0.1`; use `::` if you need `http://localhost` on IPv6-only resolution |


---

## API surface (high level)


| Method | Path                                  | Role                                                                       |
| ------ | ------------------------------------- | -------------------------------------------------------------------------- |
| `POST` | `/api/v1/suggest`                     | Page snapshot in → suggestions JSON out; logs analytics                    |
| `GET`  | `/api/v1/analytics/events`            | List recent events (Bearer; premium rules apply)                           |
| `GET`  | `/api/v1/analytics/trending-hashtags` | Aggregated hashtag counts from recent events (`limit`, `top` query params) |
| `GET`  | `/api/v1/billing/checkout`            | Stripe checkout URL stub (`STRIPE_CHECKOUT_URL`)                           |
| `POST` | `/api/v1/webhooks/stripe`             | Webhook stub                                                               |
| `GET`  | `/oauth/meta/start` / `callback`      | Meta OAuth stub                                                            |
| `GET`  | `/oauth/x/start` / `callback`         | X OAuth stub                                                               |
| `GET`  | `/health`                             | Liveness                                                                   |
| `GET`  | `/api/v1/debug/web-static`            | Debug: resolved `web/dist`, `index.html` present                           |


Static UI is mounted at `**/app/`** when `web/dist` exists.

---

## Extension permissions (why they exist)

- `**host_permissions: <all_urls>**` — Read page DOM via content script and reinject when needed (required for sites like arbitrary HTTPS pages).
- `**storage**` — Settings and local history counters.
- `**sidePanel**`, `**tabs**`, `**activeTab**`, `**scripting**` — Side panel, active tab, programmatic injection fallback.
- `**downloads**` — CSV export save dialog.

---

## Repo layout


| Path                    | Role                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `extension/`            | MV3 Chrome extension (Vite + TypeScript)                                                                            |
| `server/`               | FastAPI app (`app/main.py`, `app/prompts.py`)                                                                       |
| `web/`                  | Vite-built static site → `web/dist`                                                                                 |
| `scripts/build-all.ps1` | Builds `extension` + `web`                                                                                          |
| `local/`                | Runtime data + optional `.env` — see [local/README.md](local/README.md) (gitignored except README + `.env.example`) |


---

## Troubleshooting `http://localhost:3847/app/`

1. Prefer `**http://127.0.0.1:3847/app/**` — On Windows, `localhost` may resolve to IPv6 (`::1`) while the server listens on IPv4 only.
2. **Restart the API** after the first `**npm run build`** in `web/` (static routes are fixed at process start).
3. Open `**http://127.0.0.1:3847/api/v1/debug/web-static**` — expect `"exists": true` and `"index_html": true`.
4. Read the **Uvicorn log** on startup for `web static dir ... (exists=True)`.
5. Set `**CCH_WEB_DIST`** to the absolute path of `web/dist` if the server resolves the wrong folder.
6. For `**localhost**` on IPv6: `$env:CCH_BIND = "::"; .\server\run.ps1`

---

## API keys (do not commit or leak)

- **No real keys in git** — prefer `**local/.env`** (copy from [local/.env.example](local/.env.example)); `**server/.env**` still works for backwards compatibility. Both are **gitignored**. The server loads them via `python-dotenv` and **never logs** the key value (only whether it is set on the status page).
- **Process env** — If you set `OPENAI_API_KEY` in PowerShell for a session, **remove it when finished**: `Remove-Item Env:OPENAI_API_KEY`.
- **Extension BYOK** — Keys stay in **Chrome storage** only, not in repo files.
- **Handoff doc** — Full “pick up later” + security checklist: [docs/PICKUP_LATER.md](docs/PICKUP_LATER.md).

## Further reading

- [Walkthrough video (YouTube)](https://youtu.be/T2EIZj0ZeBc)
- [docs/PICKUP_LATER.md](docs/PICKUP_LATER.md) — Saved details, flows, key safety
- [server/README.md](server/README.md) — Python env, env vars, run commands

