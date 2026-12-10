/**
 * F12 (#835 MIME type): what kind of file a library item is, from its MIME type and, when that is empty or generic,
 * its extension. Pure: the Files tab's type tiles, icons, filters and the Storage page all read it.
 */

import { kindOfExtension } from '@/files/file-extensions';

export type FileType = 'video' | 'audio' | 'image' | 'doc' | 'archive' | 'apk' | 'other';

export const FILE_TYPES: readonly FileType[] = ['video', 'audio', 'image', 'doc', 'archive', 'apk', 'other'];

const APK_MIME = 'application/vnd.android.package-archive';

/** Video files whose MIME type is not `video/…`: streaming manifests, RealMedia, MXF, Flash. */
const VIDEO_MIMES = new Set([
  'application/x-mpegurl',
  'application/vnd.apple.mpegurl',
  'application/dash+xml',
  'application/mp2t',
  'application/vnd.rn-realmedia',
  'application/vnd.rn-realmedia-vbr',
  'application/mxf',
  'application/x-shockwave-flash',
]);

/** MIME types that say nothing about the content: decide by extension instead. */
const GENERIC_MIMES = new Set(['', 'application/octet-stream', 'binary/octet-stream', 'application/unknown', 'application/download', 'application/force-download']);

const DOC_MIMES = new Set([
  'application/pdf',
  'application/epub+zip',
  'application/rtf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/json',
  'application/xml',
]);

const ARCHIVE_MIMES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/x-7z-compressed',
  'application/x-tar',
  'application/gzip',
  'application/x-gzip',
  'application/x-bzip2',
  'application/x-xz',
]);

/** The lower-case extension without the dot ("" when there is none; a name that is only ".mp4" has none). */
export function extensionOf(fileName: string): string {
  const name = fileName.trim();
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) {
    return '';
  }
  return name.slice(dot + 1).toLowerCase();
}

function fromMime(mime: string): FileType | null {
  if (GENERIC_MIMES.has(mime)) {
    return null;
  }
  if (mime === APK_MIME) {
    return 'apk';
  }
  if (mime.startsWith('video/') || VIDEO_MIMES.has(mime)) {
    return 'video';
  }
  if (mime.startsWith('audio/')) {
    return 'audio';
  }
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime.startsWith('text/') || DOC_MIMES.has(mime) || mime.startsWith('application/vnd.openxmlformats-officedocument.')) {
    return 'doc';
  }
  if (ARCHIVE_MIMES.has(mime)) {
    return 'archive';
  }
  return null;
}

export function fileTypeOf(mime: string | null | undefined, fileName: string): FileType {
  const cleanMime = (mime ?? '').split(';')[0]!.trim().toLowerCase();
  return fromMime(cleanMime) ?? kindOfExtension(extensionOf(fileName)) ?? 'other';
}
