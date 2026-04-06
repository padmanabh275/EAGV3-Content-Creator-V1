import type {
  AnalyzeRequest,
  AnalyzeResponse,
  FetchTrendingRequest,
  FetchTrendingResponse,
  PageContext,
  PlatformPreset,
  SuggestionResult,
} from "../types";
import { completeWithOpenAI } from "../lib/openai";
import {
  appendAnalysisSnapshot,
  appendLocalHistory,
  bumpDailyGenerationCount,
  getDailyGenerationCount,
  PENDING_PANEL_RESULT_KEY,
} from "../lib/history";
import { getSettings } from "../lib/storage";

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; page: PageContext; data: SuggestionResult }>();

function cacheKey(url: string, preset: PlatformPreset, variant: boolean): string {
  return `${url}\0${preset}\0${variant ? "v" : "n"}`;
}

async function injectContentScripts(tabId: number): Promise<void> {
  const manifest = chrome.runtime.getManifest() as chrome.runtime.ManifestV3;
  const entry = manifest.content_scripts?.[0];
  const files = entry?.js;
  if (!files?.length) {
    throw new Error("Extension manifest has no content scripts");
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files,
  });
}

async function fetchPageContext(tabId: number): Promise<PageContext> {
  const ask = async (): Promise<PageContext> => {
    const res = (await chrome.tabs.sendMessage(tabId, {
      type: "GET_PAGE_CONTEXT",
    })) as { ok?: boolean; data?: PageContext; error?: string };
    if (!res?.ok || !res.data) {
      throw new Error(res?.error ?? "No page context");
    }
    return res.data;
  };

  try {
    return await ask();
  } catch {
    await injectContentScripts(tabId);
    return await ask();
  }
}

async function suggestViaBackend(
  baseUrl: string,
  token: string,
  page: PageContext,
  brandVoice: string,
  platformPreset: PlatformPreset,
  variant: boolean,
): Promise<SuggestionResult> {
  const url = `${baseUrl.replace(/\/$/, "")}/api/v1/suggest`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      page,
      brand_voice: brandVoice || undefined,
      platform_preset: platformPreset === "generic" ? undefined : platformPreset,
      variant: variant || undefined,
    }),
  });
  const text = await res.text();
  if (res.status === 429) {
    let detail = text;
    try {
      const j = JSON.parse(text) as { detail?: string };
      detail = j.detail ?? text;
    } catch {
      /* keep */
    }
    throw new Error(detail || "Rate limited — try again later or upgrade (backend).");
  }
  if (!res.ok) {
    throw new Error(text || `Backend error ${res.status}`);
  }
  const data = JSON.parse(text) as { suggestions: SuggestionResult };
  if (!data.suggestions) {
    throw new Error("Invalid backend response");
  }
  return data.suggestions;
}

async function fetchTrendingFromBackend(baseUrl: string, token: string): Promise<FetchTrendingResponse> {
  const url = `${baseUrl.replace(/\/$/, "")}/api/v1/analytics/trending-hashtags?limit=500&top=25`;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      error: "Unauthorized — use the same bearer token as in Options (required for analytics).",
    };
  }
  if (!res.ok) {
    return { ok: false, error: text || `Trending error ${res.status}` };
  }
  const data = JSON.parse(text) as {
    trending?: { tag: string; count: number }[];
    events_scanned?: number;
  };
  const trending = Array.isArray(data.trending) ? data.trending : [];
  return {
    ok: true,
    trending,
    eventsScanned: data.events_scanned ?? 0,
  };
}

async function executeAnalyze(variant: boolean): Promise<AnalyzeResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    return { ok: false, error: "No active tab" };
  }
  if (tab.url.startsWith("chrome://") || tab.url.startsWith("edge://") || tab.url.startsWith("about:")) {
    return {
      ok: false,
      error: "This page cannot be analyzed. Open a normal website tab.",
    };
  }

  const settings = await getSettings();
  const page = await fetchPageContext(tab.id);
  const key = cacheKey(page.url, settings.platformPreset ?? "generic", variant);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { ok: true, data: hit.data, page: hit.page };
  }

  if (!settings.useBackend) {
    const { count, cap } = await getDailyGenerationCount();
    if (count >= cap) {
      return {
        ok: false,
        error: `Local daily limit (${cap}) reached for BYOK mode. Use the backend or try tomorrow.`,
      };
    }
  }

  let data: SuggestionResult;

  if (settings.useBackend) {
    if (!settings.backendUrl) {
      return { ok: false, error: "Set backend URL in options" };
    }
    data = await suggestViaBackend(
      settings.backendUrl,
      settings.backendToken,
      page,
      settings.brandVoice,
      settings.platformPreset ?? "generic",
      variant,
    );
  } else {
    if (!settings.openaiApiKey) {
      return {
        ok: false,
        error: "Add your OpenAI API key in extension options (or enable backend).",
      };
    }
    data = await completeWithOpenAI(settings.openaiApiKey, settings.openaiModel, page, settings.brandVoice, {
      platformPreset: settings.platformPreset ?? "generic",
      variant,
    });
    await bumpDailyGenerationCount();
  }

  cache.set(key, { at: Date.now(), page, data });
  void appendLocalHistory({
    at: Date.now(),
    url: page.url,
    title: page.title,
    hashtagCount: data.hashtags.length,
    keywordCount: data.keywords.length,
    via: settings.useBackend ? "backend" : "openai",
  });
  void appendAnalysisSnapshot({ at: Date.now(), page, data });

  return { ok: true, data, page };
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "cch-analyze-active-tab") return;
  void (async () => {
    const res = await executeAnalyze(false);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId !== undefined) {
      try {
        await chrome.sidePanel.open({ windowId: tab.windowId });
      } catch {
        /* ignore */
      }
    }
    await chrome.storage.local.set({
      [PENDING_PANEL_RESULT_KEY]: { at: Date.now(), ...res },
    });
  })();
});

chrome.runtime.onMessage.addListener(
  (
    msg: AnalyzeRequest | FetchTrendingRequest,
    _sender,
    sendResponse: (r: AnalyzeResponse | FetchTrendingResponse) => void,
  ) => {
    if (msg?.type === "FETCH_TRENDING_HASHTAGS") {
      void (async () => {
        try {
          const settings = await getSettings();
          if (!settings.useBackend) {
            sendResponse({ ok: false, skipped: true });
            return;
          }
          if (!settings.backendUrl?.trim()) {
            sendResponse({ ok: false, error: "Set backend URL in options" });
            return;
          }
          if (!settings.backendToken?.trim()) {
            sendResponse({
              ok: false,
              error: "Add a bearer token in Options to load team trending hashtags.",
            });
            return;
          }
          const r = await fetchTrendingFromBackend(settings.backendUrl, settings.backendToken);
          sendResponse(r);
        } catch (e) {
          sendResponse({
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      })();
      return true;
    }

    if (msg?.type !== "ANALYZE_ACTIVE_TAB") return;

    void (async () => {
      try {
        const variant = Boolean(msg.variant);
        const res = await executeAnalyze(variant);
        sendResponse(res);
      } catch (e) {
        sendResponse({
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    })();

    return true;
  },
);
