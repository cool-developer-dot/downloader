/**
 * The audio and video VidoraX plays that is not in its own library: what the browser handed to Android ("Download
 * file") and what was made in Files (a copy, a file out of a ZIP). Each `id` is the player's own media id.
 */

import { fileTypeOf } from '@/files/engine/file-types';
import { loadLocalFileItems, localFileMediaId } from '@/files/local/local-files';
import { loadSystemDownloadItems, systemDownloadMediaId } from '@/files/system-downloads/system-downloads';
import { useBinStore } from '@/files/trash/bin-store';
import type { MediaLibraryItem } from '@/library/types';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

import { isDeviceMediaId, knownDeviceVideo, listDeviceVideos } from '../device-media';

/** What the song lists and the file picker show of an item. */
export type PlayableItem = Pick<LibraryItem, 'id' | 'title' | 'fileName' | 'mimeType' | 'durationMs' | 'completedAt'>;

function toPlayable(item: MediaLibraryItem, id: string | null): PlayableItem | null {
  if (!id) return null;
  const at = Date.parse(item.downloadedAt ?? '');
  return { id, title: item.displayName, fileName: item.fileName, mimeType: item.mimeType ?? '', durationMs: null, completedAt: Number.isFinite(at) ? at : 0 };
}

/** All of them, whatever their type; the ones in the Recycle bin are left out. */
export async function loadBrowserMedia(): Promise<PlayableItem[]> {
  const system = await loadSystemDownloadItems();
  const { entries } = useBinStore.getState();
  return [
    ...system.map((item) => (entries[item.id] ? null : toPlayable(item, systemDownloadMediaId(item)))),
    ...loadLocalFileItems().map((item) => (entries[item.id] ? null : toPlayable(item, localFileMediaId(item.id)))),
  ].filter((item): item is PlayableItem => item != null);
}

/** Another app for a file this phone's player can't play (the Files tab's own "Open with"). */
export async function openBrowserMediaWith(mediaId: string): Promise<'opened' | 'no-app' | 'saved' | 'cancelled' | 'failed'> {
  const system = (await loadSystemDownloadItems()).find((item) => systemDownloadMediaId(item) === mediaId);
  const item = system ?? loadLocalFileItems().find((file) => localFileMediaId(file.id) === mediaId);
  if (!item) return 'failed';
  const { openAnyFileWith } = await import('@/files/ops/file-ops');
  return openAnyFileWith({ ...item, fileType: fileTypeOf(item.mimeType, item.fileName), folderId: item.folderId ?? null });
}

export const isBrowserMediaId = (mediaId: string | null | undefined): boolean => /^device:(sysdl|my)-/.test(mediaId ?? '');

/**
 * A file on the phone is known to the player once it was listed in this run. Opened from Watch history, a playlist or
 * a queue kept from the last run it was not: list it now. (No permission is asked: without access nothing is found.)
 */
export async function knownOrListedDeviceMedia(mediaId: string) {
  const known = knownDeviceVideo(mediaId);
  if (known || !isDeviceMediaId(mediaId)) return known;
  try {
    if (isBrowserMediaId(mediaId)) await loadBrowserMedia();
    else await listDeviceVideos(500);
  } catch {
    return null;
  }
  return knownDeviceVideo(mediaId);
}
