/** Where the user has been in Files (#742 Back, #760 history), and a typed path (#757). */
import type { FolderEntry } from './files-index';
import { filesExtras, ROOT_FOLDER, setFilesExtras, withFirst } from './files-extras';

const MAX_TRAIL = 50;
let trail: string[] = [];

/** A folder came on screen. The history is left alone while Hide history is on (#460). */
export function folderVisited(id: string): void {
  if (trail[trail.length - 1] !== id) trail = [...trail, id].slice(-MAX_TRAIL);
  const extras = filesExtras();
  if (id !== ROOT_FOLDER && !extras.hideHistory && extras.recentFolders[0] !== id) setFilesExtras({ recentFolders: withFirst(extras.recentFolders, id) });
}

/** The folder that was open before `current` (null: the Files tab), taken off the trail. */
export function folderBefore(current: string | null): string | null {
  const rest = [...trail];
  while (rest.length > 0 && rest[rest.length - 1] === current) rest.pop();
  const previous = rest.pop() ?? null;
  trail = rest;
  return previous;
}

/** "Movies/2026" or "VidoraX/Movies/2026", by the folders' names; `root` for the top, null when there is no such folder. */
export function folderAtPath(path: string, folders: readonly Pick<FolderEntry, 'id' | 'name' | 'parentId'>[], rootNames: readonly string[]): string | null {
  const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
  let names = path.split(/[/\\›]/).filter((name) => name.trim() !== '');
  if (names[0] && rootNames.some((root) => same(root, names[0]!)) && !folders.some((folder) => !folder.parentId && same(folder.name, names[0]!))) names = names.slice(1);
  let at: string | null = null;
  for (const name of names) {
    const next = folders.find((folder) => (folder.parentId ?? null) === at && same(folder.name, name));
    if (!next) return null;
    at = next.id;
  }
  return at ?? ROOT_FOLDER;
}
