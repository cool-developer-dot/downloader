/**
 * #819 Find duplicates over every file the Files tab lists: VidoraX's library, the files made in Files and the ones the
 * browser saved to Android's Downloads. Library files are hashed by the native engine; as soon as a file from elsewhere
 * has the same size, that group is compared by MD5, read the same way for all of them.
 */
import { fileOnPhone } from '@/files/ops/bytes';
import type { FileEntry } from '@/files/ui/files-index';
import { isLibraryFileId } from '@/files/ui/library-files';
import { fileIntegrity } from '@/downloads/v2/file-integrity';
import { listAllFiles } from '@/screens/files/hooks/use-files-data';

import { groupsFromHashes, sizeCandidates } from './cleanup-model';

/** Hashes stay until VidoraX closes, so a second look is quick. */
const known = new Map<string, string>();

async function hashOf(file: FileEntry, native: boolean): Promise<string | null> {
  const key = `${native ? 'native' : 'md5'}|${file.id}|${file.fileSize}|${file.downloadedAt ?? ''}`;
  const before = known.get(key);
  if (before) return before;
  const hash = native ? await fileIntegrity()?.computeChecksum?.(file.id) : (await fileOnPhone(file)).info({ md5: true }).md5;
  if (hash) known.set(key, hash);
  return hash ?? null;
}

export async function findDuplicates(opts: { signal: AbortSignal; onProgress: (done: number, total: number) => void }): Promise<{ hash: string; items: FileEntry[] }[]> {
  const files = (await listAllFiles()).filter((file) => file.localAvailability === 'available');
  const byId = new Map(files.map((file) => [file.id, file] as const));
  const groups = sizeCandidates(files);
  const total = groups.reduce((sum, ids) => sum + ids.length, 0);
  const hashes = new Map<string, string>();
  let done = 0;
  opts.onProgress(0, total);
  for (const ids of groups) {
    const native = ids.every(isLibraryFileId);
    for (const id of ids) {
      if (opts.signal.aborted) return [];
      const cancel = () => fileIntegrity()?.cancelChecksum?.(id);
      if (native) opts.signal.addEventListener('abort', cancel, { once: true });
      const hash = await hashOf(byId.get(id)!, native).catch(() => null);
      opts.signal.removeEventListener('abort', cancel);
      if (hash) hashes.set(id, `${native ? 'n' : 'm'}:${hash}`);
      done += 1;
      opts.onProgress(done, total);
    }
  }
  return groupsFromHashes(files, hashes);
}
