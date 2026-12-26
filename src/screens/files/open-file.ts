/**
 * Files F1: opens a tapped file the way `openTargetOf` says — the Player, the PDF viewer, VidoraX's own viewers, the
 * archive screen, details (an APK: P8's malware warning, never an install button) or Android's Open with — whether it
 * is in the library, in Android's Downloads or made in Files. A kind the user gave to another app (#947) goes there.
 */
import type { FileEntry } from '@/files/ui/files-index';
import { isLocalFileId, localFileMediaId } from '@/files/local/local-files';
import { openAnyFileWith } from '@/files/ops/file-ops';
import { recordOpened } from '@/files/ops/history';
import { pdfInCache } from '@/files/pdf/pdf-tools';
import { isSystemDownloadId, systemDownloadMediaId } from '@/files/system-downloads/system-downloads';
import { fileLabel } from '@/files/ui/file-fields';
import { filesExtras } from '@/files/ui/files-extras';
import { fileDetailsPath, fileViewPath, navigation, openPlayer, routePaths } from '@/navigation';

import { listAllFiles } from './hooks/use-files-data';
import { associationOf, openTargetOf } from './utils/open-target';

export type OpenFileResult = 'opened' | 'cancelled' | 'no-app' | 'saved' | 'failed';

const archivePath = (id: string) => `${routePaths.filesArchives}?id=${encodeURIComponent(id)}` as const;

/** Opens `file`; `playable` is the list it was picked from (the Player's ⏮ / ⏭ step through its videos). */
export async function openFileEntry(file: FileEntry, playable: readonly string[]): Promise<OpenFileResult> {
  const target = openTargetOf(file);
  const kind = associationOf(target, file);
  if (target !== 'viewer') recordOpened(file.id);
  if (target === 'open-with' || (kind && filesExtras().openElsewhere.includes(kind))) return openAnyFileWith(file);
  try {
    switch (target) {
      case 'player': {
        if (!isLocalFileId(file.id) && !isSystemDownloadId(file.id)) {
          openPlayer(file.id, playable.includes(file.id) ? playable : [file.id]);
          return 'opened';
        }
        const mediaId = isLocalFileId(file.id) ? localFileMediaId(file.id) : systemDownloadMediaId(file);
        if (!mediaId) return openAnyFileWith(file);
        openPlayer(mediaId, [mediaId]);
        return 'opened';
      }
      case 'pdf':
        navigation.push(`${routePaths.pdfViewer}?path=${encodeURIComponent(await pdfInCache(file))}&title=${encodeURIComponent(fileLabel(file).slice(0, 120))}`);
        return 'opened';
      case 'archive':
        navigation.push(archivePath(file.id));
        return 'opened';
      case 'viewer':
        navigation.push(fileViewPath(file.id));
        return 'opened';
      default:
        navigation.push(fileDetailsPath(file.id));
        return 'opened';
    }
  } catch {
    return 'failed';
  }
}

/** A file's shortcut on the home screen (#805): opens it, or the Files tab when it is gone. */
export async function openFileById(id: string): Promise<void> {
  const file = (await listAllFiles().catch(() => [])).find((entry) => entry.id === id);
  navigation.navigate(routePaths.files);
  if (file) await openFileEntry(file, []);
}

/** The file's details page (design 56). */
export function openFileDetails(fileId: string): void {
  navigation.push(fileDetailsPath(fileId));
}
