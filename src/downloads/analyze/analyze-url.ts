/**
 * On-device media URL analyzer.
 * Replaces mandatory POST /downloads/analyze for quality selection.
 *
 * One layered pipeline; each layer falls through to the next instead of failing:
 *   safety and transport policy → a ranged GET of the first bytes (any server, any redirect) → what it is, from the
 *   bytes, then the Content-Type, then the extension (`classify-source.ts`) → the download engine's own classifier for
 *   files, HLS and DASH (`engine-analysis.ts`; where there is no engine, the local analysis below).
 * No DRM/encryption bypass.
 */

import type { AnalysisUnsupportedReason, MediaAnalysisResult, MediaAnalysisVariant } from '@/api/types';
import { DownloadEngineError } from '@/downloads/engine/errors';
import {
  fetchAndParseHlsPlaylist,
} from '@/downloads/engine/hls/fetch-playlist';
import { isSafeHttpUrl } from '@/downloads/engine/resource-guard';
import { buildDownloadHeaders } from '@/downloads/engine/download-headers';
import type { MediaRequestContext } from '@/downloads/types/request-context';
import { smoothManifestUrl } from '@/media-detection/parsers/smooth.parser';
import { isSafeMediaUrl } from '@/media-detection/utils';

import { LOCAL_ANALYZE } from './constants';
import { classifySource, mimeForContainer, type SourceClass } from './classify-source';
import { analyzeWithEngine, probeAudioWithEngine } from './engine-analysis';
import {
  applyPrimarySummary,
  contentLengthToEstimatedSize,
  createVariant,
  derivePlatform,
  emptyAnalysis,
  estimateHlsFileSizeBytes,
  extractFilenameFromContentDisposition,
  mapEngineErrorToReason,
  parseContentType,
  parseFileSize,
} from './format';
import {
  inspectSource,
  LocalAnalyzeNetworkError,
  type HttpProbeResult,
} from './probe';
import { findPageMedia } from './page-media';
import { isRefusedStatus, refererAttempts, type RefererAttempt } from './referer-fallback';
import { buildAllowsCleartext, isPlainHttp, secureCounterpart } from './secure-transport';

export type AnalyzeUrlOptions = {
  signal?: AbortSignal;
  /** Optional Referer for page-context media (never persisted). */
  referer?: string | null;
  userAgent?: string | null;
  requestContext?: MediaRequestContext | null;
  /** Tests: whether this build may open plain http (default: asked of the native web module). */
  cleartextAllowed?: boolean;
  /** The page the link came from: the second Referer tried when a link answers 403. */
  pageUrl?: string | null;
};

const answeredWith = new WeakMap<MediaAnalysisResult, MediaRequestContext>();

/**
 * The request a link answered to (a guarded CDN's Referer and Origin, the User-Agent), for the download of what this
 * analysis found. Kept beside the analysis, never in it: it must not reach storage or a log.
 */
export function requestContextOfAnalysis(analysis: MediaAnalysisResult): MediaRequestContext | null {
  return answeredWith.get(analysis) ?? null;
}

const askedForLogin = new WeakSet<MediaAnalysisResult>();

/** True when the link's server answered `401`: it wants a user name and password (#299). */
export function linkAsksForLogin(analysis: MediaAnalysisResult): boolean {
  return askedForLogin.has(analysis);
}

function withRequest(analysis: MediaAnalysisResult, context: MediaRequestContext): MediaAnalysisResult {
  answeredWith.set(analysis, context);
  return analysis;
}

/** What a non-success answer means: the link is refused, gone, or the server is in trouble. null for a success. */
export function reasonForHttpStatus(status: number): AnalysisUnsupportedReason | null {
  if ((status >= 200 && status < 300) || status === 206) {
    return null;
  }
  if (status === 401 || status === 403 || status === 451) {
    return 'ACCESS_DENIED';
  }
  if (status === 404 || status === 410) {
    return 'NOT_FOUND';
  }
  return 'NETWORK_ERROR';
}

