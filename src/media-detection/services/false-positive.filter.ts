import { REJECT_MIME_EXACT, REJECT_MIME_PREFIXES } from '../constants';
import { isWeakMediaExtension, parseExtensionFromUrl } from '../parsers/extension.parser';
import { isSmoothFragmentUrl, isSmoothManifestUrl } from '../parsers/smooth.parser';
import {
  isLikelySocialProfileAsset,
  isLikelySocialThumbnail,
  isVideoFileInThumbnailFolder,
} from '../platform/cdn-hosts';
import { isLikelyTikTokProgressiveMediaUrl } from '../social/tiktok-media-resource';
import { parseUrl } from '../utils/parsed-url';

const ANALYTICS_HOST_HINTS = [
  'google-analytics',
  'googletagmanager',
  'doubleclick',
  'facebook.com/tr',
  'analytics',
  'scorecardresearch',
  'hotjar',
  'segment.io',
  'mixpanel',
  'sentry.io',
];

const NON_MEDIA_PATH_EXTS = new Set([
  'js',
  'css',
  'map',
  'json',
  'html',
  'htm',
  'xml',
  'svg',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'woff',
  'woff2',
  'ttf',
  'eot',
  'vtt',
  'srt',
  'ass',
  'ssa',
]);

/** HLS/DASH segment path heuristics — never surface as standalone videos. */
const SEGMENT_PATH_RE =
  /(?:^|\/)(?:seg(?:ment)?s?|chunk|frag(?:ment)?|media[_-]?\d+|index\d*)(?:[_-]|\.|\/|$)/i;

const SEGMENT_QUERY_RE = /(?:[?&](?:seg(?:ment)?|chunk|frag|byterange)=)/i;

export type FalsePositiveReason =
  | 'blocked_mime'
  | 'non_media_extension'
  | 'analytics'
  | 'hls_segment'
  | 'weak_extension_alone'
  | 'keyword_only'
  | 'subtitle'
  | 'blob_scheme'
  | null;

/**
 * Reject obvious non-media / noisy candidates before pipeline ingest.
 */
export function classifyFalsePositive(input: {
  url: string;
  mimeType?: string | null;
  /** When true, weak .ts is allowed (parent HLS context). */
  allowWeakExtension?: boolean;
  confidenceHint?: number;
  /** A `.ts` file the user opened (see `isUserRequestedTransportStream`): not a segment, whatever its name. */
  transportStreamFile?: boolean;
  /** A link the user pasted or shared: its path (`/preview/`, `/thumb/`) says nothing about what it is, the bytes do. */
  userRequested?: boolean;
}): FalsePositiveReason {
  const { url, mimeType, allowWeakExtension, confidenceHint, transportStreamFile, userRequested } = input;
  const lower = url.trim().toLowerCase();

  if (lower.startsWith('blob:')) {
    return 'blob_scheme';
  }

  if (mimeType) {
    const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (
      (REJECT_MIME_PREFIXES as readonly string[]).some((p) =>
        base.startsWith(p),
      )
    ) {
      // application/dash+xml and HLS mimes are not in reject list.
      if (
        base !== 'application/dash+xml' &&
        !base.includes('mpegurl') &&
        !(base.startsWith('video/') || base.startsWith('audio/')) &&
        // A manifest is XML: servers send one as `text/xml` as often as under its own type.
        !(base === 'text/xml' && (isSmoothManifestUrl(url) || parseExtensionFromUrl(url) === 'mpd'))
      ) {
        return 'blocked_mime';
      }
    }
    if (base === 'text/vtt' || base === 'application/x-subrip') {
      return 'subtitle';
    }
    // Octet-stream is incomplete metadata, not proof of a false positive.
    // Observation/correlation gates still apply and bytes must verify before offer.
  }

  const ext = parseExtensionFromUrl(url);
  if (ext && NON_MEDIA_PATH_EXTS.has(ext)) {
    return 'non_media_extension';
  }

  if (ext === 'vtt' || ext === 'srt' || ext === 'ass' || ext === 'ssa') {
    return 'subtitle';
  }

  if (isLikelyAnalyticsUrl(url)) {
    return 'analytics';
  }

  if (!userRequested && isLikelySocialThumbnail(url) && !isVideoFileInThumbnailFolder(url)) {
    return 'non_media_extension';
  }

  if (!userRequested && isLikelySocialProfileAsset(url)) {
    return 'non_media_extension';
  }

  if (!transportStreamFile && isLikelyMediaSegment(url, ext)) {
    return 'hls_segment';
  }

  if (isWeakMediaExtension(ext) && !allowWeakExtension && !transportStreamFile && !mimeType) {
    return 'weak_extension_alone';
  }

  if (
    typeof confidenceHint === 'number' &&
    confidenceHint <= 0.3 &&
    !ext &&
    !mimeType
  ) {
    return 'keyword_only';
  }

  return null;
}

