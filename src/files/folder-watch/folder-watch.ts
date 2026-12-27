/**
 * #944 Watch Folder: the folder whose new videos and songs are copied into VidoraX on their own (native
 * watch/FolderWatch.kt keeps it and does the work, also with the app closed). Here: choosing it, and what its row says.
 */

import { getVidoraMedia, isVidoraMediaAvailable, type WatchedFolder } from '@modules/vidorax-media';

import { labelOfTree } from '@/files/folder-access/folder-access-model';
import { useAddedFoldersStore } from '@/files/folder-access/folder-access-api';
import { getSaveLocationSettings } from '@/downloads/v2/save-location-store';
import { getTreeExportPort, pickTreeFolder } from '@/downloads/v2/tree-export-port';
import { ensureDeviceVideoPermission } from '@/player/device-media-permission';
import { createStore } from '@/store/shared/create-store';

const media = () => (isVidoraMediaAvailable() ? getVidoraMedia() : null);

export const useWatchedFolder = createStore<{ folder: WatchedFolder | null }>()(() => ({ folder: null }));

export async function readWatchedFolder(): Promise<void> {
  const folder = (await media()?.getWatchedFolder?.().catch(() => null)) ?? null;
  useWatchedFolder.setState({ folder });
}

/** The native side counts a file just after its library event. */
const COUNTED_AFTER_MS = 700;

/** Keeps the folder's row true while its screen is open: read now, and again after files were added. */
export function followWatchedFolder(): () => void {
  void readWatchedFolder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const added = media()?.addListener('onLibraryChange', ({ reason }) => {
    if (reason !== 'imported') return;
    clearTimeout(timer);
    timer = setTimeout(() => void readWatchedFolder(), COUNTED_AFTER_MS);
  });
  return () => {
    clearTimeout(timer);
    added?.remove();
  };
}

export type WatchResult = 'watching' | 'cancelled' | 'no_permission' | 'failed';

async function watch(treeUri: string | null, label: string): Promise<WatchResult> {
  const native = media();
  if (!native?.watchFolder) return 'failed';
  const before = useWatchedFolder.getState().folder;
  try {
    useWatchedFolder.setState({ folder: await native.watchFolder(treeUri, label) });
  } catch (error) {
    return (error as { code?: unknown } | null)?.code === 'ERR_STORAGE_PERMISSION' ? 'no_permission' : 'failed';
  }
  if (before?.treeUri && before.treeUri !== treeUri) await release(before.treeUri);
  return 'watching';
}

/** The phone's own Downloads folder: its videos, with the "Videos" permission. */
export async function watchDownloads(label: string): Promise<WatchResult> {
  return (await ensureDeviceVideoPermission({ force: true })) ? watch(null, label) : 'no_permission';
}

/** A folder the user picks in Android's folder picker. */
export async function watchPickedFolder(): Promise<WatchResult> {
  const treeUri = await pickTreeFolder();
  if (!treeUri) return 'cancelled';
  const label = (await getTreeExportPort()?.getFolderName(treeUri).catch(() => null)) || labelOfTree(treeUri);
  return watch(treeUri, label);
}

export async function stopWatching(): Promise<void> {
  const before = useWatchedFolder.getState().folder;
  await media()?.stopWatchingFolder?.().catch(() => undefined);
  useWatchedFolder.setState({ folder: null });
  if (before?.treeUri) await release(before.treeUri);
}

/** Gives a folder's grant back, unless another feature still uses that folder. */
async function release(treeUri: string): Promise<void> {
  const used = [getSaveLocationSettings().treeUri, ...useAddedFoldersStore.getState().folders.map((folder) => folder.treeUri)];
  if (!used.some((uri) => uri?.replace(/\/+$/, '') === treeUri)) {
    await getTreeExportPort()?.releaseFolderAccess(treeUri).catch(() => undefined);
  }
}
