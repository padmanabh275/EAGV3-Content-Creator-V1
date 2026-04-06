"""Content Creator Helper API — run only with conda env `torch_env` (see README)."""

from __future__ import annotations

import json
import logging
import os
import time
from collections import defaultdict
from pathlib import Path
from typing import Annotated, Any

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.prompts import SYSTEM, build_user_prompt, parse_suggestion_json

ROOT_DIR = Path(__file__).resolve().parents[2]
LOCAL_ROOT = ROOT_DIR / "local"


def _load_dotenv_files() -> None:
    """Load optional .env from repo-local folders only; never log contents."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for p in (LOCAL_ROOT / ".env", ROOT_DIR / "server" / ".env"):
        if p.is_file():
            load_dotenv(p, override=False)


_load_dotenv_files()

RATE_WINDOW_SEC = 3600
RATE_MAX = int(os.environ.get("CCH_RATE_LIMIT_PER_HOUR", "60"))
RATE_MAX_PREMIUM = int(os.environ.get("CCH_RATE_LIMIT_PREMIUM_PER_HOUR", "600"))

PREMIUM_TOKENS: set[str] = {
    t.strip() for t in os.environ.get("CCH_PREMIUM_TOKENS", "").split(",") if t.strip()
}

# All server-written state stays under repo root: local/data/
DATA_DIR = LOCAL_ROOT / "data"
ANALYTICS_PATH = DATA_DIR / "analytics.jsonl"


def _path_must_be_under_repo(path: Path, label: str) -> Path:
    """Keep paths inside this clone unless explicitly allowed."""
    path = path.resolve()
    root = ROOT_DIR.resolve()
    allow = os.environ.get("CCH_ALLOW_EXTERNAL_PATHS", "").strip().lower() in ("1", "true", "yes")
    try:
        path.relative_to(root)
    except ValueError:
        if not allow:
            raise RuntimeError(
                f"{label} must be inside the repository ({root}). "
                f"Got: {path}. Set CCH_ALLOW_EXTERNAL_PATHS=1 to override."
            )
    return path


_env_web = os.environ.get("CCH_WEB_DIST", "").strip()


def _resolve_web_static_dir() -> Path:
    """Resolve web dist: relative CCH_WEB_DIST is anchored to repo root (not process cwd)."""
    log = logging.getLogger("uvicorn.error")
    canonical = (ROOT_DIR / "web" / "dist").resolve()
    if _env_web:
        p = Path(_env_web)
        if not p.is_absolute():
            p = (ROOT_DIR / p).resolve()
        else:
            p = p.resolve()
        chosen = _path_must_be_under_repo(p, "CCH_WEB_DIST")
        if not chosen.is_dir() and canonical.is_dir():
            log.warning(
                "CCH_WEB_DIST points to a missing folder (%s); using repo default (%s). "
                "Unset CCH_WEB_DIST in your shell if it overrides server/.env, or fix the path.",
                chosen,
                canonical,
            )
            return _path_must_be_under_repo(canonical, "web/dist")
        return chosen
    return _path_must_be_under_repo(canonical, "web/dist")


WEB_DIST = _resolve_web_static_dir()


def _migrate_legacy_analytics() -> None:
    """One-time: server/data/analytics.jsonl -> local/data/analytics.jsonl"""
    legacy = ROOT_DIR / "server" / "data" / "analytics.jsonl"
    if not legacy.is_file() or ANALYTICS_PATH.is_file():
        return
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        ANALYTICS_PATH.write_bytes(legacy.read_bytes())
    except OSError:
        pass


_migrate_legacy_analytics()


class PageContext(BaseModel):
    url: str
    title: str
    description: str = ""
    ogTitle: str = ""
    ogDescription: str = ""
    h1: list[str] = Field(default_factory=list)
    h2: list[str] = Field(default_factory=list)
    h3: list[str] = Field(default_factory=list)
    bodySample: str = ""
    extractedAt: int = 0


class SuggestIn(BaseModel):
    page: PageContext
    brand_voice: str | None = None
    platform_preset: str | None = None
    variant: bool = False


class KeywordItem(BaseModel):
    term: str
    rationale: str


class SuggestionResult(BaseModel):
    hashtags: list[str]
    keywords: list[KeywordItem]
    seoTips: list[str]


_buckets: dict[str, list[float]] = defaultdict(list)


def _rate_key(authorization: str | None) -> str:
    if authorization and authorization.startswith("Bearer "):
        return authorization[7:].strip() or "anon"
    return "anon"


def _is_premium_token(key: str) -> bool:
    return key in PREMIUM_TOKENS


def _rate_limit_max(key: str) -> int:
    return RATE_MAX_PREMIUM if _is_premium_token(key) else RATE_MAX


def _check_rate_limit(key: str) -> None:
    now = time.time()
    window_start = now - RATE_WINDOW_SEC
    hits = [t for t in _buckets[key] if t > window_start]
    cap = _rate_limit_max(key)
    if len(hits) >= cap:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded ({cap}/hour). Premium tokens get a higher cap.",
        )
    hits.append(now)
    _buckets[key] = hits


def _normalize_hashtag_key(raw: str) -> str:
    s = raw.strip()
    if not s.startswith("#"):
        s = f"#{s}"
    return s.lower()


def _log_analytics(user_key: str, page: PageContext, suggestions: SuggestionResult) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    row = {
        "ts": time.time(),
        "user_key_prefix": user_key[:12] if user_key else "anon",
        "url": page.url,
        "title": page.title,
        "hashtag_count": len(suggestions.hashtags),
        "keyword_count": len(suggestions.keywords),
        "hashtags": suggestions.hashtags,
    }
    with ANALYTICS_PATH.open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def _read_analytics_tail(limit: int = 100) -> list[dict[str, Any]]:
    if not ANALYTICS_PATH.is_file():
        return []
    lines = ANALYTICS_PATH.read_text(encoding="utf-8").strip().split("\n")
    rows: list[dict[str, Any]] = []
    for line in lines[-limit:]:
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return list(reversed(rows))


def _trending_hashtags(limit_events: int, top: int) -> tuple[list[dict[str, Any]], int]:
    """Aggregate hashtag frequency from recent analytics rows (extension → /suggest)."""
    rows = _read_analytics_tail(min(limit_events, 2000))
    counts: dict[str, int] = defaultdict(int)
    for row in rows:
        tags = row.get("hashtags")
        if not isinstance(tags, list):
            continue
        for h in tags:
            if not isinstance(h, str) or not h.strip():
                continue
            counts[_normalize_hashtag_key(h)] += 1
    ranked = sorted(counts.items(), key=lambda x: (-x[1], x[0]))[:top]
    trending = [{"tag": tag, "count": c} for tag, c in ranked]
    return trending, len(rows)


def _require_analytics_token(authorization: str | None) -> str:
    key = _rate_key(authorization)
    if key == "anon":
        raise HTTPException(status_code=401, detail="Bearer token required")
    if PREMIUM_TOKENS and key not in PREMIUM_TOKENS:
        raise HTTPException(status_code=403, detail="Invalid or non-premium token")
    return key


async def openai_complete(
    page: PageContext,
    brand_voice: str | None,
    platform_preset: str | None = None,
    variant: bool = False,
) -> SuggestionResult:
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=500, detail="Server missing OPENAI_API_KEY")
    model = os.environ.get("OPENAI_MODEL", "gpt-4o-mini").strip()
    temperature = 0.72 if variant else 0.45
    payload = {
        "model": model,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM},
            {
                "role": "user",
                "content": build_user_prompt(
                    page.model_dump(),
                    brand_voice,
                    platform_preset,
                    variant,
                ),
            },
        ],
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        r = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json=payload,
        )
        text = r.text
        if not r.is_success:
            try:
                err = r.json().get("error", {})
                detail = err.get("message", text)
            except Exception:
                detail = text
            raise HTTPException(status_code=502, detail=detail or f"OpenAI {r.status_code}")
        data = r.json()
    content = data.get("choices", [{}])[0].get("message", {}).get("content")
    if not content:
        raise HTTPException(status_code=502, detail="Empty completion from OpenAI")
    try:
        parsed = parse_suggestion_json(content)
        return SuggestionResult(
            hashtags=parsed["hashtags"],
            keywords=[KeywordItem(**k) for k in parsed["keywords"]],
            seoTips=parsed["seoTips"],
        )
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(status_code=502, detail=f"Bad model JSON: {e}") from e


app = FastAPI(title="Content Creator Helper API", version="0.2.0")


@app.on_event("startup")
async def _log_web_static() -> None:
    import logging

    log = logging.getLogger("uvicorn.error")
    ok = WEB_DIST.is_dir()
    log.warning(
        "Content Creator Helper: web static dir %s (exists=%s). /app/ %s.",
        WEB_DIST,
        ok,
        "enabled" if ok else "DISABLED — run: cd web && npm install && npm run build",
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post("/api/v1/suggest")
async def suggest(
    body: SuggestIn,
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    key = _rate_key(authorization)
    _check_rate_limit(key)
    suggestions = await openai_complete(
        body.page,
        body.brand_voice,
        body.platform_preset,
        body.variant,
    )
    _log_analytics(key, body.page, suggestions)
    return {"suggestions": suggestions.model_dump()}


@app.get("/api/v1/analytics/events")
async def analytics_events(
    authorization: Annotated[str | None, Header()] = None,
    limit: int = 100,
) -> dict[str, Any]:
    _require_analytics_token(authorization)
    events = _read_analytics_tail(min(limit, 500))
    return {"events": events, "count": len(events)}


@app.get("/api/v1/analytics/trending-hashtags")
async def analytics_trending_hashtags(
    authorization: Annotated[str | None, Header()] = None,
    limit: int = 500,
    top: int = 25,
) -> dict[str, Any]:
    """Most common hashtags across recent logged analyses (all Chrome clients using this backend)."""
    _require_analytics_token(authorization)
    lim = min(max(limit, 1), 2000)
    n = min(max(top, 1), 100)
    trending, scanned = _trending_hashtags(lim, n)
    return {"trending": trending, "events_scanned": scanned}


@app.get("/api/v1/billing/checkout")
async def billing_checkout() -> dict[str, str]:
    """Stub — point to a real Stripe Payment Link or Checkout Session URL."""
    url = os.environ.get("STRIPE_CHECKOUT_URL", "").strip()
    if not url:
        return {
            "status": "configure",
            "message": "Set STRIPE_CHECKOUT_URL to your Stripe Checkout / Payment Link.",
        }
    return {"checkout_url": url}


@app.post("/api/v1/webhooks/stripe")
async def stripe_webhook(request: Request) -> dict[str, str]:
    secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    _ = await request.body()
    if not secret:
        return {
            "status": "received",
            "note": "Set STRIPE_WEBHOOK_SECRET and verify stripe-signature header in production.",
        }
    return {"status": "received", "note": "Verify signature with Stripe SDK before granting premium."}


@app.get("/oauth/meta/start")
async def oauth_meta_start() -> dict[str, str]:
    app_id = os.environ.get("META_APP_ID", "")
    if not app_id:
        return {
            "status": "configure",
            "message": "Set META_APP_ID and redirect users to Meta OAuth from your web dashboard.",
        }
    redirect = os.environ.get("META_OAUTH_REDIRECT_URI", "https://localhost/oauth/meta/callback")
    url = (
        "https://www.facebook.com/v21.0/dialog/oauth"
        f"?client_id={app_id}&redirect_uri={redirect}&scope=pages_show_list,pages_read_engagement"
    )
    return {"authorize_url": url}


@app.get("/oauth/meta/callback")
async def oauth_meta_callback(code: str | None = None) -> dict[str, Any]:
    return {"code_received": bool(code), "note": "Exchange code for token using META_APP_SECRET on server only."}


@app.get("/oauth/x/start")
async def oauth_x_start() -> dict[str, str]:
    cid = os.environ.get("X_CLIENT_ID", "")
    if not cid:
        return {
            "status": "configure",
            "message": "Set X_CLIENT_ID and X_OAUTH_REDIRECT_URI; use PKCE from your web app.",
        }
    redirect = os.environ.get("X_OAUTH_REDIRECT_URI", "http://localhost:3847/oauth/x/callback")
    url = f"https://twitter.com/i/oauth2/authorize?response_type=code&client_id={cid}&redirect_uri={redirect}&scope=tweet.read%20users.read&state=stub&code_challenge=challenge&code_challenge_method=plain"
    return {"authorize_url": url, "warning": "Use real PKCE code_challenge in production."}


@app.get("/oauth/x/callback")
async def oauth_x_callback(code: str | None = None) -> dict[str, Any]:
    return {"code_received": bool(code), "note": "Exchange code with X_CLIENT_SECRET on server only."}


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/v1/debug/web-static", tags=["debug"])
async def debug_web_static() -> dict[str, str | bool]:
    """Use this if /app/ fails: confirms whether the server sees web/dist."""
    idx = WEB_DIST / "index.html"
    return {
        "repo_root": str(ROOT_DIR),
        "local_root": str(LOCAL_ROOT),
        "analytics_dir": str(DATA_DIR),
        "web_dist": str(WEB_DIST),
        "exists": WEB_DIST.is_dir(),
        "index_html": idx.is_file(),
        "env_CCH_WEB_DIST": bool(_env_web),
        "try_url": "http://127.0.0.1:3847/app/",
        "note": "If localhost fails on Windows, use 127.0.0.1. Set CCH_BIND=:: in run.ps1 for IPv6 localhost.",
    }


@app.get("/", response_class=HTMLResponse)
async def home() -> str:
    openai_set = "yes" if os.environ.get("OPENAI_API_KEY", "").strip() else "no"
    web_app = "yes" if WEB_DIST.is_dir() else "no"
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Content Creator Helper — API</title>
  <style>
    :root {{ font-family: system-ui, Segoe UI, Roboto, sans-serif; line-height: 1.5; color: #1a1a1a; }}
    body {{ max-width: 42rem; margin: 2rem auto; padding: 0 1rem; }}
    h1 {{ font-size: 1.35rem; }}
    .card {{ background: #f4f6f9; border-radius: 10px; padding: 1rem 1.25rem; margin: 1rem 0; }}
    a {{ color: #1565c0; }}
    code {{ background: #e8eaed; padding: 0.15rem 0.4rem; border-radius: 4px; font-size: 0.9em; }}
    ul {{ padding-left: 1.25rem; }}
    .ok {{ color: #2e7d32; font-weight: 600; }}
    .warn {{ color: #c62828; font-weight: 600; }}
  </style>
</head>
<body>
  <h1>Content Creator Helper</h1>
  <p>API + optional <strong>web dashboard</strong>. The in-browser workflow uses the <strong>Chrome extension</strong> side panel.</p>

  <div class="card">
    <p><strong>Server status</strong></p>
    <ul>
      <li>API: running</li>
      <li><code>OPENAI_API_KEY</code>: <span class="{'ok' if openai_set == 'yes' else 'warn'}">{openai_set}</span></li>
      <li>Web app build at <code>web/dist</code>: <span class="{'ok' if web_app == 'yes' else 'warn'}">{web_app}</span></li>
    </ul>
  </div>

  <div class="card">
    <p><strong>Links</strong></p>
    <ul>
      <li><a href="/app/">Marketing &amp; dashboard</a> (after <code>npm run build</code> in <code>web/</code>)</li>
      <li><a href="/docs">OpenAPI docs</a> · <a href="/health"><code>/health</code></a></li>
    </ul>
  </div>

  <div class="card">
    <p><strong>Chrome extension</strong></p>
    <ol>
      <li><code>npm run build</code> in <code>extension/</code></li>
      <li><code>chrome://extensions</code> → Load unpacked → <code>extension/dist</code></li>
      <li>Open side panel; set Options → backend <code>http://localhost:3847</code> if using this server</li>
    </ol>
  </div>
</body>
</html>"""


