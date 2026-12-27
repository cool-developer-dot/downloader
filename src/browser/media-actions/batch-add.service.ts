/**
 * Batch Add (#292): one link at a time through the existing direct analyzer (the same page fetch, extraction and
 * verification a pasted link gets — YouTube, private hosts, DRM and live are refused there as everywhere), and,
 * when it finds exactly one verified video, through the normal download path at the default quality
 * (`enqueueBrowserMediaDownload` → handoff → the engine's atomic duplicate check). Nothing is published to a tab.
 *
 * A link to any other file (a document, a picture, a song, an archive…) is saved as it is, like the browser does with
 * it (`plain-file-link.ts`); apps and programs are left for the browser, which asks first.
 */

import { sizeAllowed, type LinkRules } from '@/downloads/bulk/link-rules';
import type { PageFetchRequest, PageFetchResult } from '@modules/vidorax-media/src/VidoraMedia.types';
import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { buildBrowserUserAgent } from '@/browser/constants/user-agent';
import {
  BATCH_RETRY_DELAYS_MS,
  batchOutcomeFor,
  classifyIntakeLink,
  shouldRetryBatchCheck,
  type BatchOutcome,
} from '@/browser/services/link-intake';
import {
  engineLeavesFile,
  isTextFile,
  namesVideoFile,
  plainFileVerdict,
  type FirstRead,
  type PlainFileVerdict,
} from '@/browser/services/plain-file-link';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { startFtpDownload, type FtpStartOutcome } from '@/downloads/v2/ftp-download';
import { titleFromLink } from '@/downloads/v2/sign-in-download';
import { downloadWithSignIn } from '@/downloads/v2/sign-in-link';
import { ftpLinkWithoutCredentials, isFtpLink } from '@/downloads/v2/sources';
import { directOfferIdentity } from '@/media-detection/direct-analyzer/direct-offer-policy';
import {
  defaultDirectVerifierDeps,
  verifyDirectCandidates,
  type DirectOffer,
} from '@/media-detection/direct-analyzer/direct-verifier';
import { resolveSitePage } from '@/downloads/analyze/page-media';
import { analyzePastedLink } from '@/media-detection/direct-analyzer/resolve-direct-page';

import { enqueueBrowserMediaDownload } from './browser-media-download.service';
import { isIncognitoInFront } from '@/browser/incognito/incognito-state';

/** The same bounds the browser's direct analysis uses for a pasted link. */
const TAB_FETCH_TIMEOUT_MS = 6_000;
const OTHER_FETCH_TIMEOUT_MS = 8_000;
const PAGE_MAX_BYTES = 3 * 1024 * 1024;

export type BatchLinkResult = {
  url: string;
  outcome: BatchOutcome;
  /** The analyzer's status (`SUPPORTED`, `UNRESOLVED`, `PROTECTED`…) or the refusal, for the row's label. */
  detail: string;
  title: string | null;
  downloadId: string | null;
};

/** What a bulk source adds to a run: #505 rules (the size rule is checked here, once the source's size is known). */
export type BatchLinkOptions = {
  rules?: LinkRules | null;
  /** The name the source gave the video (a feed item's or a playlist entry's title); it beats a bare file name. */
  title?: string | null;
  /** #347: other links to the same file, given on the link's line; saved with the download it starts. */
  mirrors?: readonly string[];
};

export async function addLinkFromBatch(url: string, signal: AbortSignal, options: BatchLinkOptions = {}): Promise<BatchLinkResult> {
  const mirrors = options.mirrors ?? [];
  const verdict = classifyIntakeLink(url);
  if (verdict !== 'ok') {
    return { url, outcome: 'refused', detail: verdict.toUpperCase(), title: null, downloadId: null };
  }
  // #304: an FTP file goes straight to the engine (its bytes decide), never through a page.
  if (isFtpLink(url)) {
    const ftp = await startFtpDownload(getV2Engine(), url);
    return ftpBatchResult(url, ftp);
  }
  const result = await addPageLink(url, signal, options);
  if (result.downloadId && result.outcome === 'added' && mirrors.length > 0) {
    await saveMirrors(result.downloadId, mirrors);
  }
  return result;
}

/** #347: mirrors for a download Batch Add just started (the engine checks each before using it). */
async function saveMirrors(downloadId: string, mirrors: readonly string[]): Promise<void> {
  const engine = getV2Engine();
  if (!engine?.setDownloadMirrors) {
    return;
  }
  const valid = mirrors.filter((mirror) => classifyIntakeLink(mirror) === 'ok' && !isFtpLink(mirror));
  if (valid.length === 0) {
    return;
  }
  try {
    await engine.setDownloadMirrors(downloadId, valid);
  } catch {
    // A download that is not a single file (a stream) has no mirrors; it is still added.
  }
}

