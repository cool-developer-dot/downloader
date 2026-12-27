/**
 * F15: "SD card" and "Folders I added" (designs 26 and 27). Folders come only from Android's folder picker (no
 * permission; Play allows it). Read-only: browse, play, open other files in another app, import into VidoraX. Nothing is renamed or deleted in
 * them — changing other apps' files is the device-wide file manager VidoraX does not build.
 */
import { persist } from 'zustand/middleware';

import { getVidoraMedia, isVidoraMediaAvailable } from '@modules/vidorax-media';
import type { DeviceVideo, FolderColumns, FolderDocument } from '@modules/vidorax-media/src/VidoraMedia.types';

import { getSaveLocationSettings } from '@/downloads/v2/save-location-store';
import { getTreeExportPort, pickTreeFolder } from '@/downloads/v2/tree-export-port';
import { rememberDeviceVideos, deviceMediaId } from '@/player/device-media';
import { mmkvKeys } from '@/storage/constants';
import { createStore } from '@/store/shared/create-store';
import { createPersistStorage } from '@/store/shared/persist-storage';

import { fileTypeOf, type FileType } from '../engine/file-types';
import {
  labelOfTree,
  matchTreeUri,
  normalizeAddedFolders,
  pickedFileId,
  viewAddedFolders,
  type AddedFolder,
  type AddedFolderView,
} from './folder-access-model';
import {
  cachedListing,
  clearListings,
  documentsFromColumns,
  listingKey,
  rememberListing,
  shareRequest,
  type FolderListing,
} from './folder-listing';

export type { AddedFolderView } from './folder-access-model';
export type { FolderListing } from './folder-listing';
export type PickedDocument = FolderDocument & { fileType: FileType | null };

type FolderAccessPort = {
  listGrantedFolders(): string[];
  listFolderDocuments(treeUri: string, parentDocumentId: string | null): Promise<FolderDocument[]>;
  listFolderChildren?(treeUri: string, parentDocumentId: string | null, details: boolean): Promise<FolderColumns>;
  importFromFolder(treeUri: string): Promise<{ found: number; imported: number; duplicates: number; failed: number }>;
  openFolderDocumentWith?(documentUri: string, mimeType: string | null, title: string | null): Promise<void>;
};

function port(): FolderAccessPort | null {
  if (!isVidoraMediaAvailable()) {
    return null;
  }
  const media = getVidoraMedia() as unknown as Partial<FolderAccessPort>;
  return typeof media.listGrantedFolders === 'function' && typeof media.listFolderDocuments === 'function'
    ? (media as FolderAccessPort)
    : null;
}

/** Whether this build can show added folders (the native calls exist). */
export function folderAccessAvailable(): boolean {
  return port() != null;
}

type AddedFoldersState = { folders: AddedFolder[] };

export const useAddedFoldersStore = createStore<AddedFoldersState>()(
  persist((): AddedFoldersState => ({ folders: [] }), {
    name: mmkvKeys.filesAddedFolders,
    storage: createPersistStorage<AddedFoldersState>(),
    merge: (persisted, current) => ({
      ...current,
      folders: normalizeAddedFolders((persisted as Partial<AddedFoldersState> | null)?.folders),
    }),
  }),
);

/** The added folders with `removable` (SD card chip) and `accessible` (grant still held). */
export function listAddedFolders(): AddedFolderView[] {
  let granted: string[] | null = null;
  try {
    granted = port()?.listGrantedFolders() ?? null;
  } catch {
    granted = null;
  }
  return viewAddedFolders(useAddedFoldersStore.getState().folders, granted);
}

/** Opens Android's folder picker and adds the folder. Resolves with it, or null when the user backed out. */
export async function addFolder(): Promise<AddedFolder | null> {
  const treeUri = await pickTreeFolder();
  if (!treeUri) {
    return null;
  }
  const exportPort = getTreeExportPort();
  const label = (await exportPort?.getFolderName(treeUri).catch(() => null)) || labelOfTree(treeUri);
  const folder: AddedFolder = { treeUri, label, addedAt: Date.now() };
  useAddedFoldersStore.setState((state) => ({
    folders: normalizeAddedFolders([...state.folders.filter((f) => f.treeUri !== treeUri), folder]),
  }));
  return folder;
}

/**
 * Takes a folder off the list. Its grant is released too, unless Save Location still copies downloads into it (that
 * feature holds the same grant).
 */
export async function removeFolder(treeUri: string): Promise<void> {
  useAddedFoldersStore.setState((state) => ({ folders: state.folders.filter((f) => f.treeUri !== treeUri) }));
  clearListings();
  const saveTree = getSaveLocationSettings().treeUri?.replace(/\/+$/, '') ?? null;
  // #944: a folder being watched keeps its grant too.
  const watched = await getVidoraMedia().getWatchedFolder?.().catch(() => null);
  if (saveTree !== treeUri.replace(/\/+$/, '') && watched?.treeUri !== treeUri) {
    await getTreeExportPort()?.releaseFolderAccess(treeUri).catch(() => undefined);
  }
}

