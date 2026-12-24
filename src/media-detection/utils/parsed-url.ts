/**
 * Parsed addresses, shared by the detection code that only reads them.
 *
 * On the phone an address is parsed in JavaScript (Expo's `URL`), and one candidate is looked at by some 50 checks
 * that each parsed it — or the page's address — again. A gallery page (Wikimedia Commons: every video in 6 or more
 * qualities) meant 10,000 parses of about 100 addresses: 25 seconds without a reaction on a mid-range phone, so the
 * video that was playing was offered only after it had ended.
 */

/** Enough for the candidates one page keeps, with their page and thumbnail addresses. */
const MAX_CACHED = 512;
/** Longer ones (inline data) are rare and would only fill the memory. */
const MAX_CACHED_LENGTH = 4_096;

/** A parsed address that others read too: it must not be changed, use `new URL()` for that. */
export type ParsedUrl = Readonly<
  Pick<URL, 'hash' | 'host' | 'hostname' | 'href' | 'origin' | 'pathname' | 'port' | 'protocol' | 'search'>
> & {
  readonly searchParams: Pick<URLSearchParams, 'entries' | 'get' | 'getAll' | 'has' | 'keys'>;
};

const cache = new Map<string, ParsedUrl>();

/** `new URL(url)` for reading only; throws for an invalid address just the same. */
export function parseUrl(url: string): ParsedUrl {
  const known = cache.get(url);
  if (known) {
    return known;
  }
  const parsed: ParsedUrl = new URL(url);
  if (url.length <= MAX_CACHED_LENGTH) {
    if (cache.size >= MAX_CACHED) {
      // The oldest one: a page's candidates are looked at together, not one again much later.
      cache.delete(cache.keys().next().value as string);
    }
    cache.set(url, parsed);
  }
  return parsed;
}

/** `new URL(url, base).href`; throws for an invalid address just the same. */
export function resolveHref(url: string, base: string): string {
  return /^https?:\/\//i.test(url) ? parseUrl(url).href : new URL(url, base).href;
}

/** The page was left: none of its addresses are kept (an incognito tab's neither). */
export function forgetParsedUrls(): void {
  cache.clear();
}
