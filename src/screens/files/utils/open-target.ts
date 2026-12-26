/**
 * Files F1: what tapping a file does. Pure.
 *
 * - video or audio: the Player, unless it is a format the Player cannot read on any phone (`playsInApp`: RealMedia,
 *   WMV, APE, MIDI, playlists, …), which opens with another app;
 * - a PDF: the in-app viewer (`/pdf-viewer`);
 * - a ZIP, TAR or GZ: the archive screen (guide 57). A RAR or 7z goes to Android's Open with;
 * - an APK: its File details page (F3) with the malware warning. There is never an install button: installing needs
 *   REQUEST_INSTALL_PACKAGES, a new permission;
 * - a picture, a text, code or an e-book: VidoraX's own viewer (`viewerOf`);
 * - every other file: Android's Open with.
 */

import { archiveKindOf } from '@/files/archive/archive-kind';
import { playsInApp } from '@/files/file-extensions';
import { fileExtension, isPdfFile, isZipFile } from '@/files/ui/file-types';
import type { FileEntry } from '@/files/ui/files-index';
import { libraryFilesOnly } from '@/files/ui/library-files';
import { viewerOf, type AssociationKind } from '@/files/ui/viewers';

export type OpenTarget = 'player' | 'pdf' | 'archive' | 'apk-details' | 'viewer' | 'open-with';

export function openTargetOf(file: Pick<FileEntry, 'fileType' | 'mimeType' | 'fileName'>): OpenTarget {
  const viewer = viewerOf(file.fileName, file.mimeType) ? 'viewer' : 'open-with';
  switch (file.fileType) {
    case 'video':
    case 'audio':
      return playsInApp(fileExtension(file.fileName)) ? 'player' : 'open-with';
    case 'apk':
      return 'apk-details';
    case 'doc':
      return isPdfFile(file) ? 'pdf' : viewer;
    case 'archive':
      return isZipFile(file) || archiveKindOf(file.fileName) !== 'other' ? 'archive' : 'open-with';
    default:
      return viewer;
  }
}

/** The kind the user can hand to another app (#947); null for what always opens as it does. */
export function associationOf(target: OpenTarget, file: Pick<FileEntry, 'mimeType' | 'fileName'>): AssociationKind | null {
  if (target === 'pdf' || target === 'archive') return target;
  if (target !== 'viewer') return null;
  const viewer = viewerOf(file.fileName, file.mimeType);
  return viewer === 'image' || viewer === 'epub' ? viewer : 'text';
}

/**
 * The ids the Player steps through from a list: its playable files, in the order shown. A file the browser handed to
 * Android, or made in Files, plays on its own (as a phone file), so it is never in the queue.
 */
export function playableQueue(files: readonly Pick<FileEntry, 'id' | 'fileType'>[]): string[] {
  return libraryFilesOnly(files.filter((file) => file.fileType === 'video' || file.fileType === 'audio')).map((file) => file.id);
}
