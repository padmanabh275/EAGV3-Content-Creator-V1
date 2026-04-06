# Local folder (this repo only)

Everything the app **writes** or that should **never be committed** lives under **`local/`** inside this repository — not under `AppData`, not on another drive, unless you override with `CCH_ALLOW_EXTERNAL_PATHS=1`.

| Path | Purpose |
|------|---------|
| `local/data/` | Server analytics log (`analytics.jsonl`) |
| `local/.env` | Optional API keys (copy from `.env.example` in this folder) |

Extension **CSV export** uses Chrome’s save dialog — you can create e.g. `local/exports/` and save files there so exports also stay under this repo (that subfolder is gitignored with the rest of `local/**`).

This folder is **gitignored** except this `README.md` and `.env.example`.
