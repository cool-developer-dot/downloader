/** #887 FTP Server: which files a computer sees and in which folders. Pure, tested under Node. */

import type { FtpEntry } from '@modules/vidorax-media/src/VidoraRemote.types';

type Folder = { id: string; name: string; parentId: string | null };
type Item = { id: string; folderId: string | null; name: string; size: number; modifiedAt: number };

/** The folders by their full path (`Movies/Old`), without the locked ones and what is under them. */
export function ftpFolders(folders: readonly Folder[], left: ReadonlySet<string>): Map<string, string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const paths = new Map<string, string>();
  for (const { id } of folders) {
    const names: string[] = [];
    const seen = new Set<string>();
    let at: string | null = id;
    while (at && !seen.has(at) && !left.has(at)) {
      const folder = byId.get(at);
      if (!folder) break;
      seen.add(at);
      // A slash in a folder's name is no folder of its own.
      names.unshift(folder.name.replaceAll('/', '_'));
      at = folder.parentId;
    }
    if (!at || !left.has(at)) paths.set(id, names.join('/'));
  }
  return paths;
}

/**
 * The files with where their bytes are; one in a folder that is left out isn't shown. Oldest first: of files with the
 * same name the later ones get a number, and a new one must not change the names a computer is copying by.
 */
export function ftpEntries(
  files: readonly Item[],
  folders: ReadonlyMap<string, string>,
  sourceOf: (id: string) => Pick<FtpEntry, 'uri' | 'downloadId'> | null,
): FtpEntry[] {
  const inOrder = [...files].sort((a, b) => a.modifiedAt - b.modifiedAt || (a.id < b.id ? -1 : 1));
  return inOrder.flatMap((file) => {
    const folder = file.folderId ? folders.get(file.folderId) : '';
    const source = folder == null ? null : sourceOf(file.id);
    return source ? [{ folder: folder!, name: file.name, size: file.size, modifiedAt: file.modifiedAt, ...source }] : [];
  });
}
