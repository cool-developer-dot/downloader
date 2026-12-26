import type { AnalysisUnsupportedReason } from '@/api/types';
import type { DirectMediaCandidate } from '@/media-detection/direct-analyzer/extract-page-media';

export type PageResolution =
  | {
      ok: true;
      title: string | null;
      thumbnailUrl: string | null;
      durationMs: number | null;
      live: boolean;
      candidates: DirectMediaCandidate[];
      /** What the site's CDN expects as Referer/Origin when the files are fetched. */
      referer: string | null;
    }
  | { ok: false; reason: AnalysisUnsupportedReason };

export type PageResolverContext = {
  url: URL;
  signal?: AbortSignal;
  /** GET a JSON document with browser-like headers; null when it is not JSON or the request failed. */
  fetchJson: (url: string, signal?: AbortSignal) => Promise<unknown | null>;
};

/**
 * A site whose pages name their video through a public API instead of in the HTML (a single-page app). The generic
 * page extraction runs for every other page; add a resolver here only for a site it provably cannot read.
 */
export type PageResolver = {
  id: string;
  matches: (url: URL) => boolean;
  resolve: (context: PageResolverContext) => Promise<PageResolution | null>;
};
