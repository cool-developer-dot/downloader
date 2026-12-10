/**
 * Files F1: what tapping a file does. Pure.
 *
 * - video or audio: the Player, unless it is a format the Player cannot read on any phone (`playsInApp`: RealMedia,
 *   WMV, APE, MIDI, playlists, …), which opens with another app;
 * - a PDF: the in-app viewer (`/pdf-viewer`);
 * - a ZIP: the archive import (design 57). A ZIP the browser downloaded gets an incoming-file token for it
 *   (`systemDownloadArchiveToken`); one in VidoraX's own library has none, so `openFileEntry` opens it with Android's
 *   Open with, as it does a RAR or 7z;
 * - an APK: its File details page (F3) with the malware warning. There is never an install button: installing needs
 *   REQUEST_INSTALL_PACKAGES, a new permission;
 * - images and every other file: Android's Open with.
 */

import { playsInApp } from '@/files/file-extensions';
import { fileExtension, isPdfFile, isZipFile } from '@/files/ui/file-types';
import type { FileEntry } from '@/files/ui/files-index';
import { libraryFilesOnly } from '@/files/ui/library-files';

export type OpenTarget = 'player' | 'pdf' | 'archive' | 'apk-details' | 'open-with';

export function openTargetOf(file: Pick<FileEntry, 'fileType' | 'mimeType' | 'fileName'>): OpenTarget {
  const named = { mimeType: file.mimeType, fileName: file.fileName };
  switch (file.fileType) {
    case 'video':
    case 'audio':
      return playsInApp(fileExtension(file.fileName)) ? 'player' : 'open-with';
    case 'apk':
      return 'apk-details';
    case 'doc':
      return isPdfFile(named) ? 'pdf' : 'open-with';
    case 'archive':
      return isZipFile(named) ? 'archive' : 'open-with';
    default:
      return 'open-with';
  }
}

/**
 * The ids the Player steps through from a list: its playable files, in the order shown. A file the browser handed to
 * Android plays on its own (as a phone file), so it is never in the queue.
 */
export function playableQueue(files: readonly Pick<FileEntry, 'id' | 'fileType'>[]): string[] {
  return libraryFilesOnly(files.filter((file) => file.fileType === 'video' || file.fileType === 'audio')).map((file) => file.id);
}
