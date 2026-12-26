/**
 * B6 #44 Long-press Back: the earlier pages of a tab, newest first, built from the WebView's own back/forward list
 * (`VidoraWeb.getWebViewHistory`). Reading the WebView's list instead of recording navigation events keeps what is
 * listed and what Back walks the same list — a recording drifts on page-driven history (`history.back()`,
 * `replaceState`, frames) and a tap would then land on another page than the one shown. Redirects never add an entry
 * (the WebView replaces it), a reload adds none, and each `pushState` adds one, exactly as Back sees them.
 *
 * A tab whose WebView was unmounted (B1, sleep, closed and reopened) has lost that list: the browser's own trail
 * (`tab-trail.ts`) continues where the WebView's list ends. Pure.
 */

import { isSamePage, type TrailPage } from './tab-trail';

export type WebViewHistoryInput = {
  currentIndex: number;
  entries: readonly { url: string; title: string }[];
};

export type BackHistoryEntry = {
  /** Steps to pass to `goBackOrForward` (negative); 0 for a page only the trail knows, which is loaded again. */
  steps: number;
  url: string;
  title: string;
};

export const BACK_HISTORY_LIMIT = 20;

/** Entries the user can't go back to in a meaningful way: the blank page a tab starts on, the start page, data. */
function isListable(url: string): boolean {
  const lower = url.trim().toLowerCase();
  if (!lower) return false;
  if (lower === 'about:blank' || lower.startsWith('vidorax://') || lower.startsWith('about:vidorax')) return false;
  return lower.startsWith('http://') || lower.startsWith('https://');
}

export function buildBackHistory(
  history: WebViewHistoryInput | null | undefined,
  limit: number = BACK_HISTORY_LIMIT,
): BackHistoryEntry[] {
  if (!history || !Array.isArray(history.entries)) return [];
  const current = Math.min(history.currentIndex, history.entries.length - 1);
  const out: BackHistoryEntry[] = [];
  for (let index = current - 1; index >= 0 && out.length < limit; index -= 1) {
    const entry = history.entries[index];
    if (!entry || typeof entry.url !== 'string' || !isListable(entry.url)) continue;
    // The same address twice in a row (an SPA pushing its own URL again) is listed once, at the nearer step.
    const previous = out[out.length - 1];
    if (previous && previous.url === entry.url) continue;
    out.push({
      steps: index - current,
      url: entry.url,
      title: typeof entry.title === 'string' ? entry.title.trim() : '',
    });
  }
  return out;
}

/**
 * The WebView's pages, then the trail's older ones it no longer has (all of them when its list is empty). Both are
 * walked together: the WebView also lists pages the trail leaves out (an error page), and those must not hide what
 * comes before them.
 */
export function withTrail(
  native: readonly BackHistoryEntry[],
  trail: readonly TrailPage[],
  limit: number = BACK_HISTORY_LIMIT,
): BackHistoryEntry[] {
  let from = 0;
  for (const entry of native) {
    const meets = trail.findIndex((page, index) => index >= from && isSamePage(page, entry));
    if (meets >= 0) from = meets + 1;
  }
  const older = trail.slice(from).filter((page) => isListable(page.url));
  return [...native, ...older.map((page) => ({ steps: 0, url: page.url, title: page.title.trim() }))].slice(0, limit);
}
