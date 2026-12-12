/**
 * A link analysed by the download engine's own classifier — the one the browser's "Video available" offers and every
 * download go through (`verifyDirectCandidates` → the native probe, HLS and DASH planners). Using it here means a
 * pasted link and the same link met on a page can never disagree about what it is or whether it can be saved, and
 * what is offered is what the engine will accept. Where the native engine is missing (tests, older builds) the caller
 * keeps its local analysis.
 */

import type { AnalysisUnsupportedReason, MediaAnalysisContainer, MediaAnalysisResult } from '@/api/types';
import { buildBrowserUserAgent } from '@/browser/constants/user-agent';
import { getV2Engine } from '@/downloads/v2/engine-port';
import type { MediaRequestContext } from '@/downloads/types/request-context';
import {
  defaultDirectVerifierDeps,
  verifyDirectCandidates,
} from '@/media-detection/direct-analyzer/direct-verifier';
import type { DirectMediaCandidate } from '@/media-detection/direct-analyzer/extract-page-media';
import type { DirectSourceKind } from '@/media-detection/direct-analyzer/media-url';
import { buildMediaRequestContextSync } from '@/media-detection/services/request-context.service';

export type EngineAnalysis =
  | { ok: true; analysis: MediaAnalysisResult }
  | { ok: false; reason: AnalysisUnsupportedReason; code: string };

/** What the engine's refusal means to the person who pasted the link. `code` is the verifier's reason code. */
export function reasonForRefusal(code: string): AnalysisUnsupportedReason {
  const upper = code.toUpperCase();
  if (/ENCRYPT|AES|CENC/.test(upper) && !/DRM/.test(upper)) return 'ENCRYPTED_MEDIA';
  if (/DRM|PROTECT|WIDEVINE|PLAYREADY|FAIRPLAY/.test(upper)) return 'DRM_PROTECTED';
  if (/LIVE/.test(upper)) return 'LIVE_STREAM';
  if (/HTTP_404|HTTP_410|EXPIRED|NOT_FOUND/.test(upper)) return 'NOT_FOUND';
  if (/HTTP_401|HTTP_403|AUTH|SESSION|FORBIDDEN/.test(upper)) return 'ACCESS_DENIED';
  if (/HTML|JSON|NOT_MEDIA|NON_VIDEO|INVALID/.test(upper)) return 'NO_MEDIA';
  if (/DASH|MANIFEST|SEGMENT|FRAGMENT|STREAM/.test(upper)) return 'UNSUPPORTED_STREAM';
  if (/UNSUPPORTED|AUDIO|FORMAT|POLICY/.test(upper)) return 'UNSUPPORTED_FORMAT';
  if (/NETWORK|TIMEOUT|PROBE|HTTP_5|HTTP_ERROR|TRANSIENT/.test(upper)) return 'NETWORK_ERROR';
  return 'ANALYSIS_FAILED';
}

export async function analyzeWithEngine(input: {
  sourceUrl: string;
  finalUrl: string;
  /** hls / dash / progressive; null when only the bytes decide. */
  kind: DirectSourceKind | null;
  mimeType: string | null;
  /** The container the bytes proved, when they did: names a file whose URL and Content-Type say nothing. */
  container?: MediaAnalysisContainer | null;
  signal?: AbortSignal;
  referer?: string | null;
  userAgent?: string | null;
  requestContext?: MediaRequestContext | null;
}): Promise<EngineAnalysis | null> {
  const engine = getV2Engine();
  if (!engine) {
    return null;
  }

  const candidate: DirectMediaCandidate = {
    url: input.finalUrl,
    kind: input.kind,
    audioUrl: null,
    evidence: 'direct',
    origin: 'direct_link',
    mimeType: input.mimeType,
    width: null,
    height: null,
    bitrate: null,
    qualityLabel: null,
    durationMs: null,
  };
  // A bare link has no page: the referer is whatever the caller (the player, the browser) supplied, else none.
  const referer = input.requestContext?.referer ?? input.referer ?? null;
  const pageUrl = input.requestContext?.pageUrl ?? referer ?? input.finalUrl;
  const deps = defaultDirectVerifierDeps((request) => engine.probe(request));
  const verification = await verifyDirectCandidates(
    {
      candidates: [candidate],
      pageUrl,
      extraction: null,
      signal: input.signal ?? new AbortController().signal,
      mediaIdentity: `direct:${input.finalUrl}`,
    },
    {
      ...deps,
      buildContext: async ({ mediaUrl }) =>
        input.requestContext ??
        buildMediaRequestContextSync({
          mediaUrl,
          pageUrl: referer,
          referer,
          // A link with no page behind it has no browser User-Agent to carry; the engine's own names an HTTP library,
          // which sites such as Wikimedia refuse outright (403).
          userAgent: input.userAgent ?? buildBrowserUserAgent(),
        }),
    },
  );

  if (!verification.ok) {
    return { ok: false, reason: reasonForRefusal(verification.reason), code: verification.reason };
  }
  const analysis = { ...verification.offer.analysis, sourceUrl: input.sourceUrl, finalUrl: input.finalUrl };
  const proved = input.container;
  if (!proved || input.kind === 'hls' || input.kind === 'dash') {
    return { ok: true, analysis };
  }
  const unnamed = (container: string | null | undefined) => !container || container === 'unknown';
  return {
    ok: true,
    analysis: {
      ...analysis,
      container: unnamed(analysis.container) ? proved : analysis.container,
      variants: analysis.variants?.map((v) => (unnamed(v.container) ? { ...v, container: proved } : v)),
    },
  };
}
