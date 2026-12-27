/** #821 Similar images: a 64-bit picture hash of every photo, compared. Nothing leaves the phone. */
import { fileOnPhone } from '@/files/ops/bytes';
import type { FileEntry } from '@/files/ui/files-index';
import { listAllFiles } from '@/screens/files/hooks/use-files-data';
import { pictureHash } from '@/screens/files/viewers/canvas';

import { similarGroups } from './find-items';

const MAX_BYTES = 30 * 1024 * 1024;
/** Pictures read and decoded side by side. */
const AT_ONCE = 3;
/** Hashes stay until VidoraX closes, so a second look is quick. */
const hashes = new Map<string, string>();

export async function findSimilarImages(opts: { signal: AbortSignal; onProgress: (done: number, total: number) => void }): Promise<{ hash: string; items: FileEntry[] }[]> {
  const pictures = (await listAllFiles()).filter((file) => file.fileType === 'image');
  const found: (string | null)[] = [];
  let next = 0;
  let done = 0;
  const work = async () => {
    for (let index = next++; index < pictures.length && !opts.signal.aborted; index = next++) {
      const item = pictures[index]!;
      const key = `${item.id}|${item.fileSize}`;
      const hash =
        hashes.get(key) ??
        (await fileOnPhone(item)
          .then((file) => ((file.size ?? 0) > MAX_BYTES ? null : file.base64()))
          .then((base64) => (base64 ? pictureHash(base64, item.mimeType ?? 'image/jpeg') : null))
          .catch(() => null));
      if (hash) hashes.set(key, hash);
      found[index] = hash;
      opts.onProgress((done += 1), pictures.length);
    }
  };
  opts.onProgress(0, pictures.length);
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (opts.signal.aborted) return [];
  const hashed = pictures.flatMap((item, index) => (found[index] ? [{ hash: found[index], item }] : []));
  return similarGroups(hashed);
}
