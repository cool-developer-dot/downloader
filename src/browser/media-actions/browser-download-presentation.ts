/**
 * Phase 3E — derived Browser Download CTA presentation.
 * Presentation-only: never invents metadata, never owns download/lifecycle state.
 */
import type { MediaAnalysisResult } from '@/api/types';
import { labelFromHeight } from '@/media-detection/quality/quality.resolver';
import {
  resolveSocialPlatform,
  socialPageContextStore,
} from '@/media-detection/social';
import { generalPageMediaContextStore } from '@/media-detection/general-media';
import type { DetectedMedia } from '@/media-detection/types';
import { formatFileSize, isSafeMediaUrl, isSameDocumentUrl } from '@/media-detection/utils';
import { isYouTubeLink } from '@/browser/services/pasted-link';

import {
  shouldHideStickyOfferForLiveIdentity,
  type OwnershipConfidence,
} from './cta-persistence';
import {
  isActionableCtaShell,
  resolveCtaShellPresentation,
  shouldKeepCtaShellMounted,
  type CtaShellPresentationState,
} from './cta-shell-presentation';
import type { BrowserMediaActionState } from './browser-media-action.types';

export type BrowserDownloadPresentation = {
  candidateId: string | null;
  tabId: string | null;
  pageUrl: string | null;

  isEligible: boolean;
  /** Hide final card but allow toast/failure chrome. */
  showCard: boolean;
  shellState: CtaShellPresentationState;

  eyebrow: string;
  title: string;

  format: string | null;
  sizeLabel: string | null;
  qualityLabel: string | null;
  audioLabel: string | null;
  /** Dynamic ` • `-joined metadata; null when nothing known. */
  metaLine: string | null;

  thumbnailUri: string | null;

  buttonLabel: string;
  buttonDisabled: boolean;
  isPreparing: boolean;
  isFailureHint: boolean;
  failureMessage: string | null;

  accessibilityEyebrow: string;
  accessibilityTitle: string;
  accessibilityMeta: string | null;
  accessibilityButton: string;
  /**
   * The media-action area's state for the video on screen when it is not a Download button (or the button's
   * video is already saved): still being analyzed, already downloaded, protected, or not downloadable. Null: nothing
   * to say (no current video).
   */
  statusNotice: BrowserMediaStatusNotice | null;
};

export type BrowserMediaStatusNotice =
  /** The current video is being resolved right now (never a verdict: only while detection is active). */
  | 'DETECTING'
  /** A download of the current video is under way (started by this tap, or already running before it). */
  | 'DOWNLOADING'
  /** The download the user just started for the current video finished. */
  | 'DOWNLOADED'
  /** The current video was already downloaded before this attempt (or the user came back to it after it finished). */
  | 'ALREADY_DOWNLOADED'
  | 'PROTECTED'
  | 'UNSUPPORTED'
  /** The website does not answer, so the video cannot be checked now: tapping tries again. */
  | 'NO_ANSWER';

/** What a download of the current video says in the action area; null: nothing (failed, cancelled, removed). */
export type BrowserDownloadProgressNotice = Extract<
  BrowserMediaStatusNotice,
  'DOWNLOADING' | 'DOWNLOADED' | 'ALREADY_DOWNLOADED'
>;

type DownloadRowStatus = 'QUEUED' | 'DOWNLOADING' | 'PAUSED' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

function isActiveDownloadStatus(status: DownloadRowStatus | null | undefined): boolean {
  return status === 'QUEUED' || status === 'DOWNLOADING' || status === 'PAUSED';
}

/**
 * A video this page consumed (the user tapped Download): "Already downloaded" only when it existed BEFORE the tap;
 * a download the tap started reads "Downloading…" while it runs and "Downloaded" when it finishes in front of the
 * user ("Already downloaded" once they left the video and came back). `rowStatus` is the download's live row status
 * (null: no such row).
 */
export function resolveConsumedDownloadNotice(
  outcome: { downloadId: string | null; preExisting: boolean; revisited: boolean } | null | undefined,
  rowStatus: DownloadRowStatus | null | undefined,
): BrowserDownloadProgressNotice | null {
  if (!outcome) {
    return null;
  }
  if (outcome.preExisting) {
    return 'ALREADY_DOWNLOADED';
  }
  if (!outcome.downloadId) {
    return null;
  }
  if (isActiveDownloadStatus(rowStatus)) {
    return 'DOWNLOADING';
  }
  if (rowStatus === 'COMPLETED') {
    return outcome.revisited ? 'ALREADY_DOWNLOADED' : 'DOWNLOADED';
  }
  return null;
}

