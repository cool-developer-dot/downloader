import { useEffect, useMemo, useState } from 'react';

import { useMediaTagsStore } from '@/media-edit/media-tags-store';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

import { loadFileTags } from './media-file-tags';
import type { MusicTags } from './music-groups';

/** How many files are read before the screen is told: few enough to show progress, many enough not to flicker. */
const BATCH = 8;

/** The tags of these songs, filled in as their files are read; an artist the user typed (#375) wins over the file's. */
export function useMusicTags(items: readonly LibraryItem[] | null, enabled: boolean): { tags: Record<string, MusicTags>; reading: boolean } {
  const [tags, setTags] = useState<Record<string, MusicTags>>({});
  const [reading, setReading] = useState(false);
  const artists = useMediaTagsStore((state) => state.artists);
  useEffect(() => {
    if (!enabled || !items || items.length === 0) return undefined;
    let live = true;
    void (async () => {
      setReading(true);
      for (let start = 0; live && start < items.length; start += BATCH) {
        const batch = items.slice(start, start + BATCH);
        const read = await Promise.all(batch.map((item) => loadFileTags(item.id)));
        if (!live) return;
        setTags((all) => ({
          ...all,
          ...Object.fromEntries(batch.map((item, i) => [item.id, { artist: read[i]?.artist ?? null, album: read[i]?.album ?? null, genre: read[i]?.genre ?? null }])),
        }));
      }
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
