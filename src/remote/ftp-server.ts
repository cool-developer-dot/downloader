/**
 * #887 FTP Server: a computer on the same Wi-Fi sees the files of the Files tab and copies them (native
 * ftp/FtpControl.kt). The Private Folder, locked folders and hidden files are never part of the list.
 */

import { getVidoraRemote } from '@modules/vidorax-media/src/VidoraRemoteModule';
import type { FtpStatus } from '@modules/vidorax-media/src/VidoraRemote.types';

import { filePathsOf, subscribeFiles } from '@/files/api';
import { downloadIdOf } from '@/files/system-downloads/system-downloads-model';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import { hiddenFolderIds, useLockedFoldersStore } from '@/files/ui/locked-folders';
import { useItemHiddenStore } from '@/library/item-organize-store';
import { listAllFilesAndFolders } from '@/screens/files/hooks/use-files-data';
import { createStore } from '@/store/shared/create-store';

import { ftpEntries, ftpFolders } from './ftp-files';

const OFF: FtpStatus = {
  running: false,
  url: null,
  user: null,
  password: null,
  files: 0,
  computers: 0,
  stopReason: null,
  speedBps: 0,
  bytesSent: 0,
  filesSent: 0,
  sending: [],
};
/** Files change in bursts (a download, a move of many): one new list for all of them. */
const SETTLE_MS = 1500;

export const useFtpStore = createStore<{ status: FtpStatus }>()(() => ({ status: OFF }));

let stopFollowing: (() => void) | null = null;

export async function refreshFtp(): Promise<void> {
  const status = await getVidoraRemote()?.getFtpStatus?.().catch(() => null);
  if (!status) return;
  if (!status.running) unfollow();
  useFtpStore.setState({ status });
}

async function showFiles(): Promise<void> {
  const { files, folders } = await listAllFilesAndFolders();
  const paths = ftpFolders(folders, hiddenFolderIds(useLockedFoldersStore.getState().locked, folders));
  const appPaths = await filePathsOf(files.filter((file) => !downloadIdOf(file.id)).map((file) => file.id));
  const sourceOf = (id: string) => {
    const downloadId = downloadIdOf(id);
    const uri = appPaths.get(id);
    return downloadId ? { downloadId } : uri ? { uri } : null;
  };
  const items = files.map((file) => ({
    id: file.id,
    folderId: file.folderId,
    name: fileLabel(file),
    size: fileBytes(file),
    modifiedAt: Date.parse(file.downloadedAt ?? '') || 0,
  }));
  await getVidoraRemote()?.showOnFtp?.(ftpEntries(items, paths, sourceOf), [...paths.values()]);
}

function follow(): void {
  unfollow();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void showFiles().catch(() => undefined), SETTLE_MS);
  };
  const stops = [subscribeFiles(soon), useLockedFoldersStore.subscribe(soon), useItemHiddenStore.subscribe(soon)];
  stopFollowing = () => {
    if (timer) clearTimeout(timer);
    stops.forEach((stop) => stop());
  };
}

function unfollow(): void {
  stopFollowing?.();
  stopFollowing = null;
}

/** Rejects with the native error (`code` ERR_NO_WIFI / ERR_FTP_START). */
export async function startFtp(): Promise<void> {
  const native = getVidoraRemote();
  if (!native?.startFtpServer) throw new Error('unavailable');
  await showFiles();
  useFtpStore.setState({ status: await native.startFtpServer() });
  follow();
}

export async function stopFtp(): Promise<void> {
  unfollow();
  const status = await getVidoraRemote()?.stopFtpServer?.();
  useFtpStore.setState({ status: status ?? OFF });
}