function ftpBatchResult(url: string, ftp: FtpStartOutcome): BatchLinkResult {
  const display = ftpLinkWithoutCredentials(url);
  switch (ftp.kind) {
    case 'started':
      return { url: display, outcome: 'added', detail: 'ENQUEUED', title: ftp.title, downloadId: ftp.downloadId };
    case 'duplicate':
      return {
        url: display,
        outcome: 'duplicate',
        detail: ftp.already === 'downloading' ? 'ALREADY_DOWNLOADING' : 'ALREADY_DOWNLOADED',
        title: null,
        downloadId: ftp.downloadId,
      };
    default:
      return {
        url: display,
        outcome: ftp.reason === 'network' ? 'needs-review' : 'refused',
        detail: `FTP_${ftp.reason.toUpperCase().replace(/-/g, '_')}`,
        title: null,
        downloadId: null,
      };
  }
}

async function addPageLink(url: string, signal: AbortSignal, options: BatchLinkOptions): Promise<BatchLinkResult> {
  const verdict = classifyIntakeLink(url);
  const engine = getV2Engine();
  if (!engine?.fetchPage) {
    return { url, outcome: 'needs-review', detail: 'UNAVAILABLE', title: null, downloadId: null };
  }

  // What the link itself turned out to be (the tab read; the desktop and player reads are about a page).
  let firstRead: FirstRead | null = null;
  const analyze = () => analyzePastedLink<DirectOffer>({
    url,
    signal,
    ports: {
      resolvePage: ({ url: asked, finalUrl, signal: resolveSignal }) => resolveSitePage({ url: asked, finalUrl, signal: resolveSignal }),
      fetchPage: async ({ url: pageUrl, mode, commitCookies }) => {
        const request: PageFetchRequest = {
          url: pageUrl,
          // Mobile reads use the WebView's own User-Agent (omitted); the desktop retry asks for the desktop site.
          userAgent: mode === 'desktop' ? buildBrowserUserAgent({ desktop: true }) : undefined,
          // B11: a link opened from an incognito tab is read without (and never stores) the normal profile's cookies.
          useSessionCookies: !isIncognitoInFront(),
          commitCookies: commitCookies && !isIncognitoInFront(),
          timeoutMs: mode === 'tab' ? TAB_FETCH_TIMEOUT_MS : OTHER_FETCH_TIMEOUT_MS,
          maxBytes: PAGE_MAX_BYTES,
        };
        const fetched = await engine.fetchPage!(request);
        if (mode !== 'tab') {
          return fetched;
        }
        // A video sent as a generic binary is still checked as a video: the engine reads its first bytes.
        if (fetched.kind === 'failure' && fetched.code === 'UNSUPPORTED_CONTENT' && namesVideoFile(url)) {
          firstRead = { kind: 'media', contentType: null };
          return { kind: 'media', finalUrl: url, status: 200, contentType: null, contentLength: null, redirects: fetched.redirects, elapsedMs: fetched.elapsedMs };
        }
        firstRead = firstReadOf(fetched);
        // A text file (`data.json`, `notes.txt`) is the file the user wants, not a page to look for a video in.
        return fetched.kind === 'document' && isTextFile(fetched.contentType, [fetched.finalUrl, url])
          ? { kind: 'failure', code: 'UNSUPPORTED_CONTENT', status: fetched.status, redirects: fetched.redirects, elapsedMs: fetched.elapsedMs }
          : fetched;
      },
      verify: ({ candidates, pageUrl, extraction, signal: verifySignal }) =>
        verifyDirectCandidates(
          {
            candidates,
            pageUrl,
            extraction,
            signal: verifySignal,
            mediaIdentity: directOfferIdentity(pageUrl) ?? `direct:${pageUrl}`,
          },
          defaultDirectVerifierDeps((request) => engine.probe(request)),
        ),
    },
  });

  let result = await analyze();
  // A transient failure (timeout, dropped connection) is checked again before the link is called "needs review".
  for (let attempt = 1; shouldRetryBatchCheck(result.status, attempt) && !signal.aborted; attempt += 1) {
    await abortableDelay(BATCH_RETRY_DELAYS_MS[attempt - 1]!, signal);
    if (signal.aborted) {
      break;
    }
    result = await analyze();
  }

  // #487: a password-protected file server whose login is saved: the file downloads with it.
  if (!signal.aborted && result.fetches.some((fetch) => fetch.status === 401)) {
    const { outcome, downloadId } = await downloadWithSignIn(url, { silent: true });
    if (outcome === 'started') return { url, outcome: 'added', detail: 'ENQUEUED', title: titleFromLink(url), downloadId };
    if (outcome === 'already_downloading' || outcome === 'already_downloaded') {
      return { url, outcome: 'duplicate', detail: outcome.toUpperCase(), title: titleFromLink(url), downloadId };
    }
  }

  const title = result.offer?.analysis.title ?? null;
  // The server says the link is gone (404 / 410): nothing to review in the browser, so it is not offered there.
  if (!signal.aborted && result.status === 'UNRESOLVED' && (result.reason === 'HTTP_404' || result.reason === 'HTTP_410')) {
    return { url, outcome: 'refused', detail: 'NOT_FOUND', title, downloadId: null };
  }
  if (!signal.aborted) {
    const file = plainFileVerdict({ url, finalUrl: result.finalUrl, read: firstRead, analysisStatus: result.status });
    const media = (firstRead as FirstRead | null)?.kind === 'media';
    if (file && (file.kind !== 'save' || !media || engineLeavesFile(await probeFile(result.finalUrl ?? url)))) {
      return addPlainFile(url, file);
    }
  }
  if (result.status !== 'SUPPORTED' || !result.offer || signal.aborted) {
    return {
      url,
      outcome: batchOutcomeFor({ verdict, analysisStatus: signal.aborted ? 'STALE' : result.status }),
      detail: result.status,
      title,
      downloadId: null,
    };
  }

  // #505: a size rule refuses a video whose size the check found outside it (an unknown size passes).
  const sizeBytes = Number(result.offer.analysis.fileSize ?? NaN);
  if (options.rules && !sizeAllowed(Number.isFinite(sizeBytes) ? sizeBytes : null, options.rules)) {
    return { url, outcome: 'refused', detail: 'SIZE_RULE', title, downloadId: null };
  }

  const pageUrl = result.finalUrl ?? url;
  const sourceTitle = options.title?.trim().slice(0, 300) || null;
  const enqueue = await enqueueBrowserMediaDownload({
    analysis: sourceTitle ? { ...result.offer.analysis, title: sourceTitle } : result.offer.analysis,
    requestContext: result.offer.requestContext,
    fingerprint: result.offer.variantIdentity,
    pageUrl,
    contentIdentity: directOfferIdentity(pageUrl),
    isOfferCurrent: () => !signal.aborted,
  });
  return {
    url,
    outcome: batchOutcomeFor({ verdict, analysisStatus: result.status, enqueue }),
    detail: enqueue.ok ? (enqueue.duplicate ?? 'ENQUEUED') : (enqueue.reason ?? 'ENQUEUE_REJECTED'),
    title,
    downloadId: enqueue.ok ? (enqueue.downloadId ?? null) : null,
  };
}