/**
 * An offer the engine says the user already has (asked before any tap): a finished copy is "Already downloaded"; a
 * download still running is "Downloading…" — never "already downloaded" — and "Downloaded" once it finishes.
 */
export function resolveOfferDuplicateNotice(
  duplicate: { kind: 'DOWNLOADED' | 'DOWNLOADING'; downloadId: string | null } | null | undefined,
  rowStatus: DownloadRowStatus | null | undefined,
): BrowserDownloadProgressNotice | null {
  if (!duplicate) {
    return null;
  }
  if (duplicate.kind === 'DOWNLOADED') {
    return 'ALREADY_DOWNLOADED';
  }
  if (isActiveDownloadStatus(rowStatus) || (rowStatus == null && duplicate.downloadId)) {
    return 'DOWNLOADING';
  }
  return rowStatus === 'COMPLETED' ? 'DOWNLOADED' : null;
}

export type BrowserDownloadPresentationInput = {
  actionState: BrowserMediaActionState;
  activeTabId: string | null;
  isHome: boolean;
  hasBrowserError: boolean;
  /** Tab switcher / full-screen overlays that own presentation. */
  overlayBlocking: boolean;
  /** Current active-tab document URL (navigation epoch ownership). */
  currentPageUrl: string | null;
  hasDownloadableOptions: boolean;
  liveContentIdentity?: string | null;
  liveOwnershipConfidence?: OwnershipConfidence;
  liveIdentityConsumed?: boolean;
  /** What verification proved about the video on screen (by its content identity). */
  liveVerdict?: 'PROTECTED' | 'UNSUPPORTED' | null;
  /** The engine says the user already has the standing offer's video. */
  offerDuplicate?: boolean;
  /** What the standing offer's duplicate says (`resolveOfferDuplicateNotice`); wins over `offerDuplicate`. */
  offerDuplicateNotice?: BrowserDownloadProgressNotice | null;
  /**
   * What the download of the consumed current video says (`resolveConsumedDownloadNotice`). Undefined: unknown —
   * the legacy "Already downloaded"; null: nothing.
   */
  consumedNotice?: BrowserDownloadProgressNotice | null;
  /** The current video is being actively resolved right now (no offer, no final verdict yet). */
  liveDetecting?: boolean;
  /**
   * Detection ran out of time on the current video and produced nothing: no offer, no verdict. Without this the bar
   * simply vanished after "Detecting video", leaving the user waiting for an answer that never came.
   */
  liveDetectingExhausted?: boolean;
  /** The website stopped answering while the current video was checked: nothing is known against the video itself. */
  liveNoAnswer?: boolean;
  /** The current video's player is hidden: no video is on screen right now. */
  liveOwnerHidden?: boolean;
};

const TITLE_MAX_LEN = 64;

const FORMAT_FROM_MIME: Record<string, string> = {
  'video/mp4': 'MP4',
  'video/webm': 'WEBM',
  'video/quicktime': 'MOV',
  'audio/mpeg': 'MP3',
  'audio/mp4': 'M4A',
  'audio/aac': 'AAC',
  'audio/ogg': 'OGG',
  'application/vnd.apple.mpegurl': 'HLS',
  'application/x-mpegurl': 'HLS',
};

const FORMAT_FROM_CONTAINER: Record<string, string> = {
  mp4: 'MP4',
  webm: 'WEBM',
  mov: 'MOV',
  m4v: 'MP4',
  mp3: 'MP3',
  m4a: 'M4A',
  aac: 'AAC',
  ogg: 'OGG',
  hls: 'HLS',
};

/** Reject targets that must never become Download Video. */
/**
 * A proven split pair: one row that carries both the video file and the audio file, which the engine downloads and
 * merges. Its video half may be named like a segment, so the checks that refuse a lone segment must know it is not one.
 */
export function isSplitOffer(
  analysis: { variants?: { audioSourceUrl?: string | null }[] } | null | undefined,
): boolean {
  return Boolean(analysis?.variants?.some((variant) => variant.audioSourceUrl?.trim()));
}

/**
 * A verified MPEG-TS offer is a `.ts` file the user opened: TS bytes are verified only for a WebView download or a
 * pasted or shared link (a player's segments never are), so its `.ts` name is not a segment's.
 */
