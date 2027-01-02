import type { MediaAnalysisResult } from '@/api/types';
import {
  findQualityOptionById,
  normalizeAnalysisToSelection,
  selectDefaultQualityOption,
  toCreateDownloadInput,
} from '@/downloads/quality';
import { resolveDownloadTitle } from '@/downloads/quality/download-metadata';
import type { AnalyzedMediaSelection, DownloadQualityOption } from '@/downloads/quality/types';
import type { MediaRequestContext } from '@/downloads/types/request-context';
import { findExistingDownload, getV2Engine, handOffVerifiedVariant, type V2DuplicateOutcome } from '@/downloads/v2';
import { resolveDuplicateChoice } from '@/downloads/v2/duplicate-choice';
import type { V2DownloadEntry } from '@/downloads/v2/projection';
import { resolveFreshSourceForEnqueue } from '@/downloads/v2/source-refresh';
import { generalPageMediaContextStore } from '@/media-detection/general-media/general-page-context';
import { runPreDownloadGate } from '@/media-detection/services/pre-download-gate.service';
import { stableResourcePath } from '@/media-detection/social-source/resource-identity';
import { useMediaDetectionStore } from '@/media-detection/stores';
import { normalizeMediaUrl } from '@/media-detection/utils';
import { useBrowserStore } from '@/browser/stores/browserStore';
import { useDownloadsStore } from '@/store/downloads';

import { directMediaFileTitle, pickDownloadTitle } from './download-title';
import { refreshStaleDirectSource } from './direct-analysis.service';
import { lookupLiveMediaTitle } from './live-media-title';
import { resolveOriginalFile } from './original-file';

export type BrowserDownloadResult =
  /**
   * `deduped`: nothing new was enqueued. `duplicate` says why — the same video is already downloading, or already
   * saved (then `downloadId` is its library item, null when only its gallery copy is left).
   */
  | { ok: true; downloadId: string | null; deduped: boolean; duplicate: V2DuplicateOutcome | null }
  | { ok: false; message: string; reason?: string };

/**
 * Share the verified-resource identity policy: retain content/quality selectors
 * and case-sensitive paths while allowing known credential rotation.
 */
function mediaIdentityKey(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = normalizeMediaUrl(trimmed) ?? trimmed;
  return stableResourcePath(normalized);
}

/** Media component of a `platform|pageKey|mediaKey` fingerprint. */
function fingerprintMediaKey(fingerprint: string): string | null {
  const separator = fingerprint.lastIndexOf('|');
  const key = (separator >= 0 ? fingerprint.slice(separator + 1) : fingerprint).trim();
  return key || null;
}

export function findDownloadForBrowserMedia(input: {
  fingerprint: string;
  mediaUrl: string | null;
}): { id: string; status: string; progress: number } | null {
  const targetKey =
    mediaIdentityKey(input.mediaUrl) ?? fingerprintMediaKey(input.fingerprint);
  if (!targetKey) {
    return null;
  }

  const { itemsById } = useDownloadsStore.getState();
  for (const item of Object.values(itemsById)) {
    if (mediaIdentityKey(item.sourceUrl) === targetKey) {
      return { id: item.id, status: item.status, progress: item.progress };
    }
  }

  return null;
}

/** The same verified variant tapped twice is one download, whatever its signed query looks like now. */
function variantKeyFor(
  option: DownloadQualityOption,
  contentIdentity: string | null | undefined,
  pageUrl: string | null | undefined,
): string {
  const resource = mediaIdentityKey(option.sourceUrl) ?? option.sourceUrl;
  return `${contentIdentity ?? pageUrl ?? ''}|${resource}|${option.id}`;
}

export type BrowserVariantHandoffInput = {
  selection: AnalyzedMediaSelection;
  /** Exactly what the user chose (or the single verified variant) — never re-resolved or substituted. */
  option: DownloadQualityOption;
  requestContext: MediaRequestContext | null;
  pageUrl: string | null;
  contentIdentity: string | null;
  /** Checked again immediately before enqueue: a tab/content/generation change must abandon the handoff. */
  isOfferCurrent: () => boolean;
};

/**
 * The freshest URL the live page has produced for this same media. A signed CDN link is re-observed with a
 * rotated signature while the page plays, and `dedupeUpsert` keeps the newest one on the same record — so the
 * current session already holds the refreshed link, with no extra request and no site-specific extraction.
 */
export function lookupLiveBrowserSource(input: {
  pageUrl: string | null;
  previousUrl: string;
}): { url: string; requestContext: MediaRequestContext | null } | null {
  const targetKey = mediaIdentityKey(input.previousUrl);
  if (!targetKey) {
    return null;
  }
  const { detectedMedia } = useMediaDetectionStore.getState();
  for (const media of detectedMedia) {
    const candidate = media.finalUrl || media.url;
    if (!candidate || candidate.toLowerCase().startsWith('blob:')) {
      continue;
    }
    if (mediaIdentityKey(candidate) !== targetKey) {
      continue;
    }
    return candidate.trim() === input.previousUrl.trim()
      ? null
      : { url: candidate, requestContext: null };
  }
  return null;
}

