/** #821 Similar images: a 64-bit picture hash of every photo, compared. Nothing leaves the phone. */
import { reading, toBase64 } from '@/files/ops/bytes';
import type { FileEntry } from '@/files/ui/files-index';
import { listAllFiles } from '@/screens/files/hooks/use-files-data';
import { pictureHash } from '@/screens/files/viewers/canvas';

import { similarGroups } from './find-items';

const MAX_BYTES = 30 * 1024 * 1024;
/** Hashes stay until VidoraX closes, so a second look is quick. */
const hashes = new Map<string, string>();

export async function findSimilarImages(opts: { signal: AbortSignal; onProgress: (done: number, total: number) => void }): Promise<{ hash: string; items: FileEntry[] }[]> {
  const pictures = (await listAllFiles()).filter((file) => file.fileType === 'image');
  const hashed: { hash: string; item: FileEntry }[] = [];
  for (const [index, item] of pictures.entries()) {
    if (opts.signal.aborted) return [];
    opts.onProgress(index, pictures.length);
    const key = `${item.id}|${item.fileSize}`;
    const hash =
      hashes.get(key) ??
      (await reading(item, (source) => (source.size > MAX_BYTES ? null : toBase64(source.read(0, source.size))))
        .then((base64) => (base64 ? pictureHash(base64, item.mimeType ?? 'image/jpeg') : null))
        .catch(() => null));
    if (!hash) continue;
    hashes.set(key, hash);
    hashed.push({ hash, item });
  }
  return similarGroups(hashed);
}
