/**
 * Hotlink protection answers 403 to a request whose Referer/Origin it does not know and 200 to one it does. A pasted
 * link carries none, so before a 403 is reported as "access denied" it is retried with what a browser would have
 * sent: the link's own origin, then the page the link came from, then (a file on a shared CDN host named after a
 * company) that company's site.
 */

export type RefererAttempt = { referer: string; origin: string };

function attemptFor(raw: string, asPage: boolean): RefererAttempt | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return { referer: asPage ? url.toString().split('#')[0]! : `${url.origin}/`, origin: url.origin };
  } catch {
    return null;
  }
}

/**
 * Shared CDN hosts that serve many companies' files under a name made from the company's (`bitmovin-a.akamaihd.net`,
 * `brand.akamaized.net`, `brand-vh.akamaihd.net`; CloudFront's names are random, so it is not one). Their hotlink rule is usually "the company's own site": the files
 * play only from pages on it.
 */
const SHARED_CDN_HOST = /\.(akamaihd\.net|akamaized\.net|edgesuite\.net|edgekey\.net|b-cdn\.net|llnwd\.net|azureedge\.net|fastly\.net)$/i;

/** The company site a shared-CDN host is named after, as https Referer/Origin pairs (`brand.com`, then `www.brand.com`). */
export function brandSiteAttempts(url: string): RefererAttempt[] {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return [];
  }
  if (!SHARED_CDN_HOST.test(host)) return [];
  const label = host.split('.')[0] ?? '';
  // `bitmovin-a`, `brand-vh`, `brand-i`, `brand2`: the company name without the CDN's own suffixes.
  const brand = label.replace(/-(a|i|f|vh|lh|hls|hds|dash|vod|cdn|media|video|static|s)$/, '').replace(/\d+$/, '');
  if (!/^[a-z][a-z0-9-]{2,30}[a-z0-9]$/.test(brand) || /^(cdn|media|video|static|assets|content)$/.test(brand)) return [];
  return [`https://${brand}.com`, `https://www.${brand}.com`].map((origin) => ({ referer: `${origin}/`, origin }));
}

/** The Referer/Origin pairs to try after a 403, in order, without repeats. */
export function refererAttempts(url: string, pageUrl?: string | null): RefererAttempt[] {
  const attempts = [attemptFor(url, false), pageUrl ? attemptFor(pageUrl, true) : null, ...brandSiteAttempts(url)];
  const seen = new Set<string>();
  const result: RefererAttempt[] = [];
  for (const attempt of attempts) {
    if (!attempt || seen.has(attempt.referer)) continue;
    seen.add(attempt.referer);
    result.push(attempt);
  }
  return result;
}

export function isRefusedStatus(status: number): boolean {
  return status === 401 || status === 403;
}
