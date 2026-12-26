import { useCallback, useEffect, useState } from 'react';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { fileTypeOf } from '@/files/engine/file-types';
import type { LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

/** The native library gives at most this many at a time. */
const PAGE = 200;
const MAX_ITEMS = 2_000;

/** Every video and / or audio file of the library, newest first; null while reading. */
export function useLibraryMedia(kind: 'video' | 'audio' | 'any', enabled = true): { items: LibraryItem[] | null; reload: () => void } {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    void (async () => {
      const found: LibraryItem[] = [];
      const engine = getV2Engine();
      try {
        for (let offset = 0; engine && offset < MAX_ITEMS; offset += PAGE) {
          const page = await engine.listLibrary({ sort: 'newest', limit: PAGE, offset });
          found.push(
            ...page.items.filter((item) => {
              const type = fileTypeOf(item.mimeType, item.fileName ?? '');
              return kind === 'any' ? type === 'video' || type === 'audio' : type === kind;
            }),
          );
          if (page.items.length < PAGE) break;
        }
      } catch {
        // What was read so far is shown.
      }
      if (live) setItems(found);
    })();
    return () => {
      live = false;
    };
  }, [enabled, kind, round]);
  return { items, reload: useCallback(() => setRound((n) => n + 1), []) };
}
