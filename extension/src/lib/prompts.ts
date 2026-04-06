import type { PageContext, PlatformPreset, SuggestionResult } from "../types";

const SYSTEM = `You are an assistant for content creators. You receive structured signals from a web page (title, meta, headings, text sample). 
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
- Do not claim something is "trending" unless you are explicitly given trend data (you are not). Avoid the word "trending" in outputs.`;

export type PromptExtras = {
  platformPreset?: PlatformPreset;
  variant?: boolean;
};

function platformBlock(preset: PlatformPreset | undefined): string {
  switch (preset) {
    case "x":
      return "\n\nChannel: X (Twitter). Prefer short, punchy hashtags; avoid very long tags; rationales should assume tight character limits for the main post.";
    case "linkedin":
      return "\n\nChannel: LinkedIn. Professional tone in rationales; business-relevant hashtags; SEO tips may mention authority, summaries, and headline clarity.";
    case "instagram":
      return "\n\nChannel: Instagram. Mix discovery and niche hashtags; rationales can mention visual/story hooks; tips can reference captions and saves.";
    default:
      return "";
  }
}

export function buildUserPrompt(ctx: PageContext, brandVoice?: string, extras?: PromptExtras): string {
  const voice =
    brandVoice?.trim() ?
      `\n\nBrand voice / constraints (follow strictly if they conflict with generic advice):\n${brandVoice.trim()}`
    : "";
  const platform = platformBlock(extras?.platformPreset);
  const variant = extras?.variant ?
      "\n\nFresh variant: produce a distinct alternative set—different hashtag wording and angles where possible, still grounded only in this page. Avoid generic filler tags."
    : "";
  return `Page URL: ${ctx.url}
Title: ${ctx.title}
Meta description: ${ctx.description || "(empty)"}
og:title: ${ctx.ogTitle || "(empty)"}
og:description: ${ctx.ogDescription || "(empty)"}
H1: ${JSON.stringify(ctx.h1)}
H2: ${JSON.stringify(ctx.h2)}
H3: ${JSON.stringify(ctx.h3)}
Body sample (truncated): ${ctx.bodySample}${voice}${platform}${variant}`;
}

export function parseSuggestionJson(raw: string): SuggestionResult {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const parsed = JSON.parse(trimmed) as unknown;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid JSON shape from model");
  }
  const o = parsed as Record<string, unknown>;
  const hashtags = o.hashtags;
  const keywords = o.keywords;
  const seoTips = o.seoTips;
  if (!Array.isArray(hashtags) || !Array.isArray(keywords) || !Array.isArray(seoTips)) {
    throw new Error("Missing arrays in model output");
  }
  return {
    hashtags: hashtags.map(String),
    keywords: keywords.map((k) => {
      const row = k as Record<string, unknown>;
      return {
        term: String(row.term ?? ""),
        rationale: String(row.rationale ?? ""),
      };
    }),
    seoTips: seoTips.map(String),
  };
}

export { SYSTEM };
