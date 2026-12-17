/**
 * The file name when the page in front is itself a file (`…/sample.wav`, `…/clip.ogv?x=1`), not a web page; else null.
 * Pure. Used to offer "Download file" when VidoraX can't keep that file as a video.
 */
import { kindOfExtension } from '@/files/file-extensions';

const PAGE_EXTENSIONS = new Set([
  'html', 'htm', 'xhtml', 'php', 'asp', 'aspx', 'jsp', 'jspx', 'cgi', 'shtml', 'phtml', 'do', 'action', 'jsf', 'cfm', 'pl',
]);

export function pageFileName(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const last = decodeURIComponent(parsed.pathname.split('/').pop() ?? '');
    const dot = last.lastIndexOf('.');
    if (dot <= 0) return null;
    const ext = last.slice(dot + 1).toLowerCase();
    return /^[a-z0-9]{1,5}$/.test(ext) && !PAGE_EXTENSIONS.has(ext) ? last : null;
  } catch {
    return null;
  }
}

/**
 * The page in front is a file the browser shows as it is — text, JSON, XML, a subtitle, an image — not a web page:
 * its document type (`document.contentType`) is neither HTML nor a video/audio one (those go to media detection).
 * Pure.
 */
export function isPlainFileContentType(contentType: string | null | undefined): boolean {
  const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!type || type === 'text/html' || type === 'application/xhtml+xml') return false;
  return !type.startsWith('video/') && !type.startsWith('audio/');
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  'text/plain': 'txt',
  'application/json': 'json',
  'text/xml': 'xml',
  'application/xml': 'xml',
  'text/css': 'css',
  'text/javascript': 'js',
  'application/javascript': 'js',
  'text/csv': 'csv',
  'text/markdown': 'md',
  'text/vtt': 'vtt',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/bmp': 'bmp',
};

/**
 * The name "Download file" offers for a page that is a plain file: the URL's own file name, else its last path
 * segment (or "download") with the extension its type implies. Pure.
 */
export function plainFilePageName(url: string | null | undefined, contentType: string | null | undefined): string | null {
  const named = pageFileName(url);
  if (named) return named;
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const last = decodeURIComponent(parsed.pathname.split('/').pop() ?? '').replace(/[\\/:*?"<>|]/g, '').trim();
    const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
    const extension = EXTENSION_BY_TYPE[type];
    const base = last || 'download';
    return extension && !base.toLowerCase().endsWith(`.${extension}`) ? `${base}.${extension}` : base;
  } catch {
    return null;
  }
}

/** Text formats with no Files tile that a browser shows as text: playlists, scripts, fonts' metrics, keys, 3D/CAD. */
const TEXT_FILE_EXTENSIONS = new Set([
  'pls', 'xspf', 'bat', 'cmd', 'sh', 'ps1', 'py', 'afm', 'bdf', 'pem', 'crt', 'cer', 'reg', 'url', 'meta4', 'ma',
  'step', 'stp', 'iges', 'igs', 'obj', 'mtl', 'stl', 'ply', 'dae', 'gltf', 'skp', 'webmanifest', 'metalink',
]);

/**
 * When a page never reported its type (a host whose `Content-Security-Policy: sandbox` stops every script, as
 * raw.githubusercontent.com does): its address names a picture, a document or a text file the browser shows as it is.
 * Video and audio stay with media detection. Pure.
 */
export function isPlainFileUrl(url: string | null | undefined): boolean {
  // Longer than pageFileName's five letters for the text formats named above (`site.webmanifest`).
  const name = pageFileName(url) ?? longExtensionFileName(url);
  if (!name) return false;
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const kind = kindOfExtension(extension);
  return kind === 'image' || kind === 'doc' || TEXT_FILE_EXTENSIONS.has(extension);
}

function longExtensionFileName(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const last = decodeURIComponent(parsed.pathname.split('/').pop() ?? '');
    const dot = last.lastIndexOf('.');
    return dot > 0 && TEXT_FILE_EXTENSIONS.has(last.slice(dot + 1).toLowerCase()) ? last : null;
  } catch {
    return null;
  }
}