async function analyzeHls(
  sourceUrl: string,
  finalUrl: string,
  mimeType: string | null,
  options?: AnalyzeUrlOptions,
): Promise<MediaAnalysisResult> {
  const hlsMime = mimeType ?? 'application/vnd.apple.mpegurl';
  const base = emptyAnalysis(sourceUrl, {
    finalUrl,
    mimeType: hlsMime,
    container: 'hls',
    mediaType: 'stream',
    platform: derivePlatform(finalUrl),
    downloadable: false,
    unsupportedReason: 'UNSUPPORTED_STREAM',
    variants: [],
  });

  try {
    // Prefer engine fetch+parse (same reject rules as transfer).
    const sessionHeaders = buildDownloadHeaders(options?.requestContext);
    const { playlist, finalUrl: playlistUrl } = await fetchAndParseHlsPlaylist(
      finalUrl,
      options?.signal ?? new AbortController().signal,
      sessionHeaders,
    );

    if (playlist.kind === 'master') {
      const drafts: MediaAnalysisVariant[] = [];
      const capped = playlist.variants.slice(0, LOCAL_ANALYZE.maxHlsVariants);
      capped.forEach((variant, index) => {
        if (!isSafeHttpUrl(variant.url)) {
          return;
        }
        drafts.push(
          createVariant({
            sourceUrl: variant.url,
            streamType: 'HLS',
            width: variant.width,
            height: variant.height,
            resolution: variant.resolution,
            bitrate: variant.bandwidth,
            averageBitrate: variant.averageBandwidth,
            codecs: variant.codecs,
            container: 'hls',
            mimeType: hlsMime,
            estimatedFileSize: estimateHlsFileSizeBytes(
              variant.averageBandwidth ?? variant.bandwidth,
              null,
            ),
            frameRate: variant.frameRate,
            downloadable: true,
            unsupportedReason: null,
            originalIndex: index,
          }),
        );
      });

      if (drafts.length === 0) {
        return {
          ...base,
          finalUrl: playlistUrl,
          unsupportedReason: 'UNSUPPORTED_STREAM',
        };
      }

      return applyPrimarySummary(
        {
          ...base,
          finalUrl: playlistUrl,
          unsupportedReason: null,
        },
        drafts,
      );
    }

    // Direct media playlist → single option.
    return applyPrimarySummary(
      {
        ...base,
        finalUrl: playlistUrl,
        unsupportedReason: null,
      },
      [
        createVariant({
          sourceUrl: playlistUrl,
          streamType: 'HLS',
          container: 'hls',
          mimeType: hlsMime,
          downloadable: true,
          unsupportedReason: null,
          originalIndex: 0,
        }),
      ],
    );
  } catch (error) {
    if (error instanceof DownloadEngineError) {
      return {
        ...base,
        unsupportedReason: mapEngineErrorToReason(error.code),
      };
    }
    if (error instanceof LocalAnalyzeNetworkError) {
      return emptyAnalysis(sourceUrl, {
        finalUrl,
        unsupportedReason: 'NETWORK_ERROR',
      });
    }
    return {
      ...base,
      unsupportedReason: 'ANALYSIS_FAILED',
    };
  }
}

/**
 * The engine's reason for a link whose first bytes were just read, and were no playlist or manifest: the server is
 * there, so "unreachable" only means the engine could not read this file as media (a PDF, an archive, a rare video
 * type), and "a stream that cannot be saved" only that it is not a whole video (a picture, a font, subtitles). It is a
 * file, not a dead link. A DASH or Smooth Streaming manifest is the opposite: refused, it is a stream that cannot be
 * saved, never "a file", which would be a page of XML. (A refused .m3u stays a file: it is often a music playlist.)
 */
export function reasonForReadFile(cls: SourceClass['type'], reason: AnalysisUnsupportedReason): AnalysisUnsupportedReason {
  if (cls === 'dash') {
    return reason === 'UNSUPPORTED_FORMAT' || reason === 'NO_MEDIA' || reason === 'ANALYSIS_FAILED' ? 'UNSUPPORTED_STREAM' : reason;
  }
  const isFile = cls === 'unknown' || cls === 'media';
  return isFile && (reason === 'NETWORK_ERROR' || reason === 'UNSUPPORTED_STREAM') ? 'UNSUPPORTED_FORMAT' : reason;
}

