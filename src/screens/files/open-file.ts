/**
 * Files F1: opens a tapped file the way `openTargetOf` says (Player, PDF viewer, details, or Android's Open with).
 * Every handoff reuses the existing flows: `openPlayer`, the B17 PDF viewer, File details (F3: P8's malware warning, never
 * an install button) and the completed-file Open with (which shows P8's warning first when a file isn't what its name
 * says).
 */

import { Directory, File, Paths } from 'expo-file-system';

import type { FileEntry } from '@/files/ui/files-index';
import { fileLabel } from '@/files/ui/file-fields';
import { fileDetailsPath, navigation, openPlayer, routePaths } from '@/navigation';

import {
  isSystemDownloadId,
  openSystemDownloadWith,
  systemDownloadArchiveToken,
  systemDownloadMediaId,
  systemDownloadPdfCopy,
} from '@/files/system-downloads/system-downloads';
import { archiveImportPath } from '@/screens/archive-import/archive-import';

import { openTargetOf } from './utils/open-target';

export type OpenFileResult = 'opened' | 'cancelled' | 'no-app' | 'apk' | 'failed';

/** The B17 viewer reads PDFs only from this cache folder (`PdfFiles.DIR`), and deletes them when it closes. */
const PDF_CACHE_DIR = 'pdf';

function plainPath(uri: string): string {
  return decodeURIComponent(uri.replace(/^file:\/\//, ''));
}

async function openPdf(file: FileEntry): Promise<OpenFileResult> {
  const { resolveCompletedMedia } = await import('@/downloads/completed-file/action-service');
  const media = await resolveCompletedMedia(file.id);
  const dir = new Directory(Paths.cache, PDF_CACHE_DIR);
  dir.create({ idempotent: true, intermediates: true });
  const copy = new File(dir, `files-${file.id.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`);
  if (copy.exists) {
    copy.delete();
  }
  await new File(media.finalPath).copy(copy);
  const title = (fileLabel(file) || file.displayName).slice(0, 120);
  navigation.push(`${routePaths.pdfViewer}?path=${encodeURIComponent(plainPath(copy.uri))}&title=${encodeURIComponent(title)}`);
  return 'opened';
}

async function openWithAndroid(file: FileEntry): Promise<OpenFileResult> {
  const { openCompletedFile } = await import('@/downloads/completed-file/action-service');
  const result = await openCompletedFile(file.id);
  if (result.ok) {
    return result.kind === 'cancelled' ? 'cancelled' : 'opened';
  }
  return result.error.code === 'NO_COMPATIBLE_APP' ? 'no-app' : 'failed';
}

/** Opens `file`; `playable` is the list it was picked from (the Player's ⏮ / ⏭ step through its videos). */
/** A file the browser handed to Android's DownloadManager: plays in VidoraX, a PDF in its viewer, the rest in other apps. */
async function openSystemDownload(file: FileEntry): Promise<OpenFileResult> {
  const target = openTargetOf(file);
  // VidoraX never installs apps (that needs REQUEST_INSTALL_PACKAGES): an APK is kept, shared or deleted, not opened.
  // The tap says so ('apk') instead of doing nothing.
  if (target === 'apk-details') {
    return 'apk';
  }
  if (target === 'player') {
    const mediaId = systemDownloadMediaId(file);
    if (mediaId) {
      openPlayer(mediaId, [mediaId]);
      return 'opened';
    }
  }
  if (target === 'pdf') {
    const path = await systemDownloadPdfCopy(file);
    const title = (fileLabel(file) || file.displayName).slice(0, 120);
    navigation.push(`${routePaths.pdfViewer}?path=${encodeURIComponent(path)}&title=${encodeURIComponent(title)}`);
    return 'opened';
  }
  if (target === 'archive') {
    const token = await systemDownloadArchiveToken(file).catch(() => null);
    if (token) {
      navigation.push(archiveImportPath(token));
      return 'opened';
    }
  }
  try {
    await openSystemDownloadWith(file);
    return 'opened';
  } catch (error) {
    return (error as { code?: string } | null)?.code === 'ERR_NO_APP' ? 'no-app' : 'failed';
  }
}

export async function openFileEntry(file: FileEntry, playable: readonly string[]): Promise<OpenFileResult> {
  if (isSystemDownloadId(file.id)) {
    try {
      return await openSystemDownload(file);
    } catch {
      return 'failed';
    }
  }
  try {
    switch (openTargetOf(file)) {
      case 'player':
        openPlayer(file.id, playable.includes(file.id) ? playable : [file.id]);
        return 'opened';
      case 'pdf':
        return await openPdf(file);
      case 'apk-details':
        // File details (F3) with P8's malware warning. Never an install button.
        navigation.push(fileDetailsPath(file.id));
        return 'opened';
      case 'archive':
      case 'open-with':
      default:
        return await openWithAndroid(file);
    }
  } catch {
    return 'failed';
  }
}

/** The file's details page (design 56). */
export function openFileDetails(fileId: string): void {
  navigation.push(fileDetailsPath(fileId));
}