export function isFalsePositive(input: {
  url: string;
  mimeType?: string | null;
  allowWeakExtension?: boolean;
  confidenceHint?: number;
  transportStreamFile?: boolean;
  userRequested?: boolean;
}): boolean {
  return classifyFalsePositive(input) != null;
}

/**
 * A `.ts` file the user opened — a WebView download, or a pasted or shared link that is the file itself. Players fetch
 * HLS segments, they never download them, so its name (`12.ts`, `/seg/…`) says nothing: the engine classifies it from
 * its bytes like any progressive file (audio only, scrambled and endless live streams are refused there).
 */
export function isUserRequestedTransportStream(media: {
  url: string;
  extension?: string | null;
  mimeType?: string | null;
  userRequested?: boolean;
}): boolean {
  if (media.userRequested !== true) {
    return false;
  }
  const type = media.mimeType?.split(';')[0]?.trim().toLowerCase();
  return type === 'video/mp2t' || (media.extension ?? parseExtensionFromUrl(media.url)) === 'ts';
}

export function isLikelyMediaSegment(
  url: string,
  extension?: string | null,
): boolean {
  if (isSmoothFragmentUrl(url)) {
    return true;
  }
  if (isSmoothManifestUrl(url)) {
    return false; // whatever folders it is in
  }
  const ext = extension ?? parseExtensionFromUrl(url);
  try {
    const last = parseUrl(url).pathname.split('/').pop() ?? '';
    if (/^(?:init|isinit)[-_.]?\d*\.(?:mp4|m4s|cmfv)$/i.test(last)) {
      return true;
    }
  } catch {
    // ignore
  }
  if (/(?:^|\/)(?:init|isinit)(?:[_./-]|$)/i.test(url) && (ext === 'mp4' || ext === 'm4s' || ext === 'cmfv' || ext == null)) {
    return true;
  }
  if (ext !== 'ts' && ext !== 'm2ts' && ext !== 'm4s' && ext !== 'cmfv') {
    // Path still may look like a segment without classic ext.
    if (!SEGMENT_PATH_RE.test(url) && !SEGMENT_QUERY_RE.test(url)) {
      return false;
    }
    // Only treat as segment noise when extension is weak/streaming fragment.
    return ext === 'ts' || ext === 'm2ts' || ext === 'm4s' || ext == null;
  }

  // Standalone .ts with segment-like path → segment.
  if (SEGMENT_PATH_RE.test(url) || SEGMENT_QUERY_RE.test(url)) {
    return true;
  }

  // Numeric-only filename like 12.ts / segment0001.ts
  try {
    const last = new URL(url).pathname.split('/').pop() ?? '';
    if (/^(?:seg(?:ment)?|chunk|frag)?[\d_-]+\.(?:ts|m2ts|m4s)$/i.test(last)) {
      return true;
    }
  } catch {
    // ignore
  }

  // Bare .ts without corroborating MIME is treated as segment noise by weak filter.
  return false;
}

function isLikelyAnalyticsUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return ANALYTICS_HOST_HINTS.some((hint) => lower.includes(hint));
}