/**
 * Hands the chosen verified variant to the v2 native DownloadEngine. The engine probes, transfers, verifies,
 * finalizes and inserts the library item; JavaScript never transfers bytes and never falls back to v1.
 *
 * The source is confirmed still current first (Phase 11C): the exact fresh, redirect-resolved URL is what the
 * engine receives, and a link that died between the offer and the tap is refused with a useful message instead
 * of being handed over to fail.
 */
/** The detected video at this link came from a download the user started in the WebView (`userRequested`). */
function isUserRequestedMedia(sourceUrl: string): boolean {
  const key = mediaIdentityKey(sourceUrl);
  if (!key) {
    return false;
  }
  return useMediaDetectionStore
    .getState()
    .detectedMedia.some((media) => media.userRequested === true && mediaIdentityKey(media.finalUrl || media.url) === key);
}

/**
 * The name a browser download gets. Detection may have built the offer before the page's title arrived, so the tab
 * showing the page names it; a video file opened directly is named by its file (its tab may still carry the previous
 * page's title). So is a video link the user downloaded (sent as an attachment): the tab never leaves the page it was
 * on, whose title ("Home" on the start page) is not this video's.
 */
function titleForBrowserDownload(resolvedTitle: string, sourceUrl: string, pageUrl: string | null): string {
  const liveTitle = lookupLiveMediaTitle({ pageUrl, sourceUrl });
  return (
    directMediaFileTitle(pageUrl) ??
    (isUserRequestedMedia(sourceUrl) ? directMediaFileTitle(sourceUrl) : null) ??
    pickDownloadTitle({
      resolved: liveTitle ? resolveDownloadTitle({ title: liveTitle, pageTitle: resolvedTitle }) : resolvedTitle,
      pageUrl,
      tabs: useBrowserStore.getState().tabs,
    })
  );
}

/**
 * The quality sheet's Rename row shows the name the download will really get (not the stream's file name, e.g.
 * "x36xhzz.m3u8" for a download that is then called "hls.js demo"). Null when the option cannot be downloaded.
 */
export function previewBrowserDownloadTitle(
  selection: AnalyzedMediaSelection,
  option: DownloadQualityOption,
  pageUrl: string | null,
): string | null {
  const payload = toCreateDownloadInput(selection, option);
  return payload ? titleForBrowserDownload(payload.title, option.sourceUrl, pageUrl) : null;
}