/** The analysis of a source that is not a downloadable media file, keeping what is known about it. */
function refusal(
  sourceUrl: string,
  finalUrl: string,
  cls: SourceClass,
  reason: AnalysisUnsupportedReason,
  mimeType: string | null,
  extra: { filename?: string | null; fileSize?: string | null } = {},
): MediaAnalysisResult {
  const media = cls.type === 'media' ? cls : null;
  return emptyAnalysis(sourceUrl, {
    finalUrl,
    title: extra.filename ?? null,
    mimeType,
    container: media?.container ?? 'unknown',
    mediaType: media?.mediaType ?? null,
    fileSize: extra.fileSize ?? null,
    platform: derivePlatform(finalUrl),
    downloadable: false,
    unsupportedReason: reason,
    variants: [],
  });
}

/**
 * The local analysis of a media file: one variant, from what the probe saw. Used where there is no download engine to
 * classify it (the engine, when present, has the last word on every file).
 */
function analyzeLocalFile(
  sourceUrl: string,
  finalUrl: string,
  cls: Extract<SourceClass, { type: 'media' }>,
  probe: HttpProbeResult,
  filename: string | null,
): MediaAnalysisResult {
  const mimeType = cls.mimeType ?? mimeForContainer(cls.container);
  const fileSize =
    probe.totalBytes != null ? String(probe.totalBytes) : parseFileSize(probe.headers.contentLength);
  const estimatedFileSize =
    probe.totalBytes != null ? probe.totalBytes : contentLengthToEstimatedSize(probe.headers.contentLength);
  const variants = [
    createVariant({
      sourceUrl: finalUrl,
      streamType: cls.mediaType === 'audio' ? 'AUDIO' : 'PROGRESSIVE',
      container: cls.container,
      mimeType,
      estimatedFileSize,
      downloadable: true,
      unsupportedReason: null,
      originalIndex: 0,
    }),
  ];
  return applyPrimarySummary(
    {
      title: filename,
      sourceUrl,
      finalUrl,
      thumbnailUrl: null,
      mediaType: cls.mediaType,
      mimeType,
      container: cls.container,
      duration: null,
      width: null,
      height: null,
      resolution: null,
      bitrate: null,
      fps: null,
      fileSize,
      platform: derivePlatform(finalUrl),
      downloadable: true,
      unsupportedReason: null,
      variants: [],
    },
    variants,
  );
}

