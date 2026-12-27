/** A piece of the user's own text kept with a video or song (a note, lyrics), on this phone only (MMKV). */

import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { mmkvKeys } from '@/storage/constants';
import { createStore } from '@/store/shared/create-store';

type Texts = Record<string, string>;

/** At most this many entries; the oldest go first. */
const MAX_ENTRIES = 500;

export function normalizeTexts(value: unknown, maxLength: number): Texts {
  if (!value || typeof value !== 'object') return {};
  const entries = Object.entries(value as Record<string, unknown>).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0,
  );
  return Object.fromEntries(entries.slice(-MAX_ENTRIES).map(([id, text]) => [id, text.slice(0, maxLength)]));
}

function createMediaTexts(key: string, maxLength: number) {
  const read = () => {
    try {
      return normalizeTexts(mmkvGetObject(key), maxLength);
    } catch {
      return {};
    }
  };
  const useStore = createStore<{ byId: Texts }>()(() => ({ byId: read() }));
  const write = (byId: Texts) => {
    try {
      mmkvSetObject(key, byId);
    } catch {
      // Kept for this run.
    }
    useStore.setState({ byId });
  };
  return {
    maxLength,
    // Named like a hook: React Compiler caches any other call, and a cached hook crashes the screen on its next render.
    useText: (id: string | null | undefined) => useStore((state) => (id ? (state.byId[id] ?? '') : '')),
    get: (id: string) => useStore.getState().byId[id] ?? '',
    set: (id: string, text: string) => {
      const { [id]: _old, ...rest } = useStore.getState().byId;
      write(normalizeTexts(text.trim() ? { ...rest, [id]: text } : rest, maxLength));
    },
    forget: (ids: readonly string[]) => {
      const byId = useStore.getState().byId;
      if (ids.some((id) => id in byId)) write(Object.fromEntries(Object.entries(byId).filter(([id]) => !ids.includes(id))));
    },
  };
}

/** #727 Video notes. */
export const videoNotes = createMediaTexts(mmkvKeys.playerVideoNotes, 4_000);
/** #639 / #640: lyrics the user typed, pasted or loaded. */
export const savedLyrics = createMediaTexts(mmkvKeys.playerLyrics, 40_000);

/** Both, when a video leaves the app or moves to the private folder. */
export function forgetMediaTexts(ids: readonly string[]): void {
  videoNotes.forget(ids);
  savedLyrics.forget(ids);
}