/** The engine's own look at a media file the video check refused; null when it could not look. */
async function probeFile(url: string) {
  const engine = getV2Engine();
  try {
    return engine ? await engine.probe({ url, request: { useCookies: !isIncognitoInFront() } }) : null;
  } catch {
    return null;
  }
}

function firstReadOf(fetched: PageFetchResult): FirstRead {
  if (fetched.kind !== 'failure') {
    return { kind: fetched.kind, contentType: fetched.contentType };
  }
  return { kind: fetched.code === 'UNSUPPORTED_CONTENT' ? 'other' : 'failed', contentType: null };
}

/** Saves a plain file through Android's DownloadManager (the phone's Downloads; Files lists it). */
async function addPlainFile(url: string, file: PlainFileVerdict): Promise<BatchLinkResult> {
  const result = (outcome: BatchOutcome, detail: string): BatchLinkResult => ({ url, outcome, detail, title: file.fileName, downloadId: null });
  if (file.kind === 'protected') {
    return result('refused', 'PROTECTED_FILE');
  }
  // An app or program needs the browser's warning; an incognito download needs that session's own cookies (B11).
  if (file.kind === 'confirm' || isIncognitoInFront()) {
    return result('needs-review', file.kind === 'confirm' ? 'PROGRAM_FILE' : 'UNRESOLVED');
  }
  const started = isVidoraWebAvailable() ? await getVidoraWeb().startSystemDownload(url, null, null, null).catch(() => false) : false;
  return started ? result('added', 'FILE_SAVED') : result('needs-review', 'UNAVAILABLE');
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });
}