export async function enqueueVerifiedBrowserVariant(
  input: BrowserVariantHandoffInput,
): Promise<BrowserDownloadResult> {
  const payload = toCreateDownloadInput(input.selection, input.option);
  if (!payload) {
    return { ok: false, message: 'Could not prepare download.' };
  }
  const pageUrl = input.pageUrl ?? input.requestContext?.pageUrl ?? null;
  const isHls = input.option.isHls || input.option.streamType === 'HLS' || input.option.container === 'hls';
  const isDash = input.option.streamType === 'DASH';
  // A video file with its separate audio file: the native classifier re-checks both right before the enqueue.
  const isSplit = Boolean(input.option.audioSourceUrl);
  const engineDeps = {
    engine: getV2Engine(),
    applyEntries: (entries: V2DownloadEntry[]) => useDownloadsStore.getState().applyEngineEntries(entries),
  };

  // A video the user already has — downloading, in the library, or as VidoraX's gallery copy — is answered at once,
  // before the source is re-checked over the network: "Video already downloaded", never a second download.
  const existing = await findExistingDownload(
    {
      option: input.option,
      title: payload.title,
      pageUrl,
      thumbnailUrl: null,
      requestContext: input.requestContext,
    },
    engineDeps,
  );
  // H12 (#386): "When a video is already downloaded" — Keep both / Replace download it again through this same path,
  // Ask offers that choice, Skip (the default) keeps today's answer.
  if (existing?.duplicate === 'ALREADY_DOWNLOADED') {
    // Named as the download itself would be (a direct file by its file name), for the prompt and Keep both's "(2)".
    const title =
      directMediaFileTitle(pageUrl) ??
      pickDownloadTitle({ resolved: payload.title, pageUrl, tabs: useBrowserStore.getState().tabs });
    const again = await resolveDuplicateChoice(
      existing,
      { option: input.option, title, pageUrl, thumbnailUrl: null, requestContext: input.requestContext },
      // With "Ask" the user chooses after the quality sheet has closed, so the sheet's own "offer still current"
      // check would refuse every choice: the user picked this video by name, and its source is re-checked below.
      () => enqueueVerifiedBrowserVariant({ ...input, isOfferCurrent: () => true }),
    );
    if (again) {
      return again;
    }
  }
  if (existing) {
    return existing;
  }

  // An offer the direct analyzer read from the page, tapped long after: its signed links are re-read from the page
  // (nothing re-requested them the way a playing page does).
  const direct = await refreshStaleDirectSource({
    pageUrl,
    sourceUrl: input.option.sourceUrl,
    audioSourceUrl: input.option.audioSourceUrl ?? null,
    verifiedAtMs: input.requestContext?.capturedAt ?? null,
  });
  const sourceOption = direct
    ? { ...input.option, sourceUrl: direct.sourceUrl, ...(direct.audioSourceUrl ? { audioSourceUrl: direct.audioSourceUrl } : {}) }
    : input.option;
  const sourceContext =
    direct && input.requestContext ? { ...input.requestContext, capturedAt: direct.verifiedAt } : input.requestContext;

  const fresh = await resolveFreshSourceForEnqueue(
    {
      sourceUrl: sourceOption.sourceUrl,
      pageUrl,
      requestContext: sourceContext,
    },
    {
      lookupLiveSource: lookupLiveBrowserSource,
      // A stream is classified by the native HLS/DASH planner right before it is enqueued (playlists or manifest,
      // keys/ContentProtection, live, separate audio), and a split pair by the native split probe (both files, their
      // roles and lengths) — one classifier, not a second JS one here that would see only the video half.
      gate: isHls || isDash || isSplit
        ? async (gateInput) => ({
            ok: true,
            finalUrl: gateInput.sourceUrl,
            mimeType: isHls ? 'application/vnd.apple.mpegurl' : isDash ? 'application/dash+xml' : 'video/mp4',
            contentLength: null,
            requestContext: gateInput.requestContext,
            transport: isHls ? 'HLS' : isDash ? 'DASH' : 'PROGRESSIVE',
          })
        : (gateInput) =>
            runPreDownloadGate({
              sourceUrl: gateInput.sourceUrl,
              requestContext: gateInput.requestContext,
              verifiedAtMs: gateInput.verifiedAtMs,
              transport: 'PROGRESSIVE',
              transportStreamFile: String(sourceOption.container).toLowerCase() === 'ts',
            }),
    },
  );
  if (!fresh.ok) {
    return { ok: false, message: fresh.message, reason: fresh.reason };
  }

  const player = generalPageMediaContextStore.getActive();
  const original =
    // (The sound of a reduced copy is the original's: "Audio only" does not fetch the larger file for it.)
    isHls || isDash || isSplit || input.option.extractAudio
      ? null
      : await resolveOriginalFile({
          offeredUrl: input.option.sourceUrl,
          player: player && { currentSrc: player.activeVideoCurrentSrc, originalFile: player.activeVideoOriginalFile },
          requestContext: fresh.requestContext ?? sourceContext,
          sameFile: (a, b) => mediaIdentityKey(a) === mediaIdentityKey(b),
          gate: (request) =>
            runPreDownloadGate({ ...request, transport: 'PROGRESSIVE', transportStreamFile: false }),
        });
  const url = original?.url ?? fresh.url;
  const option = url === sourceOption.sourceUrl ? sourceOption : { ...sourceOption, sourceUrl: url };

  const title = titleForBrowserDownload(payload.title, input.option.sourceUrl, pageUrl);

  const result = await handOffVerifiedVariant(
    {
      option,
      title,
      pageUrl,
      thumbnailUrl: payload.thumbnailUrl || input.selection.thumbnailUrl || null,
      requestContext: original?.requestContext ?? fresh.requestContext ?? sourceContext,
      // The engine recognises the video by the source the offer carried, not by the refreshed/redirected link.
      identityUrl: input.option.sourceUrl,
      // Keyed on the stable resource, so a refreshed signature is still the same one download.
      variantKey: variantKeyFor(input.option, input.contentIdentity, pageUrl),
    },
    {
      ...engineDeps,
      statusOf: (id) => useDownloadsStore.getState().engineRowsById[id]?.status ?? null,
      isOfferCurrent: input.isOfferCurrent,
    },
  );
  return result.ok
    ? { ok: true, downloadId: result.downloadId, deduped: result.deduped, duplicate: result.duplicate }
    : { ok: false, message: result.message, reason: result.reason };
}

export async function enqueueBrowserMediaDownload(input: {
  analysis: MediaAnalysisResult;
  requestContext: MediaRequestContext;
  selectedOptionId?: string | null;
  fingerprint: string;
  pageUrl?: string | null;
  contentIdentity?: string | null;
  isOfferCurrent?: () => boolean;
}): Promise<BrowserDownloadResult> {
  const selection = normalizeAnalysisToSelection(input.analysis);
  const option =
    input.selectedOptionId != null
      ? findQualityOptionById(selection.options, input.selectedOptionId)
      : selectDefaultQualityOption(selection.options);

  if (!option?.downloadable) {
    return { ok: false, message: 'This quality is not available for download.' };
  }

  return enqueueVerifiedBrowserVariant({
    selection,
    option,
    requestContext: input.requestContext,
    pageUrl: input.pageUrl ?? null,
    contentIdentity: input.contentIdentity ?? null,
    isOfferCurrent: input.isOfferCurrent ?? (() => true),
  });
}
