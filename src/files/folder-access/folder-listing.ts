/**
 * F15 big folders: a phone's DCIM/Camera holds thousands of photos and Android's storage provider checks every child
 * for each column asked for. The list is read in two steps — names and types first (drawn at once), sizes and dates
 * after — and the last listing of each folder is kept for this app run, so going back into a folder is instant while
 * it is read again. Pure except for the module-level cache.
 */
import type { FolderColumns } from '@modules/vidorax-media/src/VidoraMedia.types';

import { fileTypeOf, type FileType } from '../engine/file-types';

export type { FolderColumns } from '@modules/vidorax-media/src/VidoraMedia.types';

export type ListedDocument = {
  documentId: string;
  uri: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number | null;
  modifiedAt: number | null;
  isDirectory: boolean;
  fileType: FileType | null;
};

export type FolderListing = {
  documents: ListedDocument[];
  /** False while only names and types are known (sizes and dates still being read). */
  details: boolean;
  /** When it was read (ms since epoch). */
  at: number;
};

/** Rows from the column arrays (a missing or short column reads as null). */
export function documentsFromColumns(columns: FolderColumns): ListedDocument[] {
  const count = Math.min(columns.ids?.length ?? 0, columns.names?.length ?? 0, columns.uris?.length ?? 0);
  const out: ListedDocument[] = new Array(count);
  for (let index = 0; index < count; index += 1) {
    const isDirectory = columns.directories?.[index] === true;
    const mimeType = isDirectory ? null : (columns.mimeTypes?.[index] ?? null);
    const name = columns.names[index]!;
    out[index] = {
      documentId: columns.ids[index]!,
      uri: columns.uris[index]!,
      name,
      mimeType,
      sizeBytes: isDirectory ? null : numberOrNull(columns.sizes?.[index]),
      modifiedAt: numberOrNull(columns.modified?.[index]),
      isDirectory,
      fileType: isDirectory ? null : fileTypeOf(mimeType, name),
    };
  }
  return out;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

const MAX_CACHED_FOLDERS = 12;
const cache = new Map<string, FolderListing>();

function cacheKey(treeUri: string, parentDocumentId: string | null): string {
  return `${treeUri}\n${parentDocumentId ?? ''}`;
}

/** The last listing of this folder in this app run, or null. */
export function cachedListing(treeUri: string, parentDocumentId: string | null): FolderListing | null {
  return cache.get(cacheKey(treeUri, parentDocumentId)) ?? null;
}

/** Keeps a listing (the newest MAX_CACHED_FOLDERS folders; a names-only listing never replaces a detailed one). */
export function rememberListing(treeUri: string, parentDocumentId: string | null, listing: FolderListing): void {
  const key = cacheKey(treeUri, parentDocumentId);
  const previous = cache.get(key);
  if (previous?.details && !listing.details) {
    return;
  }
  cache.delete(key);
  cache.set(key, listing);
  while (cache.size > MAX_CACHED_FOLDERS) {
    cache.delete(cache.keys().next().value as string);
  }
}

/** Forgets every listing (a folder removed or its grant lost). */
export function clearListings(): void {
  cache.clear();
}

/** The key a folder's listing is kept and shared under. */
export function listingKey(treeUri: string, parentDocumentId: string | null, details: boolean): string {
  return `${cacheKey(treeUri, parentDocumentId)}\n${details ? 'details' : 'names'}`;
}

const inflight = new Map<string, Promise<unknown>>();

/**
 * Runs [run] once per [key] at a time: a second caller while it runs gets the same promise. Going into a big folder,
 * back out and in again must not start a second heavy read of thousands of files.
 */
export function shareRequest<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) {
    return running;
  }
  const started = run().finally(() => inflight.delete(key));
  inflight.set(key, started);
  return started;
}
