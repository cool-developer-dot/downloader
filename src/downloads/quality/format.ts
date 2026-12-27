/**
 * Display helpers for quality selection — omit unknown values.
 * Hierarchy: label → type/bitrate → codec/size
 */

import { translate } from '@/localization/translate';
import type { TranslationKey } from '@/localization/types';
import { isSmoothManifestUrl } from '@/media-detection/parsers/smooth.parser';
import { formatDuration, formatFileSize } from '@/media-detection/utils';

import type { AnalysisUnsupportedReason } from '../../api/types';

import type { AnalyzedMediaSelection, DownloadQualityOption, QualityOption } from './types';

/** Display-only container / stream label. */
export function formatContainerLabel(
  container: QualityOption['container'] | null | undefined,
): string | null {
  if (!container || container === 'unknown') {
    return null;
  }
  switch (container) {
    case 'mp4':
      return 'MP4';
    case 'webm':
      return 'WebM';
    case 'mov':
      return 'MOV';
    case 'm4v':
      return 'M4V';
    case 'mp3':
      return 'MP3';
    case 'm4a':
      return 'M4A';
    case 'aac':
      return 'AAC';
    case 'ogg':
      return 'OGG';
    case 'hls':
      return 'HLS';
    default:
      return null;
  }
}

/**
 * Progressive → container (MP4). HLS → HLS.
 * Never expose PROGRESSIVE enum to users.
 */
export function formatStreamPresentation(
  option: Pick<DownloadQualityOption, 'streamType' | 'isHls' | 'container'>,
): string | null {
  if (option.isHls || option.streamType === 'HLS' || option.container === 'hls') {
    return 'HLS';
  }
  return formatContainerLabel(option.container);
}

/** Safe bitrate display. Returns null for missing/non-positive values. */
export function formatQualityBitrate(
  bps: number | null | undefined,
): string | null {
  if (typeof bps !== 'number' || !Number.isFinite(bps) || bps <= 0) {
    return null;
  }

  if (bps >= 1_000_000) {
    const mbps = bps / 1_000_000;
    const text = mbps >= 10 ? mbps.toFixed(0) : mbps.toFixed(1);
    return `${text} Mbps`;
  }

  if (bps >= 1_000) {
    return `${Math.round(bps / 1_000)} Kbps`;
  }

  return `${Math.round(bps)} bps`;
}

export function formatQualityFileSize(
  fileSize: string | number | null | undefined,
): string | null {
  if (fileSize == null || fileSize === '') {
    return null;
  }
  const bytes = typeof fileSize === 'number' ? fileSize : Number(fileSize);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const formatted = formatFileSize(bytes);
  return formatted ? `≈ ${formatted}` : null;
}

export function formatQualityCodecs(
  option: Pick<DownloadQualityOption, 'videoCodec' | 'audioCodec' | 'codec' | 'rawCodec'>,
): string | null {
  const video = option.videoCodec?.trim() || null;
  const audio = option.audioCodec?.trim() || null;
  if (video && audio) {
    return `${video} / ${audio}`;
  }
  if (video) {
    return video;
  }
  if (audio) {
    return audio;
  }
  const raw = option.codec?.trim() || option.rawCodec?.trim() || null;
  return raw || null;
}

/** @deprecated Prefer formatStreamPresentation for secondary line. */
export function formatTrackSummary(option: QualityOption): string | null {
  if (option.hasVideo === true && option.hasAudio === true) {
    return 'Video + Audio';
  }
  if (option.hasVideo === true && option.hasAudio === false) {
    return 'Video only';
  }
  if (option.hasAudio === true && option.hasVideo === false) {
    return 'Audio';
  }
  if (option.mediaType === 'audio' || option.isAudioOnly) {
    return 'Audio';
  }
  if (option.mediaType === 'video') {
    return 'Video';
  }
  if (option.mediaType === 'stream' || option.isHls) {
    return 'Stream';
  }
  return null;
}

/**
 * Secondary line: type · bitrate
 * Example: HLS · 4.1 Mbps | MP4 · 8.2 Mbps | MP4
 */
