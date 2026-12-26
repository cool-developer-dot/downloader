/**
 * Batch Add: what a pasted link is when the video check did not take it. A link to a file itself (a PDF, a picture, a
 * song, an archive, a video type the engine can't keep) is saved to the phone's Downloads, as the browser does with
 * the same link; a web page stays "needs review". Pure.
 */

import {
  assessDownloadDanger,
  fileExtension,
  fileNameFromUrl,
  PROTECTED_EXTENSIONS,
} from '@/media-detection/adapters/dangerous-download';
import { kindOfExtension } from '@/files/file-extensions';

/** What the first read of the link found. `media` and `other` are files; a `document` is text of some kind. */
export type FirstRead = { kind: 'document' | 'media' | 'other' | 'failed'; contentType: string | null };

export type PlainFileVerdict =
  /** A file: save it. */
  | { kind: 'save'; fileName: string }
  /** An app or a program (H17): only after the browser's own warning. */
  | { kind: 'confirm'; fileName: string }
  /** A store-protected file (Formats guide part 6): never downloaded. */
  | { kind: 'protected'; fileName: string };

const PAGE_EXTENSIONS = new Set(['html', 'htm', 'xhtml', 'shtml', 'php', 'asp', 'aspx', 'jsp', 'jspx', 'cgi', 'do', 'action']);
const PAGE_TYPES = new Set(['text/html', 'application/xhtml+xml']);

function mimeOf(contentType: string | null): string {
  return (contentType ?? '').split(';')[0]!.trim().toLowerCase();
}

/** The name of the file a link names (`…/report.pdf`), or null for a link that names a page or nothing. */
function namedFile(url: string): string | null {
  const name = fileNameFromUrl(url);
  const extension = fileExtension(name);
  // Letters and digits only: `v1.0.2` or `watch.some-title` are not file types.
  if (!name || !extension || !/^(?=.*[a-z])[a-z0-9]{1,12}$/.test(extension) || PAGE_EXTENSIONS.has(extension)) {
    return null;
  }
  return name;
}

/** A link as a list row shows it: the file it names, else its site and path without the query. */
export function shortLink(url: string): string {
  const name = namedFile(url);
  if (name) {
    return name;
  }
  const match = /^\w+:\/\/(?:www\.)?([^/?#]+)([^?#]*)/.exec(url);
  return match ? `${match[1]}${match[2] === '/' ? '' : match[2]}` : url;
}

/** Text that is a file (`notes.txt`, `data.json`), not a page: its type is not a page's and its link names a file. */
export function isTextFile(contentType: string | null, urls: readonly string[]): boolean {
  const mime = mimeOf(contentType);
  return mime !== '' && !PAGE_TYPES.has(mime) && urls.some((url) => namedFile(url) != null);
}

/** Outcomes that are never "this is just another kind of file". */
const NOT_A_FILE_PROBLEM = new Set(['PROTECTED', 'LIVE_UNSUPPORTED', 'STALE', 'SUPPORTED']);

/**
 * The engine's reasons for which a file that did answer is not saved as it is: it is protected, live, or the server
 * stopped answering (a video must not end up as a plain file because the network dropped for a moment).
 */
const KEEP_OUTCOME_REASONS = new Set(['DRM_PROTECTED', 'LIVE_UNSUPPORTED', 'NETWORK', 'HTTP_ERROR', 'HTTP_403', 'HTTP_404', 'POLICY_BLOCKED', 'UNSAFE_URL']);

/** Whether a media file the video check refused may be saved as a plain file, from the engine's own probe of it. */
export function engineLeavesFile(probe: { ok: true } | { ok: false; reason: string; disguisedAs?: unknown } | null): boolean {
  if (!probe) {
    return false;
  }
  return probe.ok || (!KEEP_OUTCOME_REASONS.has(probe.reason) && !probe.disguisedAs);
}

/** A link the server sends without saying it is a video, though its name does (`clip.vob` as a generic binary). */
export function namesVideoFile(url: string): boolean {
  const extension = fileExtension(namedFile(url));
  return extension != null && kindOfExtension(extension) === 'video';
}

/** Null: not a plain file, so the link keeps the outcome the check gave it. */
export function plainFileVerdict(input: {
  url: string;
  finalUrl: string | null;
  read: FirstRead | null;
  analysisStatus: string;
}): PlainFileVerdict | null {
  const { read } = input;
  if (!read || read.kind === 'failed' || NOT_A_FILE_PROBLEM.has(input.analysisStatus)) {
    return null;
  }
  const urls = input.finalUrl && input.finalUrl !== input.url ? [input.finalUrl, input.url] : [input.url];
  const mime = mimeOf(read.contentType);
  if (/mpegurl|dash\+xml|mpeg\.dash/.test(mime)) {
    return null; // A stream's playlist: saving the text would not save the video.
  }
  if (read.kind === 'document' && !isTextFile(read.contentType, urls)) {
    return null;
  }
  const fileName = urls.map(namedFile).find((name): name is string => name != null);
  // Without a name the type is unknown here; the browser gets it from the server and decides (with its warning).
  if (!fileName) {
    return null;
  }
  const extension = fileExtension(fileName);
  if (extension && PROTECTED_EXTENSIONS.includes(extension)) {
    return { kind: 'protected', fileName };
  }
  const dangerous = urls.some((url) => assessDownloadDanger({ url, contentDisposition: null, mimeType: read.contentType }).dangerous);
  return dangerous ? { kind: 'confirm', fileName } : { kind: 'save', fileName };
}
