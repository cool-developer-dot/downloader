/** The files made in VidoraX (see `local-files-model.ts`): their contents on the phone and their list. */
import { Directory, File, Paths } from 'expo-file-system';

import type { MediaLibraryItem } from '@/library/types';
import { deviceMediaId, rememberDeviceVideos } from '@/player/device-media';
import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';

import { freeName, localFileToItem, localFolderName, MAX_VERSIONS, mimeOfName, newLocalFileId, normalizeLocalFiles, type LocalFile } from './local-files-model';

export { isLocalFileId, type LocalFile } from './local-files-model';

type LocalFilesState = { files: Record<string, LocalFile> };

function readFiles(): LocalFilesState['files'] {
  try {
    return normalizeLocalFiles(mmkvGetObject(mmkvKeys.filesLocal));
  } catch {
    return {};
  }
}

export const useLocalFilesStore = createStore<LocalFilesState>()(() => ({ files: readFiles() }));

function save(files: Record<string, LocalFile>): void {
  mmkvSetObject(mmkvKeys.filesLocal, files);
  useLocalFilesStore.setState({ files });
}

function patch(id: string, change: Partial<LocalFile>): void {
  const files = useLocalFilesStore.getState().files;
  const file = files[id];
  if (file) save({ ...files, [id]: { ...file, ...change } });
}

const root = () => new Directory(Paths.document, 'my-files');
const folderOf = (id: string) => new Directory(root(), localFolderName(id));
const versionsOf = (id: string) => new Directory(folderOf(id), 'versions');
/** The contents keep one plain name on the phone, so a rename never touches them. */
const contentsOf = (file: Pick<LocalFile, 'id' | 'name'>) => {
  const extension = /\.([A-Za-z0-9]{1,8})$/.exec(file.name)?.[1];
  return new File(folderOf(file.id), extension ? `file.${extension.toLowerCase()}` : 'file');
};

/** The file on the phone, or null when there is none with this id. */
export function localFile(id: string): File | null {
  const file = useLocalFilesStore.getState().files[id];
  if (!file) return null;
  const contents = contentsOf(file);
  if (contents.exists) return contents;
  // Renamed to another extension since: it is the only file in its folder.
  const other = folderOf(id).exists ? folderOf(id).list().find((entry): entry is File => entry instanceof File) : undefined;
  return other ?? null;
}

export function loadLocalFileItems(): MediaLibraryItem[] {
  return Object.values(useLocalFilesStore.getState().files).map((file) => localFileToItem(file, contentsOf(file).uri));
}

/** The names already in a folder, of these files. */
function namesIn(folderId: string | null): string[] {
  return Object.values(useLocalFilesStore.getState().files)
    .filter((file) => file.folderId === folderId)
    .map((file) => file.name);
}

export type NewLocalFile = {
  name: string;
  folderId: string | null;
  /** Other names in the folder (library files), so the new one gets a free name. */
  taken?: readonly string[];
  createdAt?: number | null;
  modifiedAt?: number | null;
  /** Fills the (existing, empty) file. When it throws, nothing is kept. */
  write: (file: File) => void | Promise<void>;
};

export async function createLocalFile({ name, folderId, taken = [], createdAt, modifiedAt, write }: NewLocalFile): Promise<LocalFile> {
  const now = Date.now();
  const id = newLocalFileId(now, Math.random().toString(36).slice(2, 8));
  const made: LocalFile = {
    id,
    name: freeName(name, [...taken, ...namesIn(folderId)]),
    mimeType: mimeOfName(name),
    folderId,
    sizeBytes: 0,
    createdAt: createdAt ?? now,
    modifiedAt: modifiedAt ?? now,
    favorite: false,
    versions: [],
  };
  const folder = folderOf(id);
  folder.create({ intermediates: true, idempotent: true });
  const contents = contentsOf(made);
  try {
    contents.create({ overwrite: true });
    await write(contents);
    made.sizeBytes = contents.size ?? 0;
  } catch (error) {
    if (folder.exists) folder.delete();
    throw error;
  }
  save({ ...useLocalFilesStore.getState().files, [id]: made });
  return made;
}

/** New contents for a file; the old ones become its newest version (#959). */
export async function rewriteLocalFile(id: string, write: (file: File) => void | Promise<void>): Promise<void> {
  const file = useLocalFilesStore.getState().files[id];
  const contents = localFile(id);
  if (!file || !contents) throw new Error('missing');
  const now = Date.now();
  const folder = versionsOf(id);
  folder.create({ intermediates: true, idempotent: true });
  await contents.copy(new File(folder, String(now)));
  try {
    await write(contents);
  } catch (error) {
    contents.delete();
    await new File(folder, String(now)).copy(contents);
    throw error;
  }
  const versions = [{ at: now, sizeBytes: file.sizeBytes }, ...file.versions];
  for (const old of versions.slice(MAX_VERSIONS)) {
    const gone = new File(folder, String(old.at));
    if (gone.exists) gone.delete();
  }
  patch(id, { versions: versions.slice(0, MAX_VERSIONS), modifiedAt: now, sizeBytes: contents.size ?? 0 });
}

/** Brings an earlier version back; what the file holds now becomes a version itself. */
export async function restoreLocalVersion(id: string, at: number): Promise<void> {
  const version = new File(versionsOf(id), String(at));
  const kept = await version.bytes();
  await rewriteLocalFile(id, (contents) => contents.write(kept));
}

export const renameLocalFile = (id: string, name: string) => patch(id, { name, mimeType: mimeOfName(name) });
export const moveLocalFile = (id: string, folderId: string | null) => patch(id, { folderId });
export const setLocalFileFavorite = (id: string, favorite: boolean) => patch(id, { favorite });

export function deleteLocalFile(id: string): boolean {
  const { [id]: file, ...rest } = useLocalFilesStore.getState().files;
  if (!file) return false;
  const folder = folderOf(id);
  if (folder.exists) folder.delete();
  save(rest);
  return true;
}

/** Audio and video play in VidoraX's player straight from the file. */
export function localFileMediaId(id: string): string | null {
  const file = useLocalFilesStore.getState().files[id];
  const contents = localFile(id);
  if (!file || !contents) return null;
  const video = {
    id: `my-${localFolderName(id)}`,
    uri: contents.uri,
    title: file.name,
    durationMs: null,
    sizeBytes: file.sizeBytes,
    width: null,
    height: null,
    addedAt: file.modifiedAt,
    mimeType: file.mimeType ?? 'video/*',
  };
  rememberDeviceVideos([video]);
  return deviceMediaId(video);
}