function originOf(url: string | null): string | null {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

/**
 * Analyze a media URL on-device. Does not create downloads.
 * Returns a MediaAnalysisResult compatible with quality-selection UI.
 */
export async function analyzeMediaUrl(
  rawUrl: string,
  options?: AnalyzeUrlOptions,
): Promise<MediaAnalysisResult> {
  const trimmed = rawUrl.trim();
  if (!trimmed || !isSafeMediaUrl(trimmed) || !isSafeHttpUrl(trimmed)) {
    return emptyAnalysis(trimmed || rawUrl, {
      unsupportedReason: 'INVALID_URL',
    });
  }

  const sourceUrl = trimmed;
  const allowsCleartext = options?.cleartextAllowed ?? buildAllowsCleartext();
  // A build that cannot open plain http reads the link's https address, as the browser does for a page.
  const upgraded = !allowsCleartext && isPlainHttp(sourceUrl) ? secureCounterpart(sourceUrl) : null;
  // A Smooth Streaming presentation (`….ism`) answers with an error page: its manifest is what is read.
  const probeUrl = smoothManifestUrl(upgraded ?? sourceUrl);

  try {
    let probe: HttpProbeResult;
    // What a 403 was lifted by, passed on so the engine (and the download) send the same Referer/Origin.
    let lifted: RefererAttempt | null = null;
    const inspectOptions = {
      referer: options?.referer,
      userAgent: options?.userAgent,
      requestContext: options?.requestContext,
    };
    try {
      probe = await inspectSource(probeUrl, options?.signal, inspectOptions);
      if (isRefusedStatus(probe.status) && !options?.requestContext?.referer) {
        for (const attempt of refererAttempts(probeUrl, options?.pageUrl ?? options?.referer)) {
          if (options?.signal?.aborted) break;
          const retried = await inspectSource(probeUrl, options?.signal, { ...inspectOptions, referer: attempt.referer, origin: attempt.origin }).catch(
            () => null,
          );
          if (retried && !isRefusedStatus(retried.status)) {
            probe = retried;
            lifted = attempt;
            break;
          }
        }
      }
    } catch (error) {
      // No answer over https from a link that was only given over http: there is no secure version of it.
      if (
        upgraded &&
        error instanceof LocalAnalyzeNetworkError &&
        (error.kind === 'unreachable' || error.kind === 'timeout')
      ) {
        return emptyAnalysis(sourceUrl, { unsupportedReason: 'INSECURE_SOURCE' });
      }
      throw error;
    }

    const finalUrl = probe.finalUrl;
    if (!isSafeHttpUrl(finalUrl)) {
      return emptyAnalysis(sourceUrl, {
        unsupportedReason: 'INVALID_URL',
      });
    }
    // A redirect from the secure address back to plain http leaves nothing this build can open.
    if (!allowsCleartext && isPlainHttp(finalUrl)) {
      return emptyAnalysis(sourceUrl, { finalUrl, unsupportedReason: 'INSECURE_SOURCE' });
    }

    const statusReason = reasonForHttpStatus(probe.status);
    if (statusReason) {
      const refused = emptyAnalysis(sourceUrl, {
        finalUrl,
        mimeType: parseContentType(probe.headers.contentType),
        unsupportedReason: statusReason,
      });
      if (probe.status === 401) askedForLogin.add(refused);
      return refused;
    }

    const headerMime = parseContentType(probe.headers.contentType);
    const filename = extractFilenameFromContentDisposition(probe.headers.contentDisposition);
    const fileSize = probe.totalBytes != null ? String(probe.totalBytes) : null;
    const cls = classifySource({
      url: finalUrl,
      contentType: probe.headers.contentType,
      contentDisposition: probe.headers.contentDisposition,
      prefix: probe.prefix,
    });

    if (cls.type === 'page') {
      // The last layer: the page's own video, found from its bytes (or its site's resolver) and verified like a link.
      const page = await findPageMedia({ url: sourceUrl, finalUrl, signal: options?.signal });
      if (page && !page.ok) {
        return refusal(sourceUrl, finalUrl, cls, page.reason, cls.mimeType, { filename });
      }
      if (page) {
        const found = await analyzeWithEngine({
          sourceUrl,
          finalUrl,
          kind: null,
          mimeType: null,
          candidates: page.candidates,
          extraction: page.extraction,
          pageUrl: finalUrl,
          referer: page.referer,
          origin: originOf(page.referer),
          signal: options?.signal,
          userAgent: options?.userAgent,
        });
        if (found?.ok) {
          const analysis = found.analysis;
          return withRequest(
            { ...analysis, title: analysis.title ?? page.title, thumbnailUrl: analysis.thumbnailUrl ?? page.thumbnailUrl },
            found.requestContext,
          );
        }
        if (found && !found.ok && found.reason !== 'NO_MEDIA') {
          return refusal(sourceUrl, finalUrl, cls, page.live && found.reason !== 'ACCESS_DENIED' ? 'LIVE_STREAM' : found.reason, cls.mimeType, { filename });
        }
      }
      return refusal(sourceUrl, finalUrl, cls, 'NO_MEDIA', cls.mimeType, { filename });
    }

    // The engine's classifier decides files, HLS and DASH; a link nothing could name is still put to it, because it
    // reads more of the file than the first bytes seen here.
    const engineInput = {
      sourceUrl,
      finalUrl,
      kind: (cls.type === 'hls' ? 'hls' : cls.type === 'dash' ? 'dash' : cls.type === 'media' ? 'progressive' : null) as
        | 'hls'
        | 'dash'
        | 'progressive'
        | null,
      mimeType: cls.type === 'media' ? (cls.mimeType ?? headerMime) : headerMime,
      container: cls.type === 'media' ? cls.container : null,
      signal: options?.signal,
      userAgent: options?.userAgent,
      requestContext: options?.requestContext,
    };
    // An audio file is the engine's to accept or refuse like any file; the video pipeline below would offer pictures.
    if (cls.type === 'media' && cls.mediaType === 'audio') {
      const audioInput = {
        finalUrl,
        signal: options?.signal,
        userAgent: options?.userAgent,
        requestContext: options?.requestContext,
      };
      let audio = await probeAudioWithEngine({ ...audioInput, referer: lifted?.referer ?? options?.referer, origin: lifted?.origin });
      if (audio && !audio.ok && audio.reason === 'ACCESS_DENIED' && !lifted && !options?.requestContext?.referer) {
        for (const attempt of refererAttempts(finalUrl, options?.pageUrl ?? options?.referer)) {
          const retried = await probeAudioWithEngine({ ...audioInput, referer: attempt.referer, origin: attempt.origin });
          if (retried?.ok) {
            audio = retried;
            break;
          }
        }
      }
      if (audio) {
        if (!audio.ok) {
          return refusal(sourceUrl, finalUrl, cls, reasonForReadFile(cls.type, audio.reason), headerMime, { filename, fileSize });
        }
        const proved = { ...cls, container: audio.container as typeof cls.container, mimeType: mimeForContainer(audio.container as typeof cls.container) ?? cls.mimeType };
        return withRequest(analyzeLocalFile(sourceUrl, finalUrl, proved, probe, filename), audio.requestContext);
      }
    }
    let engine = await analyzeWithEngine({
      ...engineInput,
      referer: lifted?.referer ?? options?.referer,
      origin: lifted?.origin,
    });
    // The engine's own request can be the one the server refuses: the same Referer/Origin retries, once each.
    if (engine && !engine.ok && engine.reason === 'ACCESS_DENIED' && !lifted && !options?.requestContext?.referer) {
      for (const attempt of refererAttempts(finalUrl, options?.pageUrl ?? options?.referer)) {
        const retried = await analyzeWithEngine({ ...engineInput, referer: attempt.referer, origin: attempt.origin });
        if (retried?.ok) {
          engine = retried;
          break;
        }
      }
    }
    if (engine) {
      if (engine.ok) {
        return withRequest(engine.analysis, engine.requestContext);
      }
      return refusal(sourceUrl, finalUrl, cls, reasonForReadFile(cls.type, engine.reason), headerMime, { filename, fileSize });
    }

    // No engine here (older build, tests): the local analysis.
    if (cls.type === 'hls') {
      return analyzeHls(sourceUrl, finalUrl, headerMime, options);
    }
    if (cls.type === 'dash') {
      return refusal(sourceUrl, finalUrl, cls, 'UNSUPPORTED_STREAM', headerMime ?? 'application/dash+xml', { filename });
    }
    if (cls.type === 'media') {
      return analyzeLocalFile(sourceUrl, finalUrl, cls, probe, filename);
    }
    return refusal(sourceUrl, finalUrl, cls, headerMime ? 'UNSUPPORTED_FORMAT' : 'NO_MEDIA', headerMime, {
      filename,
      fileSize,
    });
  } catch (error) {
    if (error instanceof LocalAnalyzeNetworkError) {
      if (error.kind === 'aborted') {
        throw error;
      }
      if (error.kind === 'unsafe') {
        return emptyAnalysis(sourceUrl, {
          unsupportedReason: 'INVALID_URL',
        });
      }
      return emptyAnalysis(sourceUrl, {
        unsupportedReason: 'NETWORK_ERROR',
      });
    }

    if (
      error instanceof Error &&
      (error.name === 'AbortError' || options?.signal?.aborted)
    ) {
      throw error;
    }

    return emptyAnalysis(sourceUrl, {
      unsupportedReason: 'ANALYSIS_FAILED',
    });
  }
}
