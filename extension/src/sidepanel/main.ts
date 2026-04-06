import type { AnalyzeResponse, FetchTrendingResponse, PendingPanelResult, SuggestionResult } from "../types";
import {
  clearAnalysisSnapshots,
  listAnalysisSnapshots,
  PENDING_PANEL_RESULT_KEY,
} from "../lib/history";
import { getSettings } from "../lib/storage";

const $ = (id: string) => document.getElementById(id)!;

let lastResult: { data: SuggestionResult; pageTitle: string; pageUrl: string } | null = null;

function setStatus(kind: "loading" | "error" | "hidden", text?: string) {
  const el = $("status");
  if (kind === "hidden") {
    el.hidden = true;
    el.textContent = "";
    el.className = "status";
    return;
  }
  el.hidden = false;
  el.className = `status ${kind === "loading" ? "loading" : "error"}`;
  el.textContent = text ?? "";
}

function formatRelativeTime(at: number): string {
  const sec = Math.floor((Date.now() - at) / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(at).toLocaleDateString();
}

function buildCaptionText(pageTitle: string, data: SuggestionResult): string {
  const tags = data.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  return `${pageTitle}\n\n${tags}`;
}

function renderPostWorkflow(pageTitle: string, data: SuggestionResult) {
  const checklist = $("post-checklist");
  checklist.replaceChildren();
  for (const tip of data.seoTips) {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    label.appendChild(cb);
    label.appendChild(document.createTextNode(tip));
    li.appendChild(label);
    checklist.appendChild(li);
  }
  ($("caption-preview") as HTMLPreElement).textContent = buildCaptionText(pageTitle, data);
}

async function refreshRecentList() {
  const list = $("recent-list");
  list.replaceChildren();
  const snaps = await listAnalysisSnapshots();
  if (!snaps.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.style.cursor = "default";
    li.style.borderStyle = "dashed";
    li.textContent = "No saved analyses yet — run Analyze on a page.";
    list.appendChild(li);
    return;
  }
  for (const s of snaps) {
    const li = document.createElement("li");
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    const title = document.createElement("span");
    title.className = "recent-title";
    title.textContent = s.page.title || s.page.url || "Untitled";
    const meta = document.createElement("span");
    meta.className = "recent-meta";
    meta.textContent = `${formatRelativeTime(s.at)} · ${s.page.url}`;
    li.appendChild(title);
    li.appendChild(meta);
    const open = () => {
      setStatus("hidden");
      render(s.data, s.page.title, s.page.url);
      $("main").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    li.addEventListener("click", open);
    li.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
    list.appendChild(li);
  }
}

async function applyPendingFromShortcut() {
  const raw = await chrome.storage.local.get(PENDING_PANEL_RESULT_KEY);
  const v = raw[PENDING_PANEL_RESULT_KEY] as PendingPanelResult | undefined;
  if (!v || Date.now() - v.at > 120_000) return;
  await chrome.storage.local.remove(PENDING_PANEL_RESULT_KEY);
  if (v.ok) {
    setStatus("hidden");
    render(v.data, v.page.title, v.page.url);
    const s = await getSettings();
    if (s.useBackend) void loadTrending();
  } else {
    setStatus("error", v.error);
  }
  void refreshRecentList();
}

function renderTrending(res: FetchTrendingResponse) {
  const section = $("trending-section");
  const list = $("trending-list");
  const hint = $("trending-hint") as HTMLParagraphElement;
  const st = $("trending-status") as HTMLParagraphElement;

  if (!res.ok) {
    if (res.skipped) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    hint.hidden = true;
    st.hidden = false;
    st.textContent = res.error ?? "Could not load trending.";
    list.replaceChildren();
    return;
  }

  section.hidden = false;
  hint.hidden = false;
  st.hidden = true;
  list.replaceChildren();
  if (!res.trending.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent =
      res.eventsScanned === 0
        ? "No analytics yet — analyze a page with the backend enabled."
        : "No hashtag overlap in recent events yet.";
    list.appendChild(li);
    return;
  }
  for (const row of res.trending) {
    const li = document.createElement("li");
    const tag = document.createElement("span");
    tag.textContent = row.tag.startsWith("#") ? row.tag : `#${row.tag}`;
    const cnt = document.createElement("span");
    cnt.className = "trend-count";
    cnt.textContent = `${row.count}×`;
    li.appendChild(tag);
    li.appendChild(cnt);
    list.appendChild(li);
  }
}

async function loadTrending() {
  const res = (await chrome.runtime.sendMessage({
    type: "FETCH_TRENDING_HASHTAGS",
  })) as FetchTrendingResponse;
  renderTrending(res);
}

function render(data: SuggestionResult, pageTitle: string, pageUrl: string) {
  lastResult = { data, pageTitle, pageUrl };
  $("main").hidden = false;
  $("page-title").textContent = pageTitle;
  $("page-url").textContent = pageUrl;

  const ht = $("hashtags");
  ht.replaceChildren();
  for (const h of data.hashtags) {
    const li = document.createElement("li");
    li.textContent = h.startsWith("#") ? h : `#${h}`;
    ht.appendChild(li);
  }

  const kw = $("keywords");
  kw.replaceChildren();
  for (const k of data.keywords) {
    const li = document.createElement("li");
    const term = document.createElement("span");
    term.className = "term";
    term.textContent = k.term;
    const why = document.createElement("span");
    why.className = "why";
    why.textContent = k.rationale;
    li.appendChild(term);
    li.appendChild(why);
    kw.appendChild(li);
  }

  const seo = $("seo");
  seo.replaceChildren();
  for (const t of data.seoTips) {
    const li = document.createElement("li");
    li.textContent = t;
    seo.appendChild(li);
  }

  renderPostWorkflow(pageTitle, data);
}

async function copyText(label: string, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    setStatus("loading", `${label} copied.`);
    setTimeout(() => setStatus("hidden"), 1500);
  } catch {
    setStatus("error", "Could not copy — check clipboard permissions.");
  }
}

function wireCopyButtons() {
  $("copy-hashtags").addEventListener("click", () => {
    const items = Array.from($("hashtags").querySelectorAll("li")).map((li) => li.textContent ?? "");
    void copyText("Hashtags", items.join(" "));
  });
  $("copy-keywords").addEventListener("click", () => {
    const lines = Array.from($("keywords").querySelectorAll("li")).map((li) => {
      const term = li.querySelector(".term")?.textContent ?? "";
      const why = li.querySelector(".why")?.textContent ?? "";
      return `${term} — ${why}`;
    });
    void copyText("Keywords", lines.join("\n"));
  });
  $("copy-seo").addEventListener("click", () => {
    const items = Array.from($("seo").querySelectorAll("li")).map((li) => li.textContent ?? "");
    void copyText("SEO tips", items.map((t) => `• ${t}`).join("\n"));
  });
  $("copy-caption").addEventListener("click", () => {
    if (!lastResult) {
      setStatus("error", "Run an analysis first.");
      return;
    }
    void copyText("Caption", buildCaptionText(lastResult.pageTitle, lastResult.data));
  });
}

function setOfflineUi() {
  const el = $("offline") as HTMLParagraphElement;
  el.hidden = navigator.onLine;
}

function escapeCsvCell(s: string): string {
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildCsv(data: SuggestionResult, pageTitle: string, pageUrl: string): string {
  const lines: string[][] = [
    ["section", "value", "detail"],
    ["page_title", pageTitle, ""],
    ["page_url", pageUrl, ""],
  ];
  for (const h of data.hashtags) {
    lines.push(["hashtag", h.startsWith("#") ? h : `#${h}`, ""]);
  }
  for (const k of data.keywords) {
    lines.push(["keyword", k.term, k.rationale]);
  }
  for (const t of data.seoTips) {
    lines.push(["seo_tip", t, ""]);
  }
  return lines.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

async function analyze(variant: boolean) {
  if (!navigator.onLine) {
    setStatus("error", "You are offline. Connect to run analysis.");
    return;
  }

  const btnAnalyze = $("analyze") as HTMLButtonElement;
  const btnRegen = $("regenerate") as HTMLButtonElement;
  btnAnalyze.disabled = true;
  btnRegen.disabled = true;
  setStatus("loading", variant ? "Regenerating…" : "Analyzing page…");
  $("main").hidden = true;

  try {
    const res = (await chrome.runtime.sendMessage({
      type: "ANALYZE_ACTIVE_TAB",
      variant,
    })) as AnalyzeResponse;

    if (!res?.ok) {
      setStatus("error", res?.error ?? "Unknown error");
      return;
    }
    setStatus("hidden");
    render(res.data, res.page.title, res.page.url);
    const s = await getSettings();
    if (s.useBackend) void loadTrending();
    void refreshRecentList();
  } catch (e) {
    setStatus("error", e instanceof Error ? e.message : String(e));
  } finally {
    btnAnalyze.disabled = false;
    btnRegen.disabled = false;
  }
}

$("refresh-trending").addEventListener("click", () => void loadTrending());

$("analyze").addEventListener("click", () => void analyze(false));
$("regenerate").addEventListener("click", () => void analyze(true));

$("clear-recent").addEventListener("click", async () => {
  await clearAnalysisSnapshots();
  void refreshRecentList();
});

$("open-options").addEventListener("click", (e) => {
  e.preventDefault();
  void chrome.runtime.openOptionsPage();
});
$("open-dashboard").addEventListener("click", async (e) => {
  e.preventDefault();
  const s = await getSettings();
  const url = s.dashboardUrl?.trim() || "http://localhost:3847/app/";
  await chrome.tabs.create({ url });
});

$("export-csv").addEventListener("click", async () => {
  if (!lastResult) {
    setStatus("error", "Run an analysis first.");
    return;
  }
  const csv = buildCsv(lastResult.data, lastResult.pageTitle, lastResult.pageUrl);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const u = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({
      url: u,
      filename: "content-creator-helper-export.csv",
      saveAs: true,
    });
    setStatus("loading", "CSV download started.");
    setTimeout(() => setStatus("hidden"), 1500);
  } catch {
    setStatus("error", "Could not start download — check extension download permission.");
  } finally {
    setTimeout(() => URL.revokeObjectURL(u), 30_000);
  }
});

window.addEventListener("online", setOfflineUi);
window.addEventListener("offline", setOfflineUi);
setOfflineUi();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[PENDING_PANEL_RESULT_KEY]?.newValue) return;
  void applyPendingFromShortcut();
});

wireCopyButtons();
void loadTrending();
void refreshRecentList();
void applyPendingFromShortcut();
