/**
 * What the Files screens do with files (placement guide, screens 26, 56, 57): copy, cut and paste, move, split and
 * join, save outside VidoraX, share. Long work runs in the job queue (`jobs.ts`).
 */
import { File } from 'expo-file-system';

import { getVidoraMedia, isVidoraMediaAvailable } from '@modules/vidorax-media';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { pickTreeFolder } from '@/downloads/v2/tree-export-port';
import { listFolder, type FileEntry } from '@/files/api';
import { createLocalFile, isLocalFileId, localFile, moveLocalFile, setLocalFileFavorite, type LocalFile } from '@/files/local/local-files';
import { mimeOfName } from '@/files/local/local-files-model';
import { createClashResolver, findClash, keepBothName, type ClashAnswer, type ClashChoice } from '@/files/rename/name-clash';
import { deleteForReplace, renameFileTo } from '@/files/rename/rename-runtime';
import { isSystemDownloadId, openSystemDownloadWith, shareSystemDownload } from '@/files/system-downloads/system-downloads';
import { bytesOf } from '@/files/engine/files-query';
import { fileLabel } from '@/files/ui/file-fields';
import { filesExtras } from '@/files/ui/files-extras';
import { createStore } from '@/store/shared/create-store';
import { useMediaFolderAssignmentsStore } from '@/store/organization/folder-assignments';

import { copyBytes, fileOnPhone, readingFile, writingFile } from './bytes';
import { logOperation } from './history';
import { addJob } from './jobs';

// ── Two files with one name (#797) ───────────────────────────────────────────────────────────────────────────────

type ClashQuestion = { name: string; folder: string; batch: boolean; answer: (answer: ClashAnswer) => void };
/** The question on screen (`NameClashHost` draws it). */
export const useClashQuestion = createStore<{ question: ClashQuestion | null }>()(() => ({ question: null }));

/** Keep both, replace or skip: the user's standing choice, or a question. */
export function askClash(name: string, folder: string, batch: boolean): Promise<ClashAnswer> {
  const { conflict } = filesExtras();
  if (conflict !== 'ask') return Promise.resolve({ choice: conflict, forAll: true });
  return new Promise((resolve) => {
    useClashQuestion.setState({
      question: {
        name,
        folder,
        batch,
        answer: (answer) => {
          useClashQuestion.setState({ question: null });
          resolve(answer);
        },
      },
    });
  });
}

/** Settles each file's name in the folder it goes to: its new name, or null to leave it out. */
async function nameSettler(folderId: string | null, folderName: string, files: readonly FileEntry[], moving: boolean) {
  const ids = new Set(moving ? files.map((file) => file.id) : []);
  const there = (await listFolder(folderId, { includeHidden: true })).files.filter((file) => !ids.has(file.id));
  const names = there.map(fileLabel);
  let current = '';
  const choose = createClashResolver(() => askClash(current, folderName, files.length > 1));
  return async (file: FileEntry): Promise<string | null> => {
    const name = fileLabel(file);
    const clash = findClash(name, names);
    if (!clash) {
      names.push(name);
      return name;
    }
    // A copy beside its original is always a second one.
    const own = !moving && file.folderId === folderId;
    current = name;
    const choice: ClashChoice = own ? 'keep-both' : await choose();
    if (choice === 'skip') return null;
    if (choice === 'keep-both') {
      const next = keepBothName(name, names);
      names.push(next);
      return next;
    }
    const victim = there.find((other) => fileLabel(other).toLocaleLowerCase() === clash.toLocaleLowerCase());
    if (victim) await deleteForReplace(victim.id);
    return name;
  };
}

// ── Copy and move ────────────────────────────────────────────────────────────────────────────────────────────────

const timeOf = (file: FileEntry) => (file.downloadedAt ? Date.parse(file.downloadedAt) || null : null);
const totalOf = (files: readonly FileEntry[]) => files.reduce((sum, file) => sum + bytesOf(file.fileSize), 0);

/** Real copies in the folder (#781). Returns how many were made. */
export async function copyFilesTo(files: readonly FileEntry[], folderId: string | null, folderName: string): Promise<number> {
  const settle = await nameSettler(folderId, folderName, files, false);
  const wanted: { file: FileEntry; name: string }[] = [];
  for (const file of files) {
    const name = await settle(file);
    if (name) wanted.push({ file, name });
  }
  if (wanted.length === 0) return 0;
  const made = await addJob('copy', wanted[0]!.name, totalOf(wanted.map(({ file }) => file)), async (step) => {
    let done = 0;
    for (const { file, name } of wanted) {
      const source = await fileOnPhone(file);
      await createLocalFile({
        name,
        folderId,
        createdAt: filesExtras().keepDates ? timeOf(file) : null,
        modifiedAt: filesExtras().keepDates ? timeOf(file) : null,
        write: async (target) => {
          done += await copyBytes(source, target, step, done);
        },
      });
    }
    return wanted.length;
  });
  logOperation('copy', wanted[0]!.name, made);
  return made;
}

