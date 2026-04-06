export interface PageContext {
  url: string;
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  h1: string[];
  h2: string[];
  h3: string[];
  bodySample: string;
  extractedAt: number;
}

export interface SuggestionResult {
  hashtags: string[];
  keywords: { term: string; rationale: string }[];
  seoTips: string[];
}

/** Target channel for prompt tuning (Options). */
export type PlatformPreset = "generic" | "x" | "linkedin" | "instagram";

export interface ExtensionSettings {
  openaiApiKey: string;
  openaiModel: string;
  useBackend: boolean;
  backendUrl: string;
  backendToken: string;
  /** Appended to the model user prompt (tone, audience, banned words). */
  brandVoice: string;
  /** Premium analytics / marketing site (e.g. http://localhost:3847/app/). */
  dashboardUrl: string;
  /** Shapes hashtag / tip style for a channel (generic = no extra rules). */
  platformPreset: PlatformPreset;
}

export interface LocalHistoryEntry {
  at: number;
  url: string;
  title: string;
  hashtagCount: number;
  keywordCount: number;
  via: "openai" | "backend";
}

/** Saved analysis for Recent list (full payload, capped in storage). */
export interface AnalysisSnapshot {
  at: number;
  page: PageContext;
  data: SuggestionResult;
}

/** Service worker → side panel after keyboard shortcut analyze. */
export type PendingPanelResult =
  | { at: number; ok: true; data: SuggestionResult; page: PageContext }
  | { at: number; ok: false; error: string };

export type AnalyzeRequest = { type: "ANALYZE_ACTIVE_TAB"; variant?: boolean };
export type AnalyzeResponse =
  | { ok: true; data: SuggestionResult; page: PageContext }
  | { ok: false; error: string };

export type TrendingHashtagItem = { tag: string; count: number };

export type FetchTrendingRequest = { type: "FETCH_TRENDING_HASHTAGS" };
export type FetchTrendingResponse =
  | { ok: true; trending: TrendingHashtagItem[]; eventsScanned: number }
  | { ok: false; skipped?: boolean; error?: string };

export type GetPageContextRequest = { type: "GET_PAGE_CONTEXT" };
export type GetPageContextResponse =
  | { ok: true; data: PageContext }
  | { ok: false; error: string };