export function isTransportStreamFileOffer(
  analysis: { container?: string | null; variants?: { container?: string | null }[] } | null | undefined,
): boolean {
  const isTs = (container: string | null | undefined) => String(container ?? '').toLowerCase() === 'ts';
  return isTs(analysis?.container) || Boolean(analysis?.variants?.some((variant) => isTs(variant.container)));
}

export function isRejectedDownloadTarget(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') {
    return true;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('blob:') || lower.startsWith('data:') || lower.startsWith('javascript:')) {
    return true;
  }
  try {
    const path = new URL(trimmed).pathname.toLowerCase();
    if (/\.m4s$/i.test(path)) {
      return true;
    }
    // Bare media segments — not playlists.
    if (/\.ts$/i.test(path) && !/\.m3u8?$/i.test(path)) {
      return true;
    }
  } catch {
    if (/\.m4s(\?|$)/i.test(lower) || /\.ts(\?|$)/i.test(lower)) {
      return true;
    }
  }
  return false;
}

export function isLikelyThumbnailOrPosterOnly(media: DetectedMedia | null): boolean {
  if (!media) {
    return false;
  }
  if (media.mimeType?.startsWith('image/')) {
    return true;
  }
  if (media.category === 'video' || media.category === 'stream' || media.category === 'audio') {
    return false;
  }
  return true;
}

export function formatDownloadSizeLabel(
  bytes: number | null | undefined,
): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return formatFileSize(bytes);
}

/**
 * Parse analysis.fileSize (byte-count string) or positive variant estimates.
 * Never returns 0 / NaN labels.
 */
export function resolveVerifiedSizeBytes(
  analysis: MediaAnalysisResult | null,
): number | null {
  if (!analysis) {
    return null;
  }
  const raw = analysis.fileSize?.trim();
  if (raw && /^\d+$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) {
      return n;
    }
  }
  const variantSize = analysis.variants?.find(
    (v) => typeof v.estimatedFileSize === 'number' && v.estimatedFileSize > 0,
  )?.estimatedFileSize;
  if (typeof variantSize === 'number' && Number.isFinite(variantSize) && variantSize > 0) {
    return variantSize;
  }
  return null;
}

export function formatDownloadFormatLabel(
  analysis: MediaAnalysisResult | null,
  media: DetectedMedia | null,
): string | null {
  const mime = (analysis?.mimeType ?? media?.mimeType ?? null)?.split(';')[0]?.trim().toLowerCase();
  if (mime && FORMAT_FROM_MIME[mime]) {
    return FORMAT_FROM_MIME[mime];
  }
  const container = (analysis?.container ?? media?.container ?? 'unknown').toLowerCase();
  if (container && container !== 'unknown' && FORMAT_FROM_CONTAINER[container]) {
    return FORMAT_FROM_CONTAINER[container];
  }
  if (mime?.startsWith('video/') || mime?.startsWith('audio/')) {
    const subtype = mime.split('/')[1]?.toUpperCase();
    if (subtype && subtype.length <= 8 && /^[A-Z0-9.+-]+$/.test(subtype)) {
      return subtype;
    }
  }
  return null;
}

export function formatDownloadQualityLabel(
  analysis: MediaAnalysisResult | null,
  media: DetectedMedia | null,
): string | null {
  const width = analysis?.width ?? media?.width ?? null;
  const height = analysis?.height ?? media?.height ?? null;
  if (
    typeof width === 'number' &&
    typeof height === 'number' &&
    width > 0 &&
    height > 0
  ) {
    // Portrait and landscape both map via the shorter edge (1080x1920 → 1080p).
    const label = labelFromHeight(Math.min(width, height));
    return label && label !== 'Original' ? label : null;
  }

  const resolution = (analysis?.resolution ?? media?.resolution ?? null)?.trim();
  if (!resolution) {
    return null;
  }
  if (/^\d{3,4}p$/i.test(resolution)) {
    return resolution.toLowerCase();
  }
  if (/^4k$/i.test(resolution) || /^2160p$/i.test(resolution)) {
    return '2160p';
  }
  const match = /^([1-9]\d{1,4})\s*[x×]\s*([1-9]\d{1,4})$/i.exec(resolution);
  if (match) {
    const w = Number(match[1]);
    const h = Number(match[2]);
    const label = labelFromHeight(Math.min(w, h));
    return label && label !== 'Original' ? label : null;
  }
  return null;
}

