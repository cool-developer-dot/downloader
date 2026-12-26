/**
 * Bounded HTTP probe for on-device media analysis.
 * Validates final URL after redirects; never buffers full media bodies.
 */

import { isSafeHttpUrl } from '@/downloads/engine/resource-guard';
import { readBoundedResponseBody, readBoundedResponseText } from '@/downloads/network/bounded-response-reader';

import {
  logTrafficRequest,
  sanitizeAuditUrl,
} from '@/downloads/engine/audit-diagnostics.service';

import { LOCAL_ANALYZE } from './constants';

export type ProbeHeaders = {
  contentType: string | null;
  contentLength: string | null;
  contentDisposition: string | null;
};

export type HttpProbeResult = {
  finalUrl: string;
  status: number;
  headers: ProbeHeaders;
  /** The first bytes of the body (empty when none were read): what the file really is, whatever its URL or label says. */
  prefix: Uint8Array;
  /** The whole file's length when a Content-Range, or a full 200, states it. */
  totalBytes: number | null;
  /** The server answered the byte range with a 206. */
  honoursRanges: boolean;
};

/** Enough to tell every container, a playlist or a manifest apart; the engine's own probe reads more. */
export const PROBE_PREFIX_BYTES = 8_192;

export class LocalAnalyzeNetworkError extends Error {
  readonly kind: 'timeout' | 'unreachable' | 'http' | 'aborted' | 'unsafe';
  readonly statusCode?: number;

  constructor(kind: LocalAnalyzeNetworkError['kind'], message: string, statusCode?: number) {
    super(message);
    this.name = 'LocalAnalyzeNetworkError';
    this.kind = kind;
    this.statusCode = statusCode;
  }
}

function readHeaders(headers: Headers): ProbeHeaders {
  return {
    contentType: headers.get('content-type'),
    contentLength: headers.get('content-length'),
    contentDisposition: headers.get('content-disposition'),
  };
}

function mergeSignals(
  external: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) {
      controller.abort();
    } else {
      external.addEventListener('abort', onExternalAbort);
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (external) {
        external.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function buildRequestHeaders(
  extra?: {
    referer?: string | null;
    origin?: string | null;
    userAgent?: string | null;
    requestContext?: import('@/downloads/types/request-context').MediaRequestContext | null;
  },
  overrides?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: '*/*',
    ...overrides,
  };
  const referer =
    extra?.requestContext?.referer?.trim() || extra?.referer?.trim() || null;
  if (referer && isSafeHttpUrl(referer)) {
    headers.Referer = referer;
  }
  const origin = extra?.origin?.trim();
  if (origin && isSafeHttpUrl(origin)) {
    headers.Origin = origin;
  }
  const userAgent =
    extra?.requestContext?.userAgent?.trim() || extra?.userAgent?.trim() || null;
  if (userAgent) {
    headers['User-Agent'] = userAgent.slice(0, 512);
  }
  if (extra?.requestContext?.headers?.Cookie && !headers.Cookie) {
    headers.Cookie = extra.requestContext.headers.Cookie;
  }
  return headers;
}

function networkFailure(error: unknown, combined: AbortSignal, external?: AbortSignal): LocalAnalyzeNetworkError {
  if (combined.aborted) {
    return new LocalAnalyzeNetworkError(external?.aborted ? 'aborted' : 'timeout', 'Analysis request timed out');
  }
  return new LocalAnalyzeNetworkError('unreachable', error instanceof Error ? error.message : 'Network unreachable');
}

function totalBytesOf(response: Response): number | null {
  const range = /\/(\d+)\s*$/.exec(response.headers.get('content-range') ?? '');
  if (range) {
    return Number(range[1]);
  }
  const length = Number(response.headers.get('content-length'));
  return response.status === 200 && Number.isFinite(length) && length > 0 ? length : null;
}

/**
 * Reads the first bytes of a link with a ranged GET, following redirects, and validates the final URL.
 *
 * A GET answers where a HEAD often does not (a pre-signed link is signed for GET, so its HEAD is a 403; some servers
 * answer HEAD with 405 or a different type), and its first bytes are what proves what the file is. A server that
 * ignores the range is read only up to the prefix and then cut off. A 416, or a server that rejects the range, is
 * retried without it; a connection that fails is retried once.
 */
export async function inspectSource(
  url: string,
  signal?: AbortSignal,
  options?: {
    referer?: string | null;
    origin?: string | null;
    userAgent?: string | null;
    requestContext?: import('@/downloads/types/request-context').MediaRequestContext | null;
  },
): Promise<HttpProbeResult> {
  if (!isSafeHttpUrl(url)) {
    throw new LocalAnalyzeNetworkError('unsafe', 'URL failed security checks');
  }

  const get = async (withRange: boolean): Promise<{ response: Response; prefix: Uint8Array; combined: AbortSignal }> => {
    const { signal: combined, cleanup } = mergeSignals(signal, LOCAL_ANALYZE.timeoutMs);
    try {
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          signal: combined,
          headers: buildRequestHeaders(options, withRange ? { Range: `bytes=0-${PROBE_PREFIX_BYTES - 1}` } : undefined),
        });
      } catch (error) {
        throw networkFailure(error, combined, signal);
      }
      let prefix: Uint8Array = new Uint8Array(0);
      if (response.status >= 200 && response.status < 300) {
        try {
          prefix = (await readBoundedResponseBody(response, PROBE_PREFIX_BYTES, combined)).bytes;
        } catch (error) {
          if (combined.aborted) {
            throw networkFailure(error, combined, signal);
          }
          // A body that cannot be read leaves the headers to decide.
        }
      } else {
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
      }
      return { response, prefix, combined };
    } finally {
      cleanup();
    }
  };

  const attempt = async (withRange: boolean) => {
    try {
      return await get(withRange);
    } catch (error) {
      if (error instanceof LocalAnalyzeNetworkError && (error.kind === 'timeout' || error.kind === 'unreachable') && !signal?.aborted) {
        return get(withRange);
      }
      throw error;
    }
  };

  let { response, prefix } = await attempt(true);
  if (response.status === 416 || response.status === 400 || response.status === 405 || response.status === 501) {
    ({ response, prefix } = await attempt(false));
  }

  const finalUrl = response.url || url;
  if (!isSafeHttpUrl(finalUrl)) {
    throw new LocalAnalyzeNetworkError('unsafe', 'Redirect target failed security checks');
  }

  const sanitized = sanitizeAuditUrl(finalUrl);
  logTrafficRequest({
    trafficClass: 'metadata_probe',
    method: 'GET',
    host: sanitized.host,
    pathPattern: sanitized.pathPattern,
    requestedRange: `bytes=0-${PROBE_PREFIX_BYTES - 1}`,
    responseStatus: response.status,
    contentType: response.headers.get('content-type')?.split(';')[0] ?? null,
    contentLength: Number(response.headers.get('content-length')) || null,
    bytesActuallyConsumed: prefix.byteLength,
  });

  return {
    finalUrl,
    status: response.status,
    headers: readHeaders(response.headers),
    prefix,
    totalBytes: totalBytesOf(response),
    honoursRanges: response.status === 206,
  };
}

