# Pick up this project later

Single place for **what this repo is**, **how to run it**, and **how to keep API keys safe**. The canonical overview also lives in [README.md](../README.md); Python-only notes in [server/README.md](../server/README.md).

---

## What you are building

**Content Creator Helper** — Chrome extension (side panel) that reads the active page and suggests hashtags, keywords, and SEO tips using OpenAI. Optional **FastAPI** backend proxies the model, rate-limits, logs minimal analytics, and serves a small **web** app at `/app/`.

---

## Repository map

| Path | Purpose |
|------|---------|
| [extension/](../extension/) | MV3 extension — Vite + TypeScript — build output: `extension/dist` |
| [server/](../server/) | FastAPI — `app/main.py`, `app/prompts.py` — run with **`torch_env`** |
| [web/](../web/) | Marketing + dashboard static site — build output: `web/dist` |
| [scripts/build-all.ps1](../scripts/build-all.ps1) | Builds extension + web |
| [local/](../local/) | Runtime data (`local/data/analytics.jsonl`) + optional `local/.env` — gitignored except `README.md` + `.env.example` |

---

## First-time setup (when you return)

1. **Node** — `cd extension && npm install && npm run build`  
2. **Node** — `cd web && npm install && npm run build`  
3. **Python** — `cd server`, then `conda activate torch_env`, then `python -m pip install -r requirements.txt`  
4. **Secrets** — copy `local/.env.example` → `local/.env` if you use the backend; see **API keys (security)** below.  
5. **Run API** — `.\server\run.ps1` (from repo root or `server/`)  
6. **Chrome** — `chrome://extensions` → Load unpacked → `extension/dist`

---

## Flows (short)

- **BYOK** — Extension Options: OpenAI key in `chrome.storage.local` → service worker calls OpenAI directly.  
- **Backend** — Options: enable proxy, base URL e.g. `http://127.0.0.1:3847` → worker POSTs to `/api/v1/suggest` → server uses **`OPENAI_API_KEY`** from environment or `server/.env`.  
- **Dashboard** — `http://127.0.0.1:3847/app/dashboard.html` with Bearer token (see main README).

Architecture diagram: [README.md](../README.md) (Mermaid).

---

## API keys and OpenAI — security rules

**Nothing in this repository should store a real OpenAI API key.**

1. **Git** — Keys must **never** be committed. Use **`local/.env`** (template **[local/.env.example](../local/.env.example)**). **`server/.env`** is still supported. All are gitignored.  
2. **Server** — Loads **`local/.env`** then **`server/.env`** via **`python-dotenv`**, **`override=False`**. All server-written files go under **`local/data/`** inside the repo unless you set **`CCH_ALLOW_EXTERNAL_PATHS=1`** for `CCH_WEB_DIST` only.  
3. **Shell** — If you use `$env:OPENAI_API_KEY = "..."` in PowerShell, **clear it when done**: `Remove-Item Env:OPENAI_API_KEY` so the key is not left in new terminals.  
4. **Extension** — Keys live only in **Chrome storage** on the user’s machine, not in source code.  
5. **Logs** — The server does **not** print the key; the HTML status page only shows **yes/no** for whether `OPENAI_API_KEY` is set.  
6. **When you stop** — Stopping Uvicorn ends in-memory use of env vars; closing the terminal clears session-scoped env vars you set in that session.

**If a key was ever committed:** rotate it in the OpenAI dashboard immediately and purge it from git history.

---

## URLs that usually work on Windows

- Prefer **`http://127.0.0.1:3847`** over `localhost` if the browser resolves `localhost` to IPv6 only.  
- Web UI: **`http://127.0.0.1:3847/app/`**  
- Debug static files: **`http://127.0.0.1:3847/api/v1/debug/web-static`**  
- Optional: `$env:CCH_BIND = "::"; .\server\run.ps1` for IPv6 `localhost`.

---

## Extension permissions note

`host_permissions` includes **`<all_urls>`** so the content script can run on sites you analyze (e.g. arbitrary HTTPS). Required for the product; justify in any store listing.

---

## Version / stack snapshot

- Manifest V3, Vite 6, TypeScript, FastAPI, `torch_env` for Python.  
- Extension version is in `extension/manifest.config.ts` / `package.json`.

When you resume, run **`.\scripts\build-all.ps1`**, reload the extension, and restart the server after any `web/` build.
