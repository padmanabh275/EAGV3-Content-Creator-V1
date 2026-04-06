import type { GetPageContextRequest, GetPageContextResponse, PageContext } from "../types";

function metaContent(selectors: string[]): string {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    const c = el?.getAttribute("content")?.trim();
    if (c) return c;
  }
  return "";
}

function textContentSafe(root: ParentNode, maxLen: number): string {
  const clone = root.cloneNode(true) as ParentNode;
  const rm = clone.querySelectorAll("script, style, noscript, svg, iframe");
  rm.forEach((n) => n.remove());
  const t = (clone as HTMLElement).innerText ?? "";
  const collapsed = t.replace(/\s+/g, " ").trim();
  return collapsed.slice(0, maxLen);
}

function headings(tag: "h1" | "h2" | "h3", cap: number): string[] {
  return Array.from(document.querySelectorAll(tag))
    .map((el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "")
    .filter(Boolean)
    .slice(0, cap);
}

function buildPageContext(): PageContext {
  const desc =
    metaContent(['meta[name="description"]']) ||
    metaContent(['meta[property="og:description"]']);

  const ogTitle = metaContent(['meta[property="og:title"]']);
  const ogDescription = metaContent(['meta[property="og:description"]']);

  return {
    url: location.href,
    title: document.title?.trim() || "(no title)",
    description: desc,
    ogTitle,
    ogDescription,
    h1: headings("h1", 12),
    h2: headings("h2", 20),
    h3: headings("h3", 20),
    bodySample: textContentSafe(document.body ?? document.documentElement, 12000),
    extractedAt: Date.now(),
  };
}

chrome.runtime.onMessage.addListener(
  (msg: GetPageContextRequest, _sender, sendResponse: (r: GetPageContextResponse) => void) => {
    if (msg?.type !== "GET_PAGE_CONTEXT") return;
    try {
      sendResponse({ ok: true, data: buildPageContext() });
    } catch (e) {
      sendResponse({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
    return true;
  },
);
