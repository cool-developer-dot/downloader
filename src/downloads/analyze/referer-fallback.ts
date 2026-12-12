/**
 * Hotlink protection answers 403 to a request whose Referer/Origin it does not know and 200 to one it does. A pasted
 * link carries none, so before a 403 is reported as "access denied" it is retried with what a browser would have
 * sent: the link's own origin, then the page the link came from.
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

/** The Referer/Origin pairs to try after a 403, in order, without repeats. */
export function refererAttempts(url: string, pageUrl?: string | null): RefererAttempt[] {
  const attempts = [attemptFor(url, false), pageUrl ? attemptFor(pageUrl, true) : null];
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
