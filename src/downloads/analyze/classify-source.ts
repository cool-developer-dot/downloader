/**
 * What a link's first response is, decided in layers that each fall through to the next:
 *   the bytes (a playlist, a manifest, a container signature) → the Content-Type → the file name's extension.
 * The bytes win because labels lie: an extensionless CDN path is `application/octet-stream`, a manifest is served as
 * `text/plain`, a page is served for a file that moved. No network, no React Native: testable on its own.
 */

import type { MediaAnalysisContainer } from '@/api/types';
import { sniffMediaSignature } from '@/downloads/engine/media-signature';
import { isSmoothManifestUrl } from '@/media-detection/parsers/smooth.parser';
import { normalizeVideoMime, videoFormatFromExtension, videoFormatFromMime } from '@/media-detection/resource/video-resource';

export type SourceClass =
  | { type: 'hls'; evidence: SourceEvidence }
  | { type: 'dash'; evidence: SourceEvidence }
  /** A web page, or a JSON/XML document: not a media file. `mimeType` is what the page said it was. */
  | { type: 'page'; mimeType: string }
  | { type: 'media'; mediaType: 'video' | 'audio'; container: MediaAnalysisContainer; mimeType: string | null; evidence: SourceEvidence }
  | { type: 'unknown' };

export type SourceEvidence = 'bytes' | 'content-type' | 'extension';

const AUDIO_EXTENSIONS: Record<string, MediaAnalysisContainer> = {
  mp3: 'mp3',
  m4a: 'm4a',
  m4b: 'm4a',
  aac: 'aac',
  ogg: 'ogg',
  oga: 'ogg',
  opus: 'opus',
  wav: 'wav',
  flac: 'flac',
};

const AUDIO_MIME: Record<string, MediaAnalysisContainer> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/aacp': 'aac',
  'audio/ogg': 'ogg',
  'application/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
};

const VIDEO_EXTENSION_CONTAINER: Record<string, MediaAnalysisContainer> = {
  mp4: 'mp4',
  m4v: 'm4v',
  f4v: 'mp4',
  mov: 'mov',
  webm: 'webm',
  mkv: 'mkv',
  flv: 'flv',
  avi: 'avi',
  divx: 'avi',
  wmv: 'wmv',
  mpg: 'mpg',
  mpeg: 'mpg',
  vob: 'mpg',
  '3gp': 'mp4',
  '3g2': 'mp4',
  ogv: 'ogg',
  ts: 'ts',
};

const VIDEO_MIME_CONTAINER: Record<string, MediaAnalysisContainer> = {
  'video/mp4': 'mp4',
  'application/mp4': 'mp4',
  'video/x-m4v': 'm4v',
  'video/x-f4v': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/matroska': 'mkv',
  'video/x-flv': 'flv',
  'video/x-msvideo': 'avi',
  'video/avi': 'avi',
  'video/x-ms-wmv': 'wmv',
  'video/mpeg': 'mpg',
  'video/mp2t': 'ts',
  'video/3gpp': 'mp4',
  'video/3gpp2': 'mp4',
  'video/ogg': 'ogg',
};

/** The type a container is served as. */
const CONTAINER_MIME: Partial<Record<MediaAnalysisContainer, string>> = {
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  flv: 'video/x-flv',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  mpg: 'video/mpeg',
  ts: 'video/mp2t',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  flac: 'audio/flac',
};

export function mimeForContainer(container: MediaAnalysisContainer): string | null {
  return CONTAINER_MIME[container] ?? null;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < Math.min(bytes.length, start + length); i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

/**
 * UTF-16 text (Microsoft's tools write Smooth Streaming manifests so) with every other, empty byte left out, so it reads
 * as the ASCII it is. Any other body as it is.
 */
function withoutUtf16(bytes: Uint8Array): Uint8Array {
  const marked = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const start = marked ? 2 : 0;
  const emptyFrom = (first: number) => [first, first + 2, first + 4].every((at) => bytes[at] === 0);
  const littleEndian = bytes[start] === 0x3c && emptyFrom(start + 1);
  const bigEndian = bytes[start + 1] === 0x3c && emptyFrom(start);
  if (!littleEndian && !bigEndian) {
    return bytes;
  }
  return bytes.slice(littleEndian ? start : start + 1).filter((_, index) => index % 2 === 0);
}

/** The leading text of a body, lowercased: a UTF-8 BOM and leading blanks skipped. */
function leadingText(bytes: Uint8Array, length = 2048): string {
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  return ascii(bytes, start, length).trimStart().toLowerCase();
}

function looksLikeText(bytes: Uint8Array): boolean {
  const sample = Math.min(bytes.length, 256);
  for (let i = 0; i < sample; i += 1) {
    const b = bytes[i]!;
    if (b === 0 || (b < 9) || (b > 13 && b < 32)) {
      return false;
    }
  }
  return sample > 0;
}

/** Audio signatures the video sniffer does not cover: Ogg, FLAC, WAVE, ADTS AAC and an M4A's `ftyp` brand. */
function audioContainerOfBytes(bytes: Uint8Array): MediaAnalysisContainer | null {
  if (bytes.length < 4) return null;
  const head = ascii(bytes, 0, 4);
  if (head === 'OggS') return ascii(bytes, 0, 128).includes('OpusHead') ? 'opus' : 'ogg';
  if (head === 'fLaC') return 'flac';
  if (head === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') return 'wav';
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4).trim();
    if (brand === 'M4A' || brand === 'M4B' || brand === 'M4P') return 'm4a';
  }
  // ADTS: 12 sync bits, layer 00.
  if (bytes[0] === 0xff && (bytes[1]! & 0xf6) === 0xf0) return 'aac';
  return null;
}

