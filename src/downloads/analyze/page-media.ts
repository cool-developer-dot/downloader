/**
 * The last layer of the pipeline: a link that answered with a web page. The page's own video is found from its
 * bytes (og:video, twitter player, JSON-LD, embedded player config, inline manifests, `<video>`: the same generic
 * extraction the Browser's paste path uses) and handed back to the caller, which puts it to the engine's verified
 * probe like any other link. A site whose page carries no video URL at all has a resolver (`./page-resolvers`).
 */

import type { AnalysisUnsupportedReason } from '@/api/types';
import { buildBrowserUserAgent } from '@/browser/constants/user-agent';
import { isSafeHttpUrl } from '@/downloads/engine/resource-guard';
import { readBoundedResponseText } from '@/downloads/network/bounded-response-reader';
import {
  extractPageMedia,
  type DirectMediaCandidate,
  type PageMediaExtraction,
} from '@/media-detection/direct-analyzer/extract-page-media';

import { resolverFor } from './page-resolvers';

const PAGE_MAX_BYTES = 3 * 1024 * 1024;
const JSON_MAX_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

export type PageMedia =
  | {
      ok: true;
      title: string | null;
      thumbnailUrl: string | null;
      durationMs: number | null;
      live: boolean;
      protectedContent: boolean;
      candidates: DirectMediaCandidate[];
      referer: string | null;
      extraction: PageMediaExtraction | null;
    }
  | { ok: false; reason: AnalysisUnsupportedReason };

function timeoutSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

const BROWSER_HEADERS = () => ({ 'User-Agent': buildBrowserUserAgent(), 'Accept-Language': 'en-US,en;q=0.9' });

async function fetchText(url: string, signal?: AbortSignal, referer?: string | null): Promise<{ text: string; finalUrl: string } | null> {
  if (!isSafeHttpUrl(url)) return null;
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: timeoutSignal(signal),
      headers: { ...BROWSER_HEADERS(), Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', ...(referer ? { Referer: referer } : {}) },
    });
    if (!response.ok) return null;
    const { text } = await readBoundedResponseText(response, PAGE_MAX_BYTES, signal);
    return { text, finalUrl: response.url || url };
  } catch {
    return null;
  }
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown | null> {
  if (!isSafeHttpUrl(url)) return null;
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: timeoutSignal(signal),
      headers: { ...BROWSER_HEADERS(), Accept: 'application/json,*/*;q=0.8' },
    });
    const { text } = await readBoundedResponseText(response, JSON_MAX_BYTES, signal);
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Only the site's own resolver (no generic page read): what the Browser's paste path adds to its own extraction. */
export async function resolveSitePage(input: { url: string; finalUrl: string; signal?: AbortSignal }): Promise<PageMedia | null> {
  let page: URL;
  let asked: URL;
  try {
    page = new URL(input.finalUrl);
    asked = new URL(input.url);
  } catch {
    return null;
  }
  const resolver = resolverFor(page) ?? resolverFor(asked);
  const resolved = resolver ? await resolver.resolve({ url: page, signal: input.signal, fetchJson }) : null;
  if (!resolved) return null;
  return resolved.ok ? { ...resolved, protectedContent: false, extraction: null } : { ok: false, reason: resolved.reason };
}

/** The page's own video, or null when the page names none (the Browser's WebView is then the only reader left). */
export async function findPageMedia(input: { url: string; finalUrl: string; signal?: AbortSignal }): Promise<PageMedia | null> {
  let page: URL;
  try {
    page = new URL(input.finalUrl);
  } catch {
    return null;
  }

  const resolver = resolverFor(page) ?? resolverFor(new URL(input.url));
  if (resolver) {
    const resolved = await resolver.resolve({ url: page, signal: input.signal, fetchJson });
    if (resolved) {
      return resolved.ok
        ? { ...resolved, protectedContent: false, extraction: null }
        : { ok: false, reason: resolved.reason };
    }
  }

  const first = await fetchText(input.finalUrl, input.signal);
  if (!first) return null;
  let extraction = extractPageMedia({ html: first.text, pageUrl: first.finalUrl, requestedUrl: input.url });
  let pageUrl = first.finalUrl;

  // A declared embedded player (one level): its page carries the player's configuration.
  if (extraction.candidates.length === 0 && extraction.playerPageUrls.length > 0) {
    const player = await fetchText(extraction.playerPageUrls[0]!, input.signal, first.finalUrl);
    if (player) {
      const inner = extractPageMedia({ html: player.text, pageUrl: player.finalUrl, requestedUrl: input.url });
      if (inner.candidates.length > 0) {
        extraction = { ...inner, title: inner.title ?? extraction.title, thumbnailUrl: inner.thumbnailUrl ?? extraction.thumbnailUrl };
        pageUrl = player.finalUrl;
      }
    }
  }
  if (extraction.candidates.length === 0) {
    return extraction.live ? { ok: false, reason: 'LIVE_STREAM' } : null;
  }
  return {
    ok: true,
    title: extraction.title,
    thumbnailUrl: extraction.thumbnailUrl,
    durationMs: extraction.durationMs,
    live: extraction.live,
    protectedContent: extraction.protected,
    candidates: extraction.candidates,
    referer: pageUrl,
    extraction,
  };
}
