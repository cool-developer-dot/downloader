/**
 * #44 — the pages each tab went through, kept by the browser itself. The WebView's own back list stays the first
 * choice (it is exactly what Back walks), but it is gone whenever a tab's page was unloaded: a sleeping tab, a tab
 * reopened after it was closed, more than two tabs in use, a page process Android killed, the app started again. Back
 * then jumped to the start page and a long press on it said there was nothing. This list takes over in those cases.
 * Pure; `tab-trail.service.ts` keeps and saves it.
 */

export type TrailPage = { url: string; title: string };

/** As many as the long-press list shows, and the page in front. */
export const MAX_TRAIL_PAGES = 21;

function withoutHash(url: string): string {
  const hash = url.indexOf('#');
  return hash < 0 ? url : url.slice(0, hash);
}

export function isTrailPage(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** The same page: also when the site corrected only the capitals of its address once loaded (Wikipedia does). */
export function isSamePage(a: TrailPage, b: TrailPage): boolean {
  const from = withoutHash(a.url);
  const to = withoutHash(b.url);
  if (from === to) return true;
  return from.toLowerCase() === to.toLowerCase() && (!a.title || !b.title || a.title === b.title);
}

/** The tab shows `page` now. Going back one page shortens the trail instead of growing it. */
export function recordTrailPage(trail: readonly TrailPage[], page: TrailPage): readonly TrailPage[] {
  if (!isTrailPage(page.url)) return trail;
  const last = trail[trail.length - 1];
  if (last && isSamePage(last, page)) {
    const title = page.title || last.title;
    if (last.url === page.url && last.title === title) return trail;
    return [...trail.slice(0, -1), { url: page.url, title }];
  }
  const previous = trail[trail.length - 2];
  if (previous && withoutHash(previous.url) === withoutHash(page.url)) {
    return trail.slice(0, -1);
  }
  return [...trail, page].slice(-MAX_TRAIL_PAGES);
}

/** The pages before the one in front (`currentUrl`; the start page counts as after all of them), newest first. */
export function earlierTrailPages(trail: readonly TrailPage[], currentUrl: string): TrailPage[] {
  const last = trail[trail.length - 1];
  const onLast = last != null && withoutHash(last.url) === withoutHash(currentUrl);
  return (onLast ? trail.slice(0, -1) : [...trail]).reverse();
}

/** The user went back to `url` (several pages at once): what came after it is gone. */
export function trimTrailTo(trail: readonly TrailPage[], url: string): readonly TrailPage[] {
  for (let index = trail.length - 1; index >= 0; index -= 1) {
    if (withoutHash(trail[index]!.url) === withoutHash(url)) return trail.slice(0, index + 1);
  }
  return trail;
}

export type SavedTrails = { version: 1; tabs: Record<string, TrailPage[]> };

/** A longer address (page data packed into the link) is left out of the saved list. */
const MAX_SAVED_URL = 2048;
const MAX_SAVED_TITLE = 160;

/** What to write: the tabs `keep` allows, without tabs that have nothing behind them. Null = nothing to save. */
export function trailsToSave(trails: ReadonlyMap<string, readonly TrailPage[]>, keep: (tabId: string) => boolean): SavedTrails | null {
  const tabs: Record<string, TrailPage[]> = {};
  for (const [tabId, trail] of trails) {
    if (!keep(tabId)) continue;
    const pages = trail
      .filter((page) => page.url.length <= MAX_SAVED_URL)
      .map((page) => ({ url: page.url, title: page.title.slice(0, MAX_SAVED_TITLE) }));
    if (pages.length > 1) tabs[tabId] = pages;
  }
  return Object.keys(tabs).length > 0 ? { version: 1, tabs } : null;
}

/** Reads what was saved; anything that is not a list of web pages is ignored. */
export function trailsFromSave(raw: unknown): Map<string, readonly TrailPage[]> {
  const trails = new Map<string, readonly TrailPage[]>();
  const tabs = (raw as Partial<SavedTrails> | null | undefined)?.tabs;
  if (tabs == null || typeof tabs !== 'object') return trails;
  for (const [tabId, saved] of Object.entries(tabs)) {
    if (!Array.isArray(saved)) continue;
    const pages = saved
      .filter((page): page is TrailPage => page != null && typeof page.url === 'string' && isTrailPage(page.url))
      .map((page) => ({ url: page.url, title: typeof page.title === 'string' ? page.title : '' }))
      .slice(-MAX_TRAIL_PAGES);
    if (pages.length > 0) trails.set(tabId, pages);
  }
  return trails;
}
