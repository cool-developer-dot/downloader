import { Platform } from 'react-native';

import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';
import type { NetworkMediaBatchEvent, WebDownloadEvent } from '@modules/vidorax-web';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { toV2RequestContext } from '@/downloads/v2/enqueue-request';

import { EXTENSION_TO_MIME } from '../constants';
import { logGeneralNetworkTrace } from '../general-media/general-media-diagnostics';
import { recordPipelineOutcome } from '../pipeline/pipeline-outcome';
import { buildMediaRequestContextSync } from '../services/request-context.service';
import { routeRiskyDownload } from './dangerous-download';
import { confirmSystemDownload, showProtectedDownloadNotice } from './dangerous-download-dialog';
import { resolveNativeObservationScope } from './native-observation-scope';
import {
  nativeCandidateEventFromObservation,
  nativeCandidateFromWebDownload,
  processNativeMediaCandidateEvent,
  resetNativeNetworkContractForTests,
  type NativeMediaCandidate,
  type NativeMediaCandidateEvent,
} from './native-network.contract';
import { notifyIncognitoDownload } from '@/browser/incognito/incognito-state';
import { notifyDownloadTaken } from '@/browser/webview/download-taken';

export type { NativeMediaCandidate, NativeMediaCandidateEvent };
export { processNativeMediaCandidateEvent } from './native-network.contract';

let subscription: { remove: () => void } | null = null;
let downloadSubscription: { remove: () => void } | null = null;
let systemDownloadSubscription: { remove: () => void } | null = null;
let candidateHandler: ((candidate: NativeMediaCandidate) => void) | null =
  null;

export function setNativeCandidateHandler(
  handler: ((candidate: NativeMediaCandidate) => void) | null,
): void {
  candidateHandler = handler;
}

/**
 * Subscribe to VidoraWeb's passive WebView / ServiceWorker request observations
 * (patched react-native-webview shouldInterceptRequest). Never alters responses.
 */
export function startNativeNetworkObservation(): void {
  if (Platform.OS !== 'android') {
    return;
  }

  stopNativeNetworkObservation();

  const available = isVidoraWebAvailable();
  logGeneralNetworkTrace('OBSERVER_STARTED', {
    modulePresent: available,
    observationSource: 'vidora-web',
  });
  if (!available) {
    return;
  }

  try {
    const web = getVidoraWeb();
    // The first listener makes the native observer start emitting.
    subscription = web.addListener('onNetworkMedia', handleNativeBatch);
    // Listening makes the WebView hand video downloads to detection instead of Android's DownloadManager.
    downloadSubscription = web.addListener('onWebDownload', (event) => {
      void handleWebDownload(event);
    });
    web.setNetworkObservationEnabled(true);
  } catch {
    subscription = null;
    downloadSubscription = null;
  }
  try {
    // Ordinary files go straight to Android's DownloadManager; the tab that asked still has to stop waiting.
    systemDownloadSubscription = getVidoraWeb().addListener('onSystemDownload', (event) => notifyDownloadTaken(event.viewTag, 'file'));
  } catch {
    systemDownloadSubscription = null; // A native build from before the event.
  }
}

export function stopNativeNetworkObservation(): void {
  subscription?.remove();
  subscription = null;
  downloadSubscription?.remove();
  downloadSubscription = null;
  systemDownloadSubscription?.remove();
  systemDownloadSubscription = null;
  if (isVidoraWebAvailable()) {
    try {
      getVidoraWeb().setNetworkObservationEnabled(false);
    } catch {
      // ignore
    }
  }
  resetNativeNetworkContractForTests();
}

function handleNativeBatch(event: NetworkMediaBatchEvent): void {
  for (const observation of event?.observations ?? []) {
    const candidate = processNativeMediaCandidateEvent(
      nativeCandidateEventFromObservation(observation),
    );
    if (candidate && candidateHandler) {
      candidateHandler(candidate);
    }
  }
}

const DISPOSITION_FILE_NAME = /filename\*?\s*=\s*(?:[\w-]+'[\w-]*')?"?([^";]+)"?/i;
const HLS_MIME = 'application/vnd.apple.mpegurl';
const DASH_MIME = 'application/dash+xml';

