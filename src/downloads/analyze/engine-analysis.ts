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
import { toV2RequestContext } from '@/downloads/v2/enqueue-request';
import type { MediaRequestContext } from '@/downloads/types/request-context';
import {
  defaultDirectVerifierDeps,
  verifyDirectCandidates,
} from '@/media-detection/direct-analyzer/direct-verifier';
import type { DirectMediaCandidate, PageMediaExtraction } from '@/media-detection/direct-analyzer/extract-page-media';
import type { DirectSourceKind } from '@/media-detection/direct-analyzer/media-url';
import { buildMediaRequestContextSync } from '@/media-detection/services/request-context.service';

export type EngineAnalysis =
  /** `requestContext`: the request the link answered to (its Referer, Origin, User-Agent) — the download sends the same. */
  | { ok: true; analysis: MediaAnalysisResult; requestContext: MediaRequestContext }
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

export type EngineAudioProbe =
  | { ok: true; container: string; contentType: string | null; sizeBytes: number | null; requestContext: MediaRequestContext }
  | { ok: false; reason: AnalysisUnsupportedReason; code: string };

/**
 * A link the bytes say is an audio file, asked of the engine's own classifier: it must agree it is a file it can save
 * (the video pipeline above offers pictures, and would take a song for a page's artwork). Null where there is no
 * engine (tests, older builds): the caller keeps its local analysis.
 */
export async function probeAudioWithEngine(input: {
  finalUrl: string;
  signal?: AbortSignal;
  referer?: string | null;
  origin?: string | null;
  userAgent?: string | null;
  requestContext?: MediaRequestContext | null;
}): Promise<EngineAudioProbe | null> {
  const engine = getV2Engine();
  if (!engine) {
    return null;
  }
  const referer = input.requestContext?.referer ?? input.referer ?? null;
  const context =
    input.requestContext ??
    buildMediaRequestContextSync({
      mediaUrl: input.finalUrl,
      pageUrl: referer,
      referer,
      userAgent: input.userAgent ?? buildBrowserUserAgent(),
    });
  const request = toV2RequestContext(context, referer);
  const result = await engine.probe({
    url: input.finalUrl,
    kind: 'progressive',
    request: input.origin ? { ...request, origin: input.origin } : request,
  });
  if (!result.ok) {
    return { ok: false, reason: reasonForRefusal(result.reason), code: result.reason };
  }
  // A video file under an audio name (or the reverse) is not what the bytes said: the caller falls back to refusing.
  if (result.kind !== 'progressive' || !AUDIO_FILE_CONTAINERS.has(result.container)) {
    return { ok: false, reason: 'UNSUPPORTED_FORMAT', code: 'NOT_AN_AUDIO_FILE' };
  }
  return {
    ok: true,
    container: result.container,
    contentType: result.contentType ?? null,
    sizeBytes: result.sizeBytes ?? null,
    requestContext: input.origin ? { ...context, headers: { ...context.headers, Origin: input.origin } } : context,
  };
}

const AUDIO_FILE_CONTAINERS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wav']);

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
  /** Sent as Origin beside the Referer (a hotlink-protected CDN checks both). */
  origin?: string | null;
  /** A page's own videos (best evidence first) in place of the one link; each is verified by the same probe. */
  candidates?: DirectMediaCandidate[];
  extraction?: PageMediaExtraction | null;
  pageUrl?: string | null;
  userAgent?: string | null;
  requestContext?: MediaRequestContext | null;
}): Promise<EngineAnalysis | null> {
  const engine = getV2Engine();
  if (!engine) {
    return null;
  }

  const single: DirectMediaCandidate = {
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
  const pageUrl = input.requestContext?.pageUrl ?? input.pageUrl ?? referer ?? input.finalUrl;
  const candidates = input.candidates && input.candidates.length > 0 ? input.candidates : [single];
  const deps = defaultDirectVerifierDeps((request) => engine.probe(request));
  const verification = await verifyDirectCandidates(
    {
      candidates,
      pageUrl,
      extraction: input.extraction ?? null,
      signal: input.signal ?? new AbortController().signal,
      mediaIdentity: `direct:${input.finalUrl}`,
    },
    {
      ...deps,
      buildContext: async ({ mediaUrl }) => {
        const context =
          input.requestContext ??
          buildMediaRequestContextSync({
            mediaUrl,
            pageUrl: referer,
            referer,
            // A link with no page behind it has no browser User-Agent to carry; the engine's own names an HTTP library,
            // which sites such as Wikimedia refuse outright (403).
            userAgent: input.userAgent ?? buildBrowserUserAgent(),
          });
        return input.origin ? { ...context, headers: { ...context.headers, Origin: input.origin } } : context;
      },
    },
  );

  if (!verification.ok) {
    return { ok: false, reason: reasonForRefusal(verification.reason), code: verification.reason };
  }
  const { requestContext } = verification.offer;
  const analysis = { ...verification.offer.analysis, sourceUrl: input.sourceUrl, finalUrl: input.finalUrl };
  const proved = input.container;
  if (!proved || input.kind === 'hls' || input.kind === 'dash') {
    return { ok: true, analysis, requestContext };
  }
  const unnamed = (container: string | null | undefined) => !container || container === 'unknown';
  return {
    ok: true,
    requestContext,
    analysis: {
      ...analysis,
      container: unnamed(analysis.container) ? proved : analysis.container,
      variants: analysis.variants?.map((v) => (unnamed(v.container) ? { ...v, container: proved } : v)),
    },
  };
}