export function buildQualityMetaLine(option: QualityOption): string | null {
  const parts = [
    formatStreamPresentation(option),
    formatQualityBitrate(option.averageBitrate ?? option.bitrate),
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Tertiary line: codec · size
 * Example: H.264 / AAC | H.264 · ≈ 92 MB
 */
export function buildQualitySecondaryLine(option: QualityOption): string | null {
  const parts = [
    formatQualityCodecs(option),
    formatQualityFileSize(option.estimatedFileSize ?? option.fileSize),
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(' · ') : null;
}

export function buildMediaInfoLine(selection: AnalyzedMediaSelection): string | null {
  const parts = [
    formatContainerLabel(selection.container),
    formatDuration(selection.duration),
    selection.mediaType === 'audio'
      ? 'Audio'
      : selection.mediaType === 'video'
        ? 'Video'
        : selection.mediaType === 'stream'
          ? 'Stream'
          : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(' · ') : null;
}

const REASON_KEYS: Record<AnalysisUnsupportedReason, TranslationKey> = {
  UNSUPPORTED_STREAM: 'lightVideoSheet.reasonStream',
  UNSUPPORTED_FORMAT: 'lightVideoSheet.reasonFormat',
  ENCRYPTED_MEDIA: 'lightVideoSheet.reasonEncrypted',
  DRM_PROTECTED: 'lightVideoSheet.reasonDrm',
  NO_MEDIA: 'lightVideoSheet.reasonNoMedia',
  NETWORK_ERROR: 'lightVideoSheet.reasonNetwork',
  ACCESS_DENIED: 'lightVideoSheet.reasonDenied',
  NOT_FOUND: 'lightVideoSheet.reasonGone',
  LIVE_STREAM: 'lightVideoSheet.reasonLive',
  INSECURE_SOURCE: 'lightVideoSheet.reasonInsecure',
  INVALID_URL: 'lightVideoSheet.reasonInvalid',
  ANALYSIS_FAILED: 'lightVideoSheet.reasonFailed',
};

export function unsupportedReasonCopy(
  reason: AnalysisUnsupportedReason | null | undefined,
  mediaType?: string | null,
): string {
  if (mediaType === 'audio' && (reason === 'UNSUPPORTED_FORMAT' || reason === 'UNSUPPORTED_STREAM')) {
    return translate('lightVideoSheet.reasonAudio');
  }
  return translate((reason && REASON_KEYS[reason]) || 'lightVideoSheet.reasonNone');
}

/**
 * What a direct link that is not a video or audio VidoraX downloads itself is: a file the phone's own downloader can
 * save as it is (a picture, a PDF, an archive, a rare video type), or a link that gives nothing (dead, refused,
 * unreachable, protected, live). Saving "as a file" what a dead link answers would save its error page.
 */
export function plainLinkOutcome(reason: AnalysisUnsupportedReason | null | undefined): 'file' | 'failed' {
  return !reason || reason === 'UNSUPPORTED_FORMAT' || reason === 'NO_MEDIA' || reason === 'ANALYSIS_FAILED' ? 'file' : 'failed';
}

export function buildQualityAccessibilityLabel(
  option: QualityOption,
  selected: boolean,
): string {
  const parts = [option.label];
  const meta = buildQualityMetaLine(option);
  const secondary = buildQualitySecondaryLine(option);

  if (meta) {
    parts.push(meta.replace('·', ',').replace('Mbps', 'megabits per second').replace('Kbps', 'kilobits per second'));
  }
  if (secondary) {
    parts.push(secondary.replace('·', ',').replace('/', 'and').replace('≈', 'about'));
  }

  if (!option.downloadable) {
    parts.push('unsupported for download');
  } else if (selected) {
    parts.push('selected');
  }

  return parts.join(', ');
}

export function resolveDisplayTitle(selection: AnalyzedMediaSelection): string {
  if (selection.title?.trim()) {
    return selection.title.trim();
  }

  try {
    const segments = new URL(selection.finalUrl).pathname.split('/').filter(Boolean);
    // Every Smooth Streaming manifest is called "Manifest": the presentation holding it (`movie.ism`) has the name.
    const path = isSmoothManifestUrl(selection.finalUrl) && segments.length > 1 ? segments[segments.length - 2] : segments.pop();
    if (path) {
      // A stream's manifest is not the video's name: "x36xhzz.m3u8" reads as "x36xhzz".
      const name = decodeURIComponent(path).replace(MANIFEST_EXTENSION, '');
      if (name) {
        return name;
      }
    }
  } catch {
    // fall through
  }

  return 'Media';
}

/** HLS and DASH playlist / manifest file extensions (the name the user sees never ends in one). */
const MANIFEST_EXTENSION = /\.(m3u8|m3u|mpd|ism|isml)$/i;

export function resolveDisplayHost(selection: AnalyzedMediaSelection): string | null {
  try {
    return new URL(selection.finalUrl).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}
