/** #623 Artist / Album / Genre: songs by what their file says. Pure. */

export type MusicTags = { artist: string | null; album: string | null; genre: string | null };
export type MusicGroupBy = keyof MusicTags;
export const MUSIC_GROUPS: readonly MusicGroupBy[] = ['artist', 'album', 'genre'];

export type MusicGroup<T> = { name: string | null; items: T[] };

/** By name, A to Z whatever the case; songs without that tag last, under `name: null`. */
export function groupMusic<T>(items: readonly T[], tagsOf: (item: T) => MusicTags | null | undefined, by: MusicGroupBy): MusicGroup<T>[] {
  const groups = new Map<string, MusicGroup<T>>();
  for (const item of items) {
    const name = tagsOf(item)?.[by]?.trim() || null;
    const key = name?.toLowerCase() ?? '';
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { name, items: [item] });
  }
  return [...groups.values()].sort((a, b) => (a.name == null ? 1 : b.name == null ? -1 : a.name.localeCompare(b.name)));
}
