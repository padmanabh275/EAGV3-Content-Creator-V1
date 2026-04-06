"""Keep in sync with extension/src/lib/prompts.ts intent."""

from __future__ import annotations

import json
import re
from typing import Any

SYSTEM = """You are an assistant for content creators. You receive structured signals from a web page (title, meta, headings, text sample).
Respond with ONLY valid JSON matching this TypeScript type (no markdown fences):
{
  "hashtags": string[],
  "keywords": { "term": string, "rationale": string }[],
  "seoTips": string[]
}
Rules:
- hashtags: 8–15 items, mix broad and niche, no spaces inside tags, include leading #, based on page topics (not generic filler).
- keywords: 6–12 items with short rationale tied to page content.
- seoTips: 5–8 actionable bullets (title/meta length, headings, internal links, E-E-A-T, snippets) referencing what you can infer from the provided fields.
- Do not claim something is "trending" unless you are explicitly given trend data (you are not). Avoid the word "trending" in outputs."""


def _platform_block(preset: str | None) -> str:
    p = (preset or "").strip().lower()
    if p == "x":
        return (
            "\n\nChannel: X (Twitter). Prefer short, punchy hashtags; avoid very long tags; "
            "rationales should assume tight character limits for the main post."
        )
    if p == "linkedin":
        return (
            "\n\nChannel: LinkedIn. Professional tone in rationales; business-relevant hashtags; "
            "SEO tips may mention authority, summaries, and headline clarity."
        )
    if p == "instagram":
        return (
            "\n\nChannel: Instagram. Mix discovery and niche hashtags; rationales can mention visual/story hooks; "
            "tips can reference captions and saves."
        )
    return ""


def build_user_prompt(
    ctx: dict[str, Any],
    brand_voice: str | None = None,
    platform_preset: str | None = None,
    variant: bool = False,
) -> str:
    voice = ""
    if brand_voice and str(brand_voice).strip():
        voice = (
            "\n\nBrand voice / constraints (follow strictly if they conflict with generic advice):\n"
            f"{str(brand_voice).strip()}"
        )
    platform = _platform_block(platform_preset)
    var = ""
    if variant:
        var = (
            "\n\nFresh variant: produce a distinct alternative set—different hashtag wording and angles where possible, "
            "still grounded only in this page. Avoid generic filler tags."
        )
    return f"""Page URL: {ctx["url"]}
Title: {ctx["title"]}
Meta description: {ctx.get("description") or "(empty)"}
og:title: {ctx.get("ogTitle") or "(empty)"}
og:description: {ctx.get("ogDescription") or "(empty)"}
H1: {json.dumps(ctx.get("h1", []))}
H2: {json.dumps(ctx.get("h2", []))}
H3: {json.dumps(ctx.get("h3", []))}
Body sample (truncated): {ctx.get("bodySample", "")}{voice}{platform}{var}"""


def parse_suggestion_json(raw: str) -> dict[str, Any]:
    trimmed = raw.strip()
    trimmed = re.sub(r"^```(?:json)?\s*", "", trimmed, flags=re.IGNORECASE)
    trimmed = re.sub(r"\s*```$", "", trimmed)
    parsed = json.loads(trimmed)
    if not isinstance(parsed, dict):
        raise ValueError("Invalid JSON shape from model")
    hashtags = parsed.get("hashtags")
    keywords = parsed.get("keywords")
    seo_tips = parsed.get("seoTips")
    if not isinstance(hashtags, list) or not isinstance(keywords, list) or not isinstance(seo_tips, list):
        raise ValueError("Missing arrays in model output")
    kw_out = []
    for k in keywords:
        if not isinstance(k, dict):
            continue
        kw_out.append(
            {
                "term": str(k.get("term", "")),
                "rationale": str(k.get("rationale", "")),
            }
        )
    return {
        "hashtags": [str(h) for h in hashtags],
        "keywords": kw_out,
        "seoTips": [str(t) for t in seo_tips],
    }
