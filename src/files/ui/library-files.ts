/**
 * The Files lists hold three kinds of file: VidoraX's library, the files the browser handed to Android's
 * DownloadManager (`sysdl:` ids, kept in Android's Downloads) and the ones made or copied in Files (`local:` ids).
 * What needs a library item (a playlist, Private, the engine's share sheet) leaves the other two out.
 */
import { isLocalFileId } from '@/files/local/local-files-model';
import { isSystemDownloadId } from '@/files/system-downloads/system-downloads-model';

export { isSystemDownloadId };

export const isLibraryFileId = (id: string): boolean => !isSystemDownloadId(id) && !isLocalFileId(id);

/** Only the library's files, in order. */
export function libraryFilesOnly<T extends { id: string }>(files: readonly T[]): T[] {
  return files.filter((file) => isLibraryFileId(file.id));
}

/** The files VidoraX itself holds, so it can rename and move them: all but the ones in Android's Downloads. */
export function ownFilesOnly<T extends { id: string }>(files: readonly T[]): T[] {
  return files.filter((file) => !isSystemDownloadId(file.id));
}
