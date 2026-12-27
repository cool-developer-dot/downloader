/**
 * Files made in VidoraX itself: a copy, a new text file, a ZIP and what came out of one, an edited picture. Their ids
 * start with `local:`, and in the Files lists they have the shape of a library item. Pure.
 */
import { fileTypeOf } from '@/files/engine/file-types';
import type { MediaLibraryItem } from '@/library/types';

const PREFIX = 'local:';

export type LocalFileVersion = { at: number; sizeBytes: number };
export type LocalFile = {
  id: string;
  name: string;
  mimeType: string | null;
  folderId: string | null;
  sizeBytes: number;
  createdAt: number;
  modifiedAt: number;
  favorite: boolean;
  /** Earlier contents, newest first (#959). */
  versions: LocalFileVersion[];
};

export function isLocalFileId(id: string | null | undefined): id is string {
  return typeof id === 'string' && id.startsWith(PREFIX);
}

export function newLocalFileId(now: number, random: string): string {
  return `${PREFIX}${now.toString(36)}-${random}`;
}

/** The folder name a file's contents are in: its id without the colon. */
export function localFolderName(id: string): string {
  return id.slice(PREFIX.length).replace(/[^A-Za-z0-9_-]/g, '_');
}

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/x-msvideo', '3gp': 'video/3gpp', ts: 'video/mp2t',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/opus', wav: 'audio/wav', flac: 'audio/flac',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', avif: 'image/avif',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', htm: 'text/html', json: 'application/json', xml: 'text/xml', epub: 'application/epub+zip',
  srt: 'application/x-subrip', vtt: 'text/vtt', zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip', apk: 'application/vnd.android.package-archive',
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

export function mimeOfName(name: string): string | null {
  return MIME[extensionOf(name)] ?? null;
}

/** "notes.txt" → "notes (2).txt" while a name in the folder is the same (capitals don't matter). */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((other) => other.toLocaleLowerCase()));
  if (!used.has(name.toLocaleLowerCase())) return name;
  const extension = extensionOf(name);
  const base = extension ? name.slice(0, -extension.length - 1) : name;
  for (let n = 2; ; n += 1) {
    const next = `${base} (${n})${extension ? `.${extension}` : ''}`;
    if (!used.has(next.toLocaleLowerCase())) return next;
  }
}

/** A name Android and other phones accept. */
export function cleanName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\u0000-\u001f/\\:*?"<>|]/g, '_').trim().slice(0, 120);
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback;
}

export function localFileToItem(file: LocalFile, uri: string): MediaLibraryItem {
  const extension = extensionOf(file.name);
  return {
    id: file.id,
    downloadId: file.id,
    displayName: extension ? file.name.slice(0, -extension.length - 1) : file.name,
    fileName: file.name,
    mimeType: file.mimeType,
    fileSize: String(file.sizeBytes),
    quality: null,
    resolution: null,
    bitrate: null,
    duration: null,
    downloadedAt: new Date(file.modifiedAt).toISOString(),
    favorite: file.favorite,
    folderId: file.folderId,
    folderName: null,
    localAvailability: 'available',
    thumbnailUri: ['image', 'video'].includes(fileTypeOf(file.mimeType, file.name)) ? uri : null,
    lastPlayedAt: null,
    progressPercent: null,
    positionSeconds: null,
    completed: false,
  };
}

export function normalizeLocalFiles(value: unknown): Record<string, LocalFile> {
  const files: Record<string, LocalFile> = {};
  if (!value || typeof value !== 'object') return files;
  for (const raw of Object.values(value as Record<string, Partial<LocalFile> | null>)) {
    if (!raw || !isLocalFileId(raw.id) || typeof raw.name !== 'string' || !raw.name) continue;
    const at = typeof raw.createdAt === 'number' ? raw.createdAt : 0;
    files[raw.id] = {
      id: raw.id,
      name: raw.name,
      mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : null,
      folderId: typeof raw.folderId === 'string' ? raw.folderId : null,
      sizeBytes: typeof raw.sizeBytes === 'number' && raw.sizeBytes >= 0 ? raw.sizeBytes : 0,
      createdAt: at,
      modifiedAt: typeof raw.modifiedAt === 'number' ? raw.modifiedAt : at,
      favorite: raw.favorite === true,
      versions: Array.isArray(raw.versions)
        ? raw.versions.filter((version) => typeof version?.at === 'number' && typeof version?.sizeBytes === 'number').slice(0, MAX_VERSIONS)
        : [],
    };
  }
  return files;
}

export const MAX_VERSIONS = 5;
