/** Storage's finders: empty folders (#820), empty files (#971) and pictures that look the same (#821). Pure. */

type FolderNode = { id: string; parentId: string | null };

/** Folders with no file in them or in any folder under them; the deepest first, so each is empty when its turn comes. */
export function emptyFolders<T extends FolderNode>(folders: readonly T[], files: readonly { folderId: string | null }[]): T[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder] as const));
  const used = new Set<string>();
  for (const file of files) {
    for (let id = file.folderId; id && !used.has(id); id = byId.get(id)?.parentId ?? null) used.add(id);
  }
  const depth = (folder: T) => {
    let steps = 0;
    for (let at = folder.parentId; at && steps < 100; at = byId.get(at)?.parentId ?? null) steps += 1;
    return steps;
  };
  return folders
    .filter((folder) => !used.has(folder.id))
    .map((folder) => ({ folder, depth: depth(folder) }))
    .sort((a, b) => b.depth - a.depth)
    .map((entry) => entry.folder);
}

const BITS = Array.from({ length: 16 }, (_, value) => value.toString(2).replace(/0/g, '').length);

/** How many of the 64 bits of two picture hashes (hex) differ. */
export function hashDistance(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let distance = 0;
  for (let at = 0; at < a.length; at += 1) distance += BITS[Number.parseInt(a[at]!, 16) ^ Number.parseInt(b[at]!, 16)] ?? 4;
  return distance;
}

/** The most that two average colours (`rrggbb`) may differ, of 255, in red, green or blue. */
const COLOUR_LIMIT = 32;

/** `shape:colour`, as the picture page makes it: nearly the same shapes, in nearly the same colours. */
function looksAlike(a: string, b: string, limit: number): boolean {
  const [shapeA = '', colourA = ''] = a.split(':');
  const [shapeB = '', colourB = ''] = b.split(':');
  if (hashDistance(shapeA, shapeB) > limit) return false;
  return [0, 2, 4].every((at) => {
    const apart = Math.abs(Number.parseInt(colourA.slice(at, at + 2), 16) - Number.parseInt(colourB.slice(at, at + 2), 16));
    return !(apart > COLOUR_LIMIT);
  });
}

/** Pictures whose hashes are at most `limit` bits apart, in groups of two or more. */
export function similarGroups<T>(pictures: readonly { hash: string; item: T }[], limit = 6): { hash: string; items: T[] }[] {
  const groups: { hash: string; items: T[] }[] = [];
  for (const { hash, item } of pictures) {
    const near = groups.find((group) => looksAlike(group.hash, hash, limit));
    if (near) near.items.push(item);
    else groups.push({ hash, items: [item] });
  }
  return groups.filter((group) => group.items.length > 1);
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** #863: whether the weekly clean should run now. */
export const cleanIsDue = (settings: { scheduledClean: boolean; lastClean: number }, now: number): boolean => settings.scheduledClean && now - settings.lastClean >= WEEK;