/** The exact tree URI a route's `tree` parameter stands for (`matchTreeUri` against added and granted folders). */
export function resolveTreeParam(param: string): string {
  let granted: string[] = [];
  try {
    granted = port()?.listGrantedFolders() ?? [];
  } catch {
    granted = [];
  }
  return matchTreeUri(param, [...useAddedFoldersStore.getState().folders.map((folder) => folder.treeUri), ...granted]);
}

/**
 * One folder's children (`parentDocumentId` null = the added folder itself): folders first, then files by name.
 * `details` false reads names and types only — about twice as fast in a folder of thousands (a phone's DCIM/Camera);
 * sizes and dates come with a second, detailed read. The same read already running is shared, and the result is kept
 * for this app run (`cachedPicked`).
 */
export async function listPicked(
  treeUri: string,
  parentDocumentId: string | null,
  options: { details?: boolean } = {},
): Promise<FolderListing> {
  const access = port();
  if (!access) {
    return { documents: [], details: true, at: Date.now() };
  }
  const listChildren = access.listFolderChildren;
  // An older build without the column call reads everything at once (always detailed).
  const details = options.details !== false || typeof listChildren !== 'function';
  return shareRequest(listingKey(treeUri, parentDocumentId, details), async () => {
    const documents =
      typeof listChildren === 'function'
        ? documentsFromColumns(await listChildren.call(access, treeUri, parentDocumentId, details))
        : (await access.listFolderDocuments(treeUri, parentDocumentId)).map((doc) => ({
            ...doc,
            fileType: doc.isDirectory ? null : fileTypeOf(doc.mimeType, doc.name),
          }));
    const listing: FolderListing = { documents, details, at: Date.now() };
    rememberListing(treeUri, parentDocumentId, listing);
    return listing;
  });
}

/** The folder's last listing in this app run (drawn at once when going back into it), or null. */
export function cachedPicked(treeUri: string, parentDocumentId: string | null): FolderListing | null {
  return cachedListing(treeUri, parentDocumentId);
}

/** How many subfolders are read ahead. */
const PREFETCH_MAX = 8;

/**
 * Reads the names in a folder's subfolders ahead, one at a time, while the user looks at the folder: tapping one
 * (DCIM → Camera) then shows at once, or joins the read already running. Stops when [isActive] turns false.
 */
export async function prefetchSubfolders(
  treeUri: string,
  subfolders: readonly { documentId: string }[],
  isActive: () => boolean,
): Promise<void> {
  for (const folder of subfolders.slice(0, PREFETCH_MAX)) {
    if (!isActive()) {
      return;
    }
    if (cachedListing(treeUri, folder.documentId)) {
      continue;
    }
    await listPicked(treeUri, folder.documentId, { details: false }).catch(() => undefined);
  }
}

/**
 * The Player's media id for a picked video or audio file. It plays in place from its content URI (the same path as
 * "Videos on this device"); nothing is copied.
 */
export function playableIdOf(doc: PickedDocument): string | null {
  if (doc.isDirectory || (doc.fileType !== 'video' && doc.fileType !== 'audio')) {
    return null;
  }
  const video: DeviceVideo = {
    id: pickedFileId(doc.uri),
    uri: doc.uri,
    title: doc.name,
    durationMs: null,
    sizeBytes: doc.sizeBytes ?? 0,
    width: null,
    height: null,
    addedAt: doc.modifiedAt ?? 0,
    mimeType: doc.mimeType,
  };
  rememberDeviceVideos([video]);
  return deviceMediaId(video);
}

/**
 * Opens a picked file that is not a video or audio (PDF, Word, Excel, pictures…) in another app through Android's
 * chooser. Resolves 'ok', 'no-app' (nothing installed opens this type) or 'failed'.
 */
export async function openPickedWith(doc: PickedDocument): Promise<'ok' | 'no-app' | 'failed'> {
  const open = port()?.openFolderDocumentWith;
  if (doc.isDirectory || typeof open !== 'function') {
    return 'failed';
  }
  try {
    await open(doc.uri, doc.mimeType ?? null, doc.name);
    return 'ok';
  } catch (error) {
    return (error as { code?: unknown } | null)?.code === 'ERR_NO_APP' ? 'no-app' : 'failed';
  }
}

/** Copies the folder's videos into VidoraX (the existing folder import; already saved ones are skipped). */
export async function importFolder(treeUri: string): Promise<{ imported: number; duplicates: number; failed: number } | null> {
  const access = port();
  if (!access || typeof access.importFromFolder !== 'function') {
    return null;
  }
  const summary = await access.importFromFolder(treeUri);
  return { imported: summary.imported, duplicates: summary.duplicates, failed: summary.failed };
}