export async function moveFileTo(file: Pick<FileEntry, 'id' | 'folderId'>, folderId: string | null): Promise<void> {
  if (isLocalFileId(file.id)) moveLocalFile(file.id, folderId);
  else await useMediaFolderAssignmentsStore.getState().moveMediaToFolder({ mediaId: file.id, desiredFolderId: folderId, fallbackFolderId: file.folderId });
}

/** Moves files between VidoraX's folders (#782). A browser download stays Android's, so it can't be moved. */
export async function moveFilesTo(files: readonly FileEntry[], folderId: string | null, folderName: string): Promise<number> {
  const movable = files.filter((file) => file.folderId !== folderId && !isSystemDownloadId(file.id));
  const settle = await nameSettler(folderId, folderName, movable, true);
  let moved = 0;
  for (const file of movable) {
    const name = await settle(file);
    if (!name) continue;
    if (name !== fileLabel(file)) await renameFileTo(file.id, name);
    await moveFileTo(file, folderId).then(
      () => (moved += 1),
      () => undefined,
    );
  }
  if (movable[0]) logOperation('move', fileLabel(movable[0]), moved);
  return moved;
}

export type Clipboard = { mode: 'copy' | 'cut'; files: readonly FileEntry[] };
export const useFilesClipboard = createStore<{ clipboard: Clipboard | null }>()(() => ({ clipboard: null }));
export const holdFiles = (mode: Clipboard['mode'], files: readonly FileEntry[]) => useFilesClipboard.setState({ clipboard: { mode, files } });

/** Pastes what is held (#783); cut files are let go afterwards, copied ones can be pasted again. */
export async function pasteInto(folderId: string | null, folderName: string): Promise<number> {
  const { clipboard } = useFilesClipboard.getState();
  if (!clipboard) return 0;
  if (clipboard.mode === 'copy') return copyFilesTo(clipboard.files, folderId, folderName);
  useFilesClipboard.setState({ clipboard: null });
  return moveFilesTo(clipboard.files, folderId, folderName);
}

export async function setFavorite(file: Pick<FileEntry, 'id'>, favorite: boolean): Promise<void> {
  if (isLocalFileId(file.id)) setLocalFileFavorite(file.id, favorite);
  else await getV2Engine()?.setFavorite?.(file.id, favorite);
}

// ── New, split and join ──────────────────────────────────────────────────────────────────────────────────────────

export async function newTextFile(name: string, folderId: string | null, taken: readonly string[]): Promise<LocalFile> {
  const file = await createLocalFile({ name, folderId, taken, write: () => undefined });
  logOperation('create', file.name);
  return file;
}

/** "film.mp4" → "film.mp4.001", ".002"… (#965): each part is `partBytes` long, the last one shorter. */
export async function splitFile(file: FileEntry, partBytes: number): Promise<number> {
  const name = fileLabel(file);
  const source = await fileOnPhone(file);
  const parts = await addJob('split', name, bytesOf(file.fileSize), (step) =>
    readingFile(source, async (bytes) => {
      const count = Math.max(1, Math.ceil(bytes.size / partBytes));
      const made: string[] = [];
      for (let part = 0; part < count; part += 1) {
        const end = Math.min(bytes.size, (part + 1) * partBytes);
        const { id } = await createLocalFile({
          name: `${name}.${String(part + 1).padStart(3, '0')}`,
          folderId: file.folderId,
          write: (target) =>
            writingFile(target, async (sink) => {
              for (let at = part * partBytes; at < end; ) {
                const piece = bytes.read(at, Math.min(1024 * 1024, end - at));
                if (piece.length === 0) throw new Error('ends too early');
                sink.write(piece);
                at += piece.length;
                await step(at);
              }
            }),
        });
        made.push(id);
      }
      return made.length;
    }),
  );
  logOperation('split', name, parts);
  return parts;
}

const PART = /^(.+)\.(\d{3})$/;

/** The parts that belong with `file` ("x.001", "x.002"…), in order; null when one is missing. */
export function partsOf(file: FileEntry, all: readonly FileEntry[]): FileEntry[] | null {
  const match = PART.exec(file.fileName);
  if (!match) return null;
  const parts = all
    .filter((other) => PART.exec(other.fileName)?.[1] === match[1])
    .sort((a, b) => a.fileName.localeCompare(b.fileName))
    .filter((other, index, list) => index === 0 || other.fileName !== list[index - 1]!.fileName);
  return parts.length > 0 && parts.every((part, index) => Number(PART.exec(part.fileName)![2]) === index + 1) ? parts : null;
}