function extensionOf(url: string, contentDisposition: string | null | undefined): string | null {
  const fromName = (name: string | null | undefined): string | null => {
    const last = name?.split('/').pop() ?? '';
    const dot = last.lastIndexOf('.');
    if (dot < 0 || dot === last.length - 1) return null;
    const ext = last.slice(dot + 1).toLowerCase();
    return /^[a-z0-9]{1,5}$/.test(ext) ? ext : null;
  };
  try {
    const fromUrl = fromName(new URL(url).pathname);
    if (fromUrl) return fromUrl;
  } catch {
    // fall through
  }
  const disposition = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(contentDisposition ?? '')?.[1];
  if (!disposition) return null;
  try {
    return fromName(decodeURIComponent(disposition));
  } catch {
    return fromName(disposition);
  }
}

export function classifySource(input: {
  url: string;
  contentType?: string | null;
  contentDisposition?: string | null;
  prefix?: Uint8Array | null;
}): SourceClass {
  const prefix = withoutUtf16(input.prefix ?? new Uint8Array(0));
  const mime = normalizeVideoMime(input.contentType);

  // 1. The bytes. A body of printable text is markup or a message, never a container: it skips the binary sniff.
  const isText = prefix.length > 0 && looksLikeText(prefix);
  if (isText) {
    const text = leadingText(prefix);
    if (text.startsWith('#extm3u')) return { type: 'hls', evidence: 'bytes' };
    if (/^(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:mpd|smoothstreamingmedia)[\s>]/.test(text)) return { type: 'dash', evidence: 'bytes' };
    if (text.startsWith('<!doctype html') || text.startsWith('<html') || text.startsWith('<head') || text.startsWith('<body')) {
      return { type: 'page', mimeType: mime && /html/.test(mime) ? mime : 'text/html' };
    }
    if (text.startsWith('{') || text.startsWith('[')) return { type: 'page', mimeType: 'application/json' };
    if (text.startsWith('<?xml') || text.startsWith('<')) return { type: 'page', mimeType: mime ?? 'application/xml' };
  }
  if (!isText && prefix.length >= 12) {
    const audio = audioContainerOfBytes(prefix);
    if (audio) {
      return { type: 'media', mediaType: 'audio', container: audio, mimeType: mimeForContainer(audio), evidence: 'bytes' };
    }
    const signature = sniffMediaSignature(prefix);
    if (signature.ok) {
      const container = signature.kind === 'mp3' ? 'mp3' : (signature.kind as MediaAnalysisContainer);
      if (container === 'mp3') {
        return { type: 'media', mediaType: 'audio', container, mimeType: 'audio/mpeg', evidence: 'bytes' };
      }
      return { type: 'media', mediaType: 'video', container, mimeType: mimeForContainer(container), evidence: 'bytes' };
    }
  }

  // 2. The Content-Type.
  if (mime) {
    if (/mpegurl/.test(mime) || videoFormatFromMime(mime) === 'hls') return { type: 'hls', evidence: 'content-type' };
    if (/dash\+xml|mpeg\.dash|ms-sstr\+xml/.test(mime)) return { type: 'dash', evidence: 'content-type' };
    const audio = AUDIO_MIME[mime];
    if (audio) return { type: 'media', mediaType: 'audio', container: audio, mimeType: mime, evidence: 'content-type' };
    const video = VIDEO_MIME_CONTAINER[mime];
    if (video) return { type: 'media', mediaType: 'video', container: video, mimeType: mime, evidence: 'content-type' };
    if (/^(?:text\/html|application\/xhtml\+xml)/.test(mime)) return { type: 'page', mimeType: mime };
    if (/(?:\/|\+)json$/.test(mime) || mime === 'application/xml' || mime === 'text/xml') return { type: 'page', mimeType: mime };
  }

  // 3. The extension (URL path, else the Content-Disposition file name).
  if (isSmoothManifestUrl(input.url)) return { type: 'dash', evidence: 'extension' };
  const extension = extensionOf(input.url, input.contentDisposition);
  if (extension) {
    if (extension === 'm3u8' || extension === 'm3u' || videoFormatFromExtension(extension) === 'hls') return { type: 'hls', evidence: 'extension' };
    if (extension === 'mpd') return { type: 'dash', evidence: 'extension' };
    const audio = AUDIO_EXTENSIONS[extension];
    if (audio) return { type: 'media', mediaType: 'audio', container: audio, mimeType: mimeForContainer(audio), evidence: 'extension' };
    const video = VIDEO_EXTENSION_CONTAINER[extension];
    if (video) return { type: 'media', mediaType: 'video', container: video, mimeType: mimeForContainer(video), evidence: 'extension' };
  }

  // Any other video/* or audio/* type is still media, of a container this app does not name.
  if (mime?.startsWith('video/')) return { type: 'media', mediaType: 'video', container: 'unknown', mimeType: mime, evidence: 'content-type' };
  if (mime?.startsWith('audio/')) return { type: 'media', mediaType: 'audio', container: 'unknown', mimeType: mime, evidence: 'content-type' };
  return { type: 'unknown' };
}