function extensionOf(name: string | null | undefined): string | null {
  const file = name?.split(/[?#]/)[0]?.split('/').pop() ?? '';
  const dot = file.lastIndexOf('.');
  return dot >= 0 ? file.slice(dot + 1).toLowerCase() : null;
}

/** The video type of a claimed download from its response type or its file name; null when neither says. */
function mimeOfWebDownload(event: WebDownloadEvent): string | null {
  if (event.hint === 'manifest-hls') {
    return HLS_MIME;
  }
  if (event.hint === 'manifest-dash') {
    return DASH_MIME;
  }
  const type = event.mimeType?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (type.startsWith('video/')) {
    return type;
  }
  const named = extensionOf(DISPOSITION_FILE_NAME.exec(event.contentDisposition ?? '')?.[1]) ?? extensionOf(event.url);
  const mime = named ? EXTENSION_TO_MIME[named] : undefined;
  return mime?.startsWith('video/') ? mime : null;
}

/**
 * A generic binary with no usable name is only a video if the engine's own classifier (which sniffs the first bytes)
 * says so. Anything else — not media, audio, unreachable — is not ours.
 */
async function identifyUnnamedDownload(event: WebDownloadEvent): Promise<string | null> {
  const engine = getV2Engine();
  const scope = resolveNativeObservationScope({
    webViewId: event.viewTag,
    parentViewId: event.viewTag,
    observedAt: Date.now(),
  });
  if (!engine || !scope) {
    return null;
  }
  try {
    const context = buildMediaRequestContextSync({
      mediaUrl: event.url,
      pageUrl: scope.pageUrl,
      userAgent: event.userAgent,
    });
    const result = await engine.probe({ url: event.url, request: toV2RequestContext(context, scope.pageUrl) });
    if (!result.ok) {
      return null;
    }
    if (result.kind === 'hls') {
      return HLS_MIME;
    }
    if (result.kind === 'dash') {
      return DASH_MIME;
    }
    const type = result.contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
    return type.startsWith('video/') ? type : (EXTENSION_TO_MIME[result.container] ?? 'video/mp4');
  } catch {
    return null;
  }
}

/**
 * Formats guide: why the engine may refuse a video file the user asked to download, for which the file is saved as it
 * is instead (a protected file never; a network or HTTP problem goes on to the usual offer, which reports it).
 */
const SAVE_AS_FILE_REASONS: ReadonlySet<string> = new Set(['UNSUPPORTED_FORMAT', 'NOT_MEDIA', 'VIDEO_TRACK_MISSING']);

/**
 * Formats guide: a video file the user asked to download (a link sent as an attachment) that VidoraX's download
 * engine cannot keep — DV, IVF, raw H.264/H.265, Y4M, M2V, Ogg video, sound with no picture — was dropped without a
 * word (no offer, no file). The engine's own probe decides; such a file is saved to the phone's Downloads as it is,
 * like any other file (Files lists it). False when the engine or the tab is unknown, or the probe could not run.
 */
async function engineRefusesWebDownload(event: WebDownloadEvent): Promise<boolean> {
  const engine = getV2Engine();
  const scope = resolveNativeObservationScope({
    webViewId: event.viewTag,
    parentViewId: event.viewTag,
    observedAt: Date.now(),
  });
  if (!engine || !scope) {
    return false;
  }
  try {
    const context = buildMediaRequestContextSync({
      mediaUrl: event.url,
      pageUrl: scope.pageUrl,
      userAgent: event.userAgent,
    });
    const result = await engine.probe({ url: event.url, request: toV2RequestContext(context, scope.pageUrl) });
    // A program named like a video (P8 #461) keeps its own warning path.
    return !result.ok && SAVE_AS_FILE_REASONS.has(result.reason) && !result.disguisedAs;
  } catch {
    return false;
  }
}

/**
 * B17 #280: a file the user asked to download (a long-pressed image) through the same system-download handoff as
 * the WebView's own downloads (B11: an incognito tab's session cookies). No download rule changes.
 */
export function downloadThroughSystem(input: { url: string; userAgent: string; viewTag: number; webProfile?: string | null }): Promise<void> {
  return handOffToSystemDownloader(
    {
      viewTag: input.viewTag,
      url: input.url,
      userAgent: input.userAgent,
      contentDisposition: null,
      mimeType: null,
      contentLength: null,
      hint: 'unknown',
      ...(input.webProfile ? { webProfile: input.webProfile } : {}),
    },
    'download_image',
  );
}

async function handOffToSystemDownloader(event: WebDownloadEvent, reason: string): Promise<void> {
  logGeneralNetworkTrace('RESOURCE_REJECTED', {
    rejectionReason: reason,
    acceptedIntoIngest: false,
    observationSource: 'webview-download',
  });
  try {
    // B11: from an incognito tab, DownloadManager gets that session's cookies (never another profile's).
    if (event.webProfile) {
      const web = getVidoraWeb();
      const started = web.startSystemDownloadInProfile
        ? await web.startSystemDownloadInProfile(
            event.url,
            event.userAgent,
            event.contentDisposition,
            event.mimeType,
            event.webProfile,
          )
        : false;
      if (started) notifyIncognitoDownload();
      return;
    }
    await getVidoraWeb().startSystemDownload(event.url, event.userAgent, event.contentDisposition, event.mimeType);
  } catch {
    // The system downloader could not be reached; nothing else can take the file.
  }
}

/**
 * VidoraWeb claimed a download that looks like a video (see `WebDownloadEvent`). It becomes a candidate of the tab
 * that asked for it and goes through the same correlation → verification → offer as every other source, so a pasted
 * DASH manifest or MOV file gets its "Video available" — or an explicit refusal — instead of landing unseen in the
 * phone's Downloads folder. What turns out not to be a video, or has no tab, goes back to the system downloader.
 */
export async function handleWebDownload(event: WebDownloadEvent): Promise<void> {
  if (event.hint === 'pdf' || event.hint === 'protected' || event.hint === 'risky') {
    notifyDownloadTaken(event.viewTag, 'file');
  }
  if (event.hint === 'pdf') {
    // B17 #265: a PDF, sent here only for the open choice; Download hands it to the system downloader as before.
    const { routePdfDownload } = await import('@/browser/capture/pdf.service');
    await routePdfDownload(event, () => handOffToSystemDownloader(event, 'download_pdf'));
    return;
  }
  if (event.hint === 'protected') {
    // Formats guide part 6: an always-protected (DRM) file; the native side never downloads it.
    logGeneralNetworkTrace('RESOURCE_REJECTED', {
      rejectionReason: 'download_protected',
      acceptedIntoIngest: false,
      observationSource: 'webview-download',
    });
    await showProtectedDownloadNotice(event);
    return;
  }
  if (event.hint === 'risky') {
    // H17: an app or program file, routed here natively only for the warning; never a video candidate.
    await routeRiskyDownload(event, confirmSystemDownload, () => handOffToSystemDownloader(event, 'download_risky'));
    return;
  }
  if (event.hint === 'progressive' && (await engineRefusesWebDownload(event))) {
    notifyDownloadTaken(event.viewTag, 'file');
    if (!(await confirmSystemDownload(event))) {
      return;
    }
    await handOffToSystemDownloader(event, 'download_not_keepable');
    return;
  }
  const observedAt = Date.now();
  const mimeType = event.hint === 'unknown' ? await identifyUnnamedDownload(event) : mimeOfWebDownload(event);
  if (event.hint === 'unknown' && !mimeType) {
    notifyDownloadTaken(event.viewTag, 'file');
    if (!(await confirmSystemDownload(event))) {
      return;
    }
    await handOffToSystemDownloader(event, 'download_not_video');
    return;
  }
  const candidate = nativeCandidateFromWebDownload({ viewTag: event.viewTag, url: event.url, mimeType, observedAt });
  notifyDownloadTaken(event.viewTag, candidate && candidateHandler ? 'video' : 'file');
  if (!candidate || !candidateHandler) {
    if (!(await confirmSystemDownload(event))) {
      return;
    }
    await handOffToSystemDownloader(event, 'download_without_owner');
    return;
  }
  recordPipelineOutcome({
    tabId: candidate.tabId ?? null,
    pageUrl: candidate.pageUrl ?? null,
    mediaUrl: candidate.url,
    stage: 'webview',
    outcome: 'OBSERVED',
    reason: 'USER_REQUESTED_DOWNLOAD',
  });
  candidateHandler(candidate);
}

export function resetNativeNetworkAdapterForTests(): void {
  resetNativeNetworkContractForTests();
  candidateHandler = null;
  subscription = null;
  downloadSubscription = null;
}
