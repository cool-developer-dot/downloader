import { useEffect, useMemo, useState } from 'react';

import { useMediaTagsStore } from '@/media-edit/media-tags-store';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { mmkvKeys } from '@/storage/constants/mmkv-keys';
import { isBrowserMediaId } from './browser-media';
import { loadFileTags } from './media-file-tags';
import type { MusicTags } from './music-groups';

/** How many files are read before the screen is told: few enough to show progress, many enough not to flicker. */
const BATCH = 8;

const NO_TAGS: MusicTags = { artist: null, album: null, genre: null };

/** The tags read in earlier runs, of the browser's downloads only: the library's own files are read in place. */
function readBefore(): Record<string, MusicTags> {
  try {
    return mmkvGetObject<Record<string, MusicTags>>(mmkvKeys.musicTagsRead) ?? {};
  } catch {
    return {};
  }
}

/** Keeps what was read, and forgets the songs that are gone. */
function keepRead(read: Record<string, MusicTags>, items: readonly { id: string }[]): void {
  mmkvSetObject(mmkvKeys.musicTagsRead, Object.fromEntries(items.filter(({ id }) => isBrowserMediaId(id) && read[id]).map(({ id }) => [id, read[id]!])));
}

/** The tags of these songs, filled in as their files are read; an artist the user typed (#375) wins over the file's. */
export function useMusicTags(items: readonly { id: string }[] | null, enabled: boolean): { tags: Record<string, MusicTags>; reading: boolean } {
  const [tags, setTags] = useState<Record<string, MusicTags>>({});
  const [reading, setReading] = useState(false);
  const artists = useMediaTagsStore((state) => state.artists);
  useEffect(() => {
    if (!enabled || !items || items.length === 0) return undefined;
    let live = true;
    void (async () => {
      const known = readBefore();
      const unread = items.filter((item) => !known[item.id]);
      setTags((all) => ({ ...all, ...known }));
      setReading(unread.length > 0);
      for (let start = 0; live && start < unread.length; start += BATCH) {
        const batch = unread.slice(start, start + BATCH);
        const read = await Promise.all(batch.map((item) => loadFileTags(item.id)));
        batch.forEach(({ id }, i) => {
          const { artist, album, genre } = read[i] ?? NO_TAGS;
          known[id] = { artist, album, genre };
        });
        if (!live) return;
        setTags((all) => ({ ...all, ...known }));
      }
      if (unread.length > 0) keepRead(known, items);
      if (live) setReading(false);
    })();
    return () => {
      live = false;
    };
  }, [enabled, items]);
  const withOwn = useMemo(
    () => Object.fromEntries(Object.entries(tags).map(([id, tag]) => [id, artists[id] ? { ...tag, artist: artists[id]! } : tag])),
    [artists, tags],
  );
  return { tags: withOwn, reading };
}
