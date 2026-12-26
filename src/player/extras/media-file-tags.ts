/** The tags inside a library file (`media-tags-reader`), read once per file and run. */

import { File, FileMode } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { resolvePlaybackSource } from '../resolve-playback-source';
import { ensurePlaybackSourceRuntime } from '../resolve-playback-source.runtime';
import { readFileTags, type FileTags } from './media-tags-reader';

const cache = new Map<string, Promise<FileTags | null>>();

async function read(mediaId: string): Promise<FileTags | null> {
  ensurePlaybackSourceRuntime();
  const { uri } = await resolvePlaybackSource(mediaId);
  if (/^https?:/i.test(uri)) return null;
  const file = new File(uri);
  const handle = file.open(FileMode.ReadOnly);
  try {
    return readFileTags({
      size: file.size ?? 0,
      read: (offset, length) => {
        handle.offset = offset;
        return handle.readBytes(length);
      },
    });
  } finally {
    handle.close();
  }
}

/** Null when the file can't be read (gone, a stream). */
export function loadFileTags(mediaId: string): Promise<FileTags | null> {
  let pending = cache.get(mediaId);
  if (!pending) {
    pending = read(mediaId).catch(() => null);
    cache.set(mediaId, pending);
  }
  return pending;
}

export function useFileTags(mediaId: string | null): FileTags | null {
  const [state, setState] = useState<{ id: string | null; tags: FileTags | null }>({ id: null, tags: null });
  useEffect(() => {
    if (!mediaId) return undefined;
    let live = true;
    void loadFileTags(mediaId).then((tags) => {
      if (live) setState({ id: mediaId, tags });
    });
    return () => {
      live = false;
    };
  }, [mediaId]);
  return state.id === mediaId ? state.tags : null;
}