APP_NOT_BUILT_HTML = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><title>Web app not built</title></head>
<body style="font-family:system-ui;max-width:40rem;margin:2rem auto;padding:0 1rem">
<h1>Web UI not available</h1>
<p>The server could not find <code>web/dist</code>. Build the dashboard, then <strong>restart</strong> the API process.</p>
<pre style="background:#f4f6f9;padding:1rem;border-radius:8px">cd web
npm install
npm run build</pre>
<p>Then open <a href="http://127.0.0.1:3847/app/">http://127.0.0.1:3847/app/</a> (use <code>127.0.0.1</code> if <code>localhost</code> fails on Windows).</p>
<p>Check <a href="/api/v1/debug/web-static">/api/v1/debug/web-static</a> for the resolved path.</p>
</body></html>"""


if WEB_DIST.is_dir():
    _index = WEB_DIST / "index.html"

    @app.get("/app", include_in_schema=False)
    async def redirect_app_to_slash() -> RedirectResponse:
        return RedirectResponse(url="/app/")

    # Explicit index avoids some Starlette StaticFiles + html=True edge cases on /app/
    @app.get("/app/", include_in_schema=False)
    async def serve_app_shell() -> FileResponse:
        if not _index.is_file():
            raise HTTPException(
                status_code=503,
                detail="web/dist/index.html missing — run: cd web && npm install && npm run build",
            )
        return FileResponse(str(_index), media_type="text/html")

    app.mount("/app", StaticFiles(directory=str(WEB_DIST), html=True), name="web")
else:

    @app.get("/app", include_in_schema=False)
    @app.get("/app/", include_in_schema=False)
    async def app_not_built() -> HTMLResponse:
        return HTMLResponse(APP_NOT_BUILT_HTML, status_code=503)