/**
 * Audio row only when presence/absence is evidenced — never inferred from MP4 alone.
 */
export function formatDownloadAudioLabel(
  analysis: MediaAnalysisResult | null,
  media: DetectedMedia | null,
): string | null {
  if (analysis?.mediaType === 'audio' || media?.category === 'audio') {
    return null;
  }
  // Separate DASH A/V — never misrepresent as combined audio.
  if (media?.videoOnly && media?.hasSeparateAudio) {
    return null;
  }
  if (media?.videoOnly === true) {
    return 'Video Only';
  }
  const codec =
    media?.audioCodec?.trim() ||
    analysis?.variants?.find((v) => v.audioCodec?.trim())?.audioCodec?.trim() ||
    null;
  if (codec) {
    return 'Audio Included';
  }
  return null;
}

function sanitizeTitle(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return 'Video';
  }
  if (collapsed.length <= TITLE_MAX_LEN) {
    return collapsed;
  }
  return `${collapsed.slice(0, TITLE_MAX_LEN - 1).trimEnd()}…`;
}

function hostOf(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function pathOf(url: string | null | undefined): string {
  if (!url) {
    return '';
  }
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

function resolvePlatformKey(
  analysis: MediaAnalysisResult | null,
  pageUrl: string | null,
): string {
  const fromAnalysis = analysis?.platform?.trim().toUpperCase();
  if (
    fromAnalysis &&
    fromAnalysis !== 'OTHER' &&
    /^[A-Z][A-Z0-9_]{0,30}$/.test(fromAnalysis)
  ) {
    return fromAnalysis;
  }
  const host = hostOf(pageUrl);
  if (!host) {
    return 'OTHER';
  }
  if (host.includes('instagram')) {
    return 'INSTAGRAM';
  }
  if (host.includes('tiktok')) {
    return 'TIKTOK';
  }
  if (host.includes('facebook') || host === 'fb.watch' || host === 'fb.com' || host.endsWith('.facebook.com')) {
    return 'FACEBOOK';
  }
  if (host === 'x.com' || host.includes('twitter')) {
    return 'X';
  }
  if (host.includes('reddit')) {
    return 'REDDIT';
  }
  if (host.includes('pinterest')) {
    return 'PINTEREST';
  }
  if (host.includes('vimeo')) {
    return 'VIMEO';
  }
  if (host.includes('dailymotion')) {
    return 'DAILYMOTION';
  }
  if (host.includes('youtube') || host === 'youtu.be') {
    return 'YOUTUBE';
  }
  return 'OTHER';
}

/**
 * Platform / content title for the card.
 * "Reel" only when path evidence identifies a reel — never guessed from page title.
 */
export function resolveDownloadPlatformTitle(
  analysis: MediaAnalysisResult | null,
  pageUrl: string | null,
  media: DetectedMedia | null,
): string {
  if (analysis?.mediaType === 'audio' || media?.category === 'audio') {
    return 'Audio';
  }

  const platform = resolvePlatformKey(analysis, pageUrl);
  const path = pathOf(pageUrl);

  switch (platform) {
    case 'INSTAGRAM':
      return /^\/reel\//i.test(path) ? 'Instagram Reel' : 'Instagram Video';
    case 'TIKTOK':
      return 'TikTok Video';
    case 'FACEBOOK':
      return 'Facebook Video';
    case 'X':
      return 'X Video';
    case 'REDDIT':
      return 'Reddit Video';
    case 'PINTEREST':
      return 'Pinterest Video';
    case 'VIMEO':
      return 'Vimeo Video';
    case 'DAILYMOTION':
      return 'Dailymotion Video';
    case 'YOUTUBE':
      return 'YouTube Video';
    default:
      return 'Video';
  }
}

export function buildMetadataLine(parts: Array<string | null | undefined>): string | null {
  const filtered = parts.filter((p): p is string => Boolean(p && p.trim()));
  return filtered.length > 0 ? filtered.join(' • ') : null;
}

export function resolveSafeThumbnailUri(
  analysis: MediaAnalysisResult | null,
  media: DetectedMedia | null,
): string | null {
  const uri = analysis?.thumbnailUrl ?? media?.thumbnailUrl ?? null;
  if (!uri || !isSafeMediaUrl(uri)) {
    return null;
  }
  // Thumbnail must never be confused with the download target.
  if (isRejectedDownloadTarget(uri)) {
    return null;
  }
  return uri;
}

/**
 * The page's current video is only a box so far: no source, paused, never played (Wikimedia's thumbnails, players
 * that load on the first tap). There is nothing to detect until the user starts it, so it is neither "Detecting
 * video…" nor, half a minute later, "This video can't be downloaded".
 */
export function isUnstartedVideoBox(
  ctx: {
    playerKind?: 'video' | 'iframe' | null;
    activeMediaElementIdentity?: string | null;
    activeVideoCurrentSrc?: string | null;
    activeVideoPaused?: boolean | null;
    activeVideoRecentlyPlayed?: boolean;
  } | null | undefined,
): boolean {
  return (
    ctx?.activeMediaElementIdentity != null &&
    ctx.playerKind !== 'iframe' &&
    !ctx.activeVideoCurrentSrc &&
    ctx.activeVideoPaused === true &&
    !ctx.activeVideoRecentlyPlayed
  );
}

/**
 * Deterministic live-owner strength for sticky CTA presentation.
 * Canonical social ids and clearly visible players count as strong enough
 * to replace A → B. Weak intersection dips do not.
 */
export function resolveLivePresentationOwnership(
  input: {
    canonicalContentId?: string | null;
    identityConfidence?: OwnershipConfidence | string | null;
    intersectionRatio?: number | null;
    recentlyPlayed?: boolean;
  },
): OwnershipConfidence {
  if (input.canonicalContentId) {
    if (input.identityConfidence === 'STRONG') {
      return 'STRONG';
    }
    return 'MEDIUM';
  }
  const ratio = input.intersectionRatio;
  if (typeof ratio === 'number' && ratio >= 0.55) {
    return 'MEDIUM';
  }
  if (
    input.recentlyPlayed &&
    typeof ratio === 'number' &&
    ratio >= 0.35
  ) {
    return 'MEDIUM';
  }
  if (typeof ratio === 'number' && ratio > 0) {
    return 'WEAK';
  }
  return null;
}

/**
 * Strict CTA eligibility for the final Download card.
 * Upstream verification remains source of truth; this only gates presentation.
 */
export function isBrowserDownloadCtaEligible(
  input: BrowserDownloadPresentationInput,
): boolean {
  const { actionState, isHome, hasBrowserError, overlayBlocking, currentPageUrl, activeTabId } =
    input;

  if (isHome || hasBrowserError || overlayBlocking) {
    return false;
  }

  const status = actionState.status;
  if (status === 'idle' || status === 'detecting' || status === 'consumed' || status === 'completed') {
    return false;
  }

  const offerActive =
    status === 'verified' ||
    status === 'preparing' ||
    (status === 'failed' && Boolean(actionState.errorMessage));

  if (!offerActive) {
    return false;
  }

  if (!actionState.analysis || !actionState.mediaFingerprint) {
    return false;
  }

  if (!actionState.analysis.downloadable && !(actionState.analysis.variants ?? []).some((v) => v.downloadable)) {
    return false;
  }

  const mediaUrl = actionState.mediaUrl ?? actionState.analysis.finalUrl ?? null;
  // A split pair's video file is a whole file the engine proved; only its own row may offer it, never on its own.
  if (
    !isSplitOffer(actionState.analysis) &&
    !isTransportStreamFileOffer(actionState.analysis) &&
    isRejectedDownloadTarget(mediaUrl)
  ) {
    return false;
  }
  if (isSplitOffer(actionState.analysis) && !isSafeMediaUrl(mediaUrl ?? '')) {
    return false;
  }

  if (isLikelyThumbnailOrPosterOnly(actionState.media)) {
    return false;
  }

  // Page / navigation ownership — stale previous-page offers must not render.
  if (actionState.pageUrl && currentPageUrl) {
    if (!isSameDocumentUrl(actionState.pageUrl, currentPageUrl)) {
      return false;
    }
  }

  // Social / general feed: hide sticky A only when B is a strong live owner.
  // Transient identity noise / intersection dips must not blank the CTA.
  if (actionState.contentIdentity && currentPageUrl) {
    const tabId = activeTabId ?? '__default__';
    if (resolveSocialPlatform(currentPageUrl)) {
      const ctx = socialPageContextStore.get(tabId);
      const liveIdentity =
        ctx?.currentVisibleMediaIdentity ??
        (ctx?.canonicalContentId
          ? `${ctx.platform}:${ctx.contentType}:${ctx.canonicalContentId}`
          : null);
      const liveOwnershipConfidence = resolveLivePresentationOwnership({
        canonicalContentId: ctx?.canonicalContentId,
        identityConfidence: ctx?.identityConfidence,
        intersectionRatio: ctx?.activeVideoIntersectionRatio,
        recentlyPlayed: ctx?.activeVideoRecentlyPlayed,
      });
      if (
        shouldHideStickyOfferForLiveIdentity({
          offerContentIdentity: actionState.contentIdentity,
          liveContentIdentity: liveIdentity,
          liveOwnershipConfidence,
        })
      ) {
        return false;
      }
    } else {
      const gctx = generalPageMediaContextStore.get(tabId);
      // The video's own player is hidden (a feed moving its one player to the next item): nothing of the offered
      // video is on screen, and what shows next is not known yet — never a Download meanwhile.
      if (gctx?.activeOwnerHidden) {
        return false;
      }
      const liveIdentity = gctx?.currentMediaIdentity ?? null;
      const liveOwnershipConfidence = resolveLivePresentationOwnership({
        canonicalContentId: liveIdentity,
        identityConfidence: gctx?.currentMediaIdentity ? 'MEDIUM' : null,
        intersectionRatio: gctx?.activeVideoIntersectionRatio ?? null,
        recentlyPlayed: gctx?.activeVideoRecentlyPlayed,
      });
      if (
        shouldHideStickyOfferForLiveIdentity({
          offerContentIdentity: actionState.contentIdentity,
          liveContentIdentity: liveIdentity,
          liveOwnershipConfidence,
        })
      ) {
        return false;
      }
    }
  }

  if (currentPageUrl) {
    try {
      const protocol = new URL(currentPageUrl).protocol.toLowerCase();
      if (protocol === 'vidorax:' || protocol === 'about:') {
        return false;
      }
    } catch {
      // ignore
    }
  }

  return true;
}

export function buildBrowserDownloadPresentation(
  input: BrowserDownloadPresentationInput,
): BrowserDownloadPresentation {
  const { actionState, activeTabId, hasDownloadableOptions } = input;
  const verifiedEligible = isBrowserDownloadCtaEligible(input);
  const shellState = resolveCtaShellPresentation({
    isHome: input.isHome,
    hasBrowserError: input.hasBrowserError,
    overlayBlocking: input.overlayBlocking,
    actionState,
    liveContentIdentity: input.liveContentIdentity ?? null,
    liveOwnershipConfidence: input.liveOwnershipConfidence ?? null,
    hasVerifiedOffer: verifiedEligible,
    liveIdentityConsumed: Boolean(input.liveIdentityConsumed),
  });
  const eligible =
    verifiedEligible ||
    shouldKeepCtaShellMounted({ shellState });
  const isPreparing = actionState.status === 'preparing';
  const isTracking = shellState === 'TRACKING_CURRENT_VIDEO';
  const isFailureHint =
    (Boolean(actionState.errorMessage) && !isPreparing && !actionState.selectionLocked) ||
    shellState === 'UNSUPPORTED_CURRENT_CONTENT';
  const media = actionState.media;
  const analysis = actionState.analysis;

  const title = sanitizeTitle(
    resolveDownloadPlatformTitle(analysis, actionState.pageUrl, media),
  );
  const format = formatDownloadFormatLabel(analysis, media);
  const sizeLabel = formatDownloadSizeLabel(resolveVerifiedSizeBytes(analysis));
  const qualityLabel = formatDownloadQualityLabel(analysis, media);
  const audioLabel = formatDownloadAudioLabel(analysis, media);
  const metaLine = buildMetadataLine([format, sizeLabel, qualityLabel]);
  const thumbnailUri = resolveSafeThumbnailUri(analysis, media);

  const buttonLabel = isPreparing ? 'Preparing download…' : 'Video available';

  const eyebrow = isPreparing
    ? 'Preparing download…'
    : isTracking
      ? 'Current video'
      : isFailureHint
        ? 'Couldn’t prepare this video'
        : 'Video available';

  const selectionLocked = Boolean(actionState.selectionLocked);
  const buttonDisabled =
    isPreparing ||
    selectionLocked ||
    (actionState.status === 'verified' && !hasDownloadableOptions);

  const accessibilityMeta = metaLine
    ? metaLine
        .replace(/•/g, ',')
        .replace(/\bMB\b/g, 'megabytes')
        .replace(/\bKB\b/g, 'kilobytes')
        .replace(/\bGB\b/g, 'gigabytes')
    : null;

  const showCard =
    eligible &&
    isActionableCtaShell(shellState) &&
    shellState !== 'CONSUMED_CURRENT_CONTENT';

  const statusNotice = resolveStatusNotice({
    input,
    shellState,
    showCard,
    isPreparing,
  });

  return {
    candidateId: media?.id ?? null,
    tabId: activeTabId,
    pageUrl: actionState.pageUrl,
    isEligible: eligible,
    showCard,
    shellState,
    eyebrow,
    title,
    format,
    sizeLabel,
    qualityLabel,
    audioLabel,
    metaLine,
    thumbnailUri,
    buttonLabel,
    buttonDisabled,
    isPreparing,
    isFailureHint,
    failureMessage: actionState.errorMessage,
    accessibilityEyebrow: isPreparing
      ? 'Preparing download'
      : isTracking
        ? 'Current video'
        : isFailureHint
          ? 'Could not prepare this video'
          : 'Video available',
    accessibilityTitle: title,
    accessibilityMeta,
    accessibilityButton: isPreparing
      ? 'Preparing download'
      : 'Video available. Opens Play or Download.',
    statusNotice,
  };
}

/**
 * The media-action area never points at an old video: for the video on screen it says Video available (the Download
 * button), Already downloaded, or — once that is its final answer — Protected / Unsupported. While the video is still
 * being resolved it says nothing: detection and verification are never shown as a state of their own.
 */
function resolveStatusNotice(args: {
  input: BrowserDownloadPresentationInput;
  shellState: CtaShellPresentationState;
  showCard: boolean;
  isPreparing: boolean;
}): BrowserMediaStatusNotice | null {
  const { input, shellState, showCard, isPreparing } = args;
  if (shellState === 'HIDDEN' && !showCard) {
    return null;
  }
  if (input.isHome || input.hasBrowserError || input.overlayBlocking || input.liveOwnerHidden) {
    return null;
  }
  if (showCard) {
    if (isPreparing) {
      return null;
    }
    if (input.offerDuplicateNotice !== undefined) {
      return input.offerDuplicateNotice;
    }
    return input.offerDuplicate ? 'ALREADY_DOWNLOADED' : null;
  }
  if (shellState === 'CONSUMED_CURRENT_CONTENT' || input.liveIdentityConsumed) {
    // Consumed means "the user tapped Download for it" — not that it was already downloaded.
    return input.consumedNotice === undefined ? 'ALREADY_DOWNLOADED' : input.consumedNotice;
  }
  if (input.liveVerdict) {
    return input.liveVerdict;
  }
  // A failure only speaks for the video it was about, never for the one scrolled to after it.
  if (
    shellState === 'UNSUPPORTED_CURRENT_CONTENT' &&
    (!input.actionState.contentIdentity ||
      input.actionState.contentIdentity === input.liveContentIdentity)
  ) {
    return 'UNSUPPORTED';
  }
  const liveStrong =
    Boolean(input.liveContentIdentity) &&
    (input.liveOwnershipConfidence === 'STRONG' || input.liveOwnershipConfidence === 'MEDIUM');
  // VidoraX never downloads from YouTube: that is a video's final answer there.
  if (liveStrong && isYouTubeLink(input.currentPageUrl)) {
    return 'UNSUPPORTED';
  }
  // The file may be perfectly fine: its website is not answering. Steady while it is asked again in the background.
  if (liveStrong && input.liveNoAnswer && shellState === 'TRACKING_CURRENT_VIDEO') {
    return 'NO_ANSWER';
  }
  // The video on screen has no answer yet and detection is working on it right now. Only for the live video (the
  // offer for a previous one is already gone: TRACKING), never after its final verdict.
  if (liveStrong && input.liveDetecting && shellState === 'TRACKING_CURRENT_VIDEO') {
    return 'DETECTING';
  }
  // Detection gave up on a video we are sure is playing here (a site whose player feeds the page from pieces we
  // cannot download, for example). Saying so is the answer; silence is not.
  if (liveStrong && input.liveDetectingExhausted && shellState === 'TRACKING_CURRENT_VIDEO') {
    return 'UNSUPPORTED';
  }
  return null;
}
