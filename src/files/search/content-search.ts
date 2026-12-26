/** #814 Content search: the text files that have the words in them. Read on this phone, one after another. */
import { reading } from '@/files/ops/bytes';
import { filesExtras } from '@/files/ui/files-extras';
import type { FileEntry } from '@/files/ui/files-index';
import { viewerOf } from '@/files/ui/viewers';
import { decodeSubtitleBytes } from '@/player/subtitles/subtitle-encoding';

import { foldText } from './files-search';

const MAX_BYTES = 1024 * 1024;
/** #818 Fast index: what was read stays in memory until VidoraX closes, so the next search is at once. */
const texts = new Map<string, string>();
const keyOf = (file: FileEntry) => `${file.id}|${file.fileSize}|${file.downloadedAt}`;

export const hasText = (file: FileEntry): boolean => {
  const viewer = viewerOf(file.fileName, file.mimeType);
  return viewer === 'text' || viewer === 'code';
};

export async function filesWithText(files: readonly FileEntry[], query: string, stopped: () => boolean): Promise<Set<string>> {
  const needle = foldText(query.trim());
  const found = new Set<string>();
  if (needle.length < 2) return found;
  for (const file of files.filter(hasText)) {
    if (stopped()) break;
    const key = keyOf(file);
    const text = texts.get(key) ?? (await reading(file, (source) => foldText(decodeSubtitleBytes(source.read(0, Math.min(source.size, MAX_BYTES))).text)).catch(() => ''));
    if (filesExtras().fastIndex) texts.set(key, text);
    if (text.includes(needle)) found.add(file.id);
  }
  return found;
}
