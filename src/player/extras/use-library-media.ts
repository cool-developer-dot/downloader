import { useCallback, useEffect, useState } from 'react';

import { getV2Engine } from '@/downloads/v2/engine-port';
import { fileTypeOf } from '@/files/engine/file-types';
import { useLocalFilesStore } from '@/files/local/local-files';
import { useSystemDownloadsRevision } from '@/files/system-downloads/system-downloads';

import { loadBrowserMedia, type PlayableItem } from './browser-media';

/** The native library gives at most this many at a time. */
const PAGE = 200;
const MAX_ITEMS = 2_000;

type Kind = 'video' | 'audio' | 'any';

function isKind(item: Pick<PlayableItem, 'mimeType' | 'fileName'>, kind: Kind): boolean {
  const type = fileTypeOf(item.mimeType, item.fileName ?? '');
  return kind === 'any' ? type === 'video' || type === 'audio' : type === kind;
}

/**
 * Every video and / or audio file, newest first; null while reading. The same files as the Player tab, or with
 * `ownOnly` just VidoraX's own library: its editing tools read no other.
 */
export function useLibraryMedia(
  kind: Kind,
  { enabled = true, ownOnly = false }: { enabled?: boolean; ownOnly?: boolean } = {},
): { items: PlayableItem[] | null; reload: () => void } {
  const [items, setItems] = useState<PlayableItem[] | null>(null);
  const [round, setRound] = useState(0);
  const systemRevision = useSystemDownloadsRevision((state) => state.revision);
  const localFiles = useLocalFilesStore((state) => state.files);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    void (async () => {
      const found: PlayableItem[] = [];
      const engine = getV2Engine();
      try {
        for (let offset = 0; engine && offset < MAX_ITEMS; offset += PAGE) {
          const page = await engine.listLibrary({ sort: 'newest', limit: PAGE, offset });
          found.push(...page.items);
          if (page.items.length < PAGE) break;
        }
        if (!ownOnly) found.push(...(await loadBrowserMedia()));
      } catch {
        // What was read so far is shown.
      }
      if (live) setItems(found.filter((item) => isKind(item, kind)).sort((a, b) => b.completedAt - a.completedAt));
    })();
    return () => {
      live = false;
    };
  }, [enabled, kind, localFiles, ownOnly, round, systemRevision]);
  return { items, reload: useCallback(() => setRound((n) => n + 1), []) };
}