export async function fetchBoundedText(
  url: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ finalUrl: string; status: number; text: string; headers: ProbeHeaders }> {
  if (!isSafeHttpUrl(url)) {
    throw new LocalAnalyzeNetworkError('unsafe', 'URL failed security checks');
  }

  const { signal: combined, cleanup } = mergeSignals(
    signal,
    LOCAL_ANALYZE.timeoutMs,
  );

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: combined,
        headers: {
          Accept:
            'application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*',
        },
      });
    } catch (error) {
      if (combined.aborted) {
        throw new LocalAnalyzeNetworkError(
          signal?.aborted ? 'aborted' : 'timeout',
          'Analysis request timed out',
        );
      }
      throw new LocalAnalyzeNetworkError(
        'unreachable',
        error instanceof Error ? error.message : 'Network unreachable',
      );
    }

    const finalUrl = response.url || url;
    if (!isSafeHttpUrl(finalUrl)) {
      throw new LocalAnalyzeNetworkError(
        'unsafe',
        'Redirect target failed security checks',
      );
    }

    const contentLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      throw new LocalAnalyzeNetworkError(
        'http',
        'Response exceeds the supported analysis size',
        response.status,
      );
    }

    const { text, bytesConsumed, abortedAtByteLimit } = await readBoundedResponseText(
      response,
      maxBytes,
      combined,
    );
    const sanitized = sanitizeAuditUrl(finalUrl);
    logTrafficRequest({
      trafficClass: 'metadata_probe',
      method: 'GET',
      host: sanitized.host,
      pathPattern: sanitized.pathPattern,
      responseStatus: response.status,
      contentType: response.headers.get('content-type')?.split(';')[0] ?? null,
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      bytesActuallyConsumed: bytesConsumed,
    });
    if (abortedAtByteLimit || bytesConsumed > maxBytes) {
      throw new LocalAnalyzeNetworkError(
        'http',
        'Response exceeds the supported analysis size',
        response.status,
      );
    }

    return {
      finalUrl,
      status: response.status,
      text,
      headers: readHeaders(response.headers),
    };
  } finally {
    cleanup();
  }
}
