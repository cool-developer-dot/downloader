/**
 * The two decisions behind every page the browser itself opens (address bar, Search, a tile, Retry…). Pure.
 *
 * Both used to end in "nothing happens, and the tab says loading for ever":
 *
 * 1. The page view's `source` only loads when it *changes*. After a search, a tap on a result moves the page on but
 *    not `source`; searching the same words again set `source` to the address it already held, so nothing loaded.
 *    `sourceToLoad` returns an address that is always different from the one held, and still the same page.
 * 2. An address equal to the tab's own was skipped as "already there" — also when that page had failed (Retry did
 *    nothing), when its process had been killed (a blank page), and when the user asked for it again.
 *    `shouldSkipLoad` skips only what really is a duplicate.
 */

/** `https://x` → `HTTPS://x`: the same address for the WebView (schemes ignore case), another value for the prop. */
function withUpperCaseScheme(url: string): string {
  return url.replace(/^https?:/i, (scheme) => scheme.toUpperCase());
}

/** The `source` address that makes the WebView load `target` while its `source` holds `current`. */
export function sourceToLoad(current: string, target: string): string {
  return current === target ? withUpperCaseScheme(target) : target;
}

/** A second request for the same address within this time is the same tap (Go + Enter, a double tap on a tile). */
export const DUPLICATE_LOAD_MS = 700;

export type LoadRequest = {
  /** The tab shows this very document already. */
  sameDocument: boolean;
  /** The tab shows an error (or a block notice) instead of its page. */
  hasError: boolean;
  /** The user asked for it (or the page has to be brought back); false for the browser's own redirects. */
  requested: boolean;
  /** Milliseconds since the browser last started loading this same address in this tab; null when it never did. */
  sinceSameLoadMs: number | null;
};

export function shouldSkipLoad(request: LoadRequest): boolean {
  if (!request.sameDocument || request.hasError) return false;
  // The browser's own redirects (https upgrade, a site's JavaScript setting) keep the old rule: it stops a loop.
  if (!request.requested) return true;
  return request.sinceSameLoadMs != null && request.sinceSameLoadMs < DUPLICATE_LOAD_MS;
}