/** `taken`: the names in the parts' folder, so the joined file gets a free one beside the original. */
export async function joinFiles(parts: readonly FileEntry[], taken: readonly string[]): Promise<LocalFile> {
  const name = PART.exec(parts[0]!.fileName)?.[1] ?? parts[0]!.fileName;
  const joined = await addJob('join', name, totalOf(parts), async (step) =>
    createLocalFile({
      name,
      folderId: parts[0]!.folderId,
      taken,
      write: (target) =>
        writingFile(target, async (sink) => {
          let done = 0;
          for (const part of parts) {
            await readingFile(await fileOnPhone(part), async (source) => {
              for (let at = 0; at < source.size; ) {
                const piece = source.read(at, 1024 * 1024);
                if (piece.length === 0) throw new Error('ends too early');
                sink.write(piece);
                at += piece.length;
                await step(done + at);
              }
              done += source.size;
            });
          }
        }),
    }),
  );
  logOperation('join', name, parts.length);
  return joined;
}

// ── Out of VidoraX ───────────────────────────────────────────────────────────────────────────────────────────────

/** Copies files into a folder of the phone or card. `treeUri` null asks for one; false when the user backed out. */
export async function saveFilesTo(files: readonly FileEntry[], treeUri: string | null): Promise<number | false> {
  const tree = treeUri ?? (await pickTreeFolder());
  if (!tree) return false;
  const { Directory } = await import('expo-file-system');
  const folder = new Directory(tree);
  const saved = await addJob('copy', fileLabel(files[0]!), totalOf(files), async (step) => {
    let done = 0;
    for (const file of files) {
      const target = folder.createFile(fileLabel(file), file.mimeType ?? mimeOfName(file.fileName) ?? 'application/octet-stream');
      try {
        done += await copyBytes(await fileOnPhone(file), target, step, done);
      } catch (error) {
        target.delete();
        throw error;
      }
    }
    return files.length;
  });
  logOperation('save', fileLabel(files[0]!), saved);
  return saved;
}

type HandOver = { handOverMyFiles?: (paths: string[], mimeTypes: string[], share: boolean) => Promise<void> };

/** Opens or shares files made in VidoraX. False when this build can't (the caller then offers Save to…). */
export async function handOverLocalFiles(files: readonly FileEntry[], share: boolean): Promise<boolean> {
  const native = isVidoraMediaAvailable() ? (getVidoraMedia() as unknown as HandOver) : null;
  const paths = files.map((file) => localFile(file.id)).filter((file): file is File => file != null);
  if (typeof native?.handOverMyFiles !== 'function' || paths.length !== files.length) return false;
  await native.handOverMyFiles(paths.map((file) => file.uri), files.map((file) => file.mimeType ?? 'application/octet-stream'), share);
  return true;
}

/** Shares any file; a file made in VidoraX is saved to a folder where this build can't share it. */
export async function shareAnyFile(file: FileEntry): Promise<'shared' | 'saved' | 'cancelled' | 'failed'> {
  try {
    if (isLocalFileId(file.id)) {
      if (await handOverLocalFiles([file], true)) return 'shared';
      return (await saveFilesTo([file], null)) === false ? 'cancelled' : 'saved';
    }
    if (isSystemDownloadId(file.id)) {
      await shareSystemDownload(file);
      return 'shared';
    }
    const { shareCompletedFile } = await import('@/downloads/completed-file/action-service');
    return (await shareCompletedFile(file.id)).ok ? 'shared' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function openAnyFileWith(file: FileEntry): Promise<'opened' | 'no-app' | 'saved' | 'cancelled' | 'failed'> {
  try {
    if (isLocalFileId(file.id)) {
      if (await handOverLocalFiles([file], false)) return 'opened';
      return (await saveFilesTo([file], null)) === false ? 'cancelled' : 'saved';
    }
    if (isSystemDownloadId(file.id)) {
      await openSystemDownloadWith(file);
      return 'opened';
    }
    const { openCompletedFile } = await import('@/downloads/completed-file/action-service');
    const result = await openCompletedFile(file.id);
    return result.ok ? (result.kind === 'cancelled' ? 'cancelled' : 'opened') : result.error.code === 'NO_COMPATIBLE_APP' ? 'no-app' : 'failed';
  } catch (error) {
    return (error as { code?: string } | null)?.code === 'ERR_NO_APP' ? 'no-app' : 'failed';
  }
}
