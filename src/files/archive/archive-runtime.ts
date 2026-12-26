/** Guide screen 57 on real files: what is in an archive, taking files out of it, making one. */
import * as Crypto from 'expo-crypto';
import type { File } from 'expo-file-system';

import type { FileEntry } from '@/files/api';
import { bytesOf } from '@/files/engine/files-query';
import { createLocalFile, deleteLocalFile, isLocalFileId, rewriteLocalFile, type LocalFile } from '@/files/local/local-files';
import { copyBytes, fileOnPhone, reading, readingFile, scratchFile, writingFile } from '@/files/ops/bytes';
import { logOperation } from '@/files/ops/history';
import { addJob } from '@/files/ops/jobs';
import { fileLabel } from '@/files/ui/file-fields';

import { archiveKindOf } from './archive-kind';
import type { ByteSource, Checkpoint } from './byte-file';
import { extractTarEntry, gunzip, readTar, type TarEntry } from './tar-read';
import { ArchiveError, extractZipEntry, readZip, type ArchiveEntry, type ZipEntry } from './zip-read';
import { ZipWriter, type ZipLevel } from './zip-write';

export { archiveKindOf, type ArchiveKind } from './archive-kind';

type Opened = { entries: ArchiveEntry[]; extract: (entry: ArchiveEntry, target: File, step: Checkpoint, password?: string) => Promise<void> };

function openZip(source: ByteSource): Opened {
  return {
    entries: readZip(source),
    extract: (entry, target, step, password) => writingFile(target, (sink) => extractZipEntry(source, entry as ZipEntry, sink, step, password)),
  };
}
function openTar(source: ByteSource): Opened {
  return { entries: readTar(source), extract: (entry, target, step) => writingFile(target, (sink) => extractTarEntry(source, entry as TarEntry, sink, step)) };
}

/** A `.gz` with one file inside is an archive of that one file; its size is only known once it is unpacked. */
async function withArchive<T>(archive: FileEntry, work: (opened: Opened) => Promise<T>, step: Checkpoint): Promise<T> {
  const kind = archiveKindOf(archive.fileName);
  if (kind === 'other') throw new ArchiveError('unsupported');
  if (kind !== 'gz') return reading(archive, (source) => work(kind === 'zip' ? openZip(source) : openTar(source)));
  const unpacked = scratchFile('unpacked');
  try {
    const inner = await reading(archive, (source) => writingFile(unpacked, (sink) => gunzip(source, sink, () => step(0))));
    const label = fileLabel(archive);
    const isTar = /\.(tgz|tar\.gz)$/i.test(label);
    return await readingFile(unpacked, (source) => {
      if (isTar) return work(openTar(source));
      const path = inner ?? (label.replace(/\.gz$/i, '') || 'file');
      const only: ArchiveEntry = { path, folder: false, size: source.size, compressedSize: bytesOf(archive.fileSize), encrypted: false, modifiedAt: null };
      return work({ entries: [only], extract: async (_entry, target) => void (await copyBytes(unpacked, target, step)) });
    });
  } finally {
    if (unpacked.exists) unpacked.delete();
  }
}

/** #841: the files in it. */
export const listArchive = (archive: FileEntry): Promise<ArchiveEntry[]> => withArchive(archive, async (opened) => opened.entries.filter((entry) => !entry.folder), async () => undefined);

/**
 * Takes files out (#837, #839, #842, #847): all of them, or only `paths`. A file in a folder of the archive keeps its
 * name; the folders themselves become part of the name only when two files would be called the same.
 */
export async function extractArchive(
  archive: FileEntry,
  options: { paths?: ReadonlySet<string>; password?: string; folderId: string | null; taken: readonly string[] },
): Promise<LocalFile[]> {
  const files = await addJob('extract', fileLabel(archive), Math.max(1, bytesOf(archive.fileSize)), (step) =>
    withArchive(
      archive,
      async (opened) => {
        const wanted = opened.entries.filter((entry) => !entry.folder && (!options.paths || options.paths.has(entry.path)));
        if (wanted.length === 0) throw new ArchiveError('damaged');
        const total = wanted.reduce((sum, entry) => sum + entry.size, 0) || 1;
        // The job counts the archive's own bytes, so its bar fits whatever comes out.
        const scale = bytesOf(archive.fileSize) / total;
        const made: LocalFile[] = [];
        let done = 0;
        try {
          for (const entry of wanted) {
            made.push(
              await createLocalFile({
                name: entry.path.split('/').pop()!,
                folderId: options.folderId,
                taken: options.taken,
                modifiedAt: entry.modifiedAt,
                write: (target) => opened.extract(entry, target, (bytes) => step((done + bytes) * scale), options.password),
              }),
            );
            done += entry.size;
          }
        } catch (error) {
          // All or nothing: half an archive is worse than none.
          for (const file of made) deleteLocalFile(file.id);
          throw error;
        }
        return made;
      },
      step,
    ),
  );
  logOperation('extract', fileLabel(archive), files.length);
  return files;
}

const random = (size: number) => Crypto.getRandomBytes(size);

async function addAll(writer: ZipWriter, files: readonly { path: string; file: FileEntry }[], step: Checkpoint, before: number): Promise<void> {
  let done = before;
  for (const { path, file } of files) {
    const source = await fileOnPhone(file);
    await readingFile(source, (bytes) => writer.add(path, bytes, Date.parse(file.downloadedAt ?? '') || Date.now(), (read) => step(done + read)));
    done += bytesOf(file.fileSize);
  }
}

function uniquePaths(files: readonly FileEntry[], used: readonly string[] = []): { path: string; file: FileEntry }[] {
  const taken = new Set(used.map((path) => path.toLocaleLowerCase()));
  return files.map((file) => {
    const label = fileLabel(file);
    const dot = label.lastIndexOf('.');
    let path = label;
    for (let n = 2; taken.has(path.toLocaleLowerCase()); n += 1) path = dot > 0 ? `${label.slice(0, dot)} (${n})${label.slice(dot)}` : `${label} (${n})`;
    taken.add(path.toLocaleLowerCase());
    return { path, file };
  });
}

/** #836 Create ZIP, with the compression (#843) and, if given, a password (#840). */
export async function createZip(files: readonly FileEntry[], options: { name: string; folderId: string | null; taken: readonly string[]; level: ZipLevel; password?: string }): Promise<LocalFile> {
  const total = files.reduce((sum, file) => sum + bytesOf(file.fileSize), 0);
  const zip = await addJob('compress', options.name, total, (step) =>
    createLocalFile({
      name: options.name,
      folderId: options.folderId,
      taken: options.taken,
      write: (target) =>
        writingFile(target, async (sink) => {
          const writer = new ZipWriter(sink, { level: options.level, password: options.password, random });
          await addAll(writer, uniquePaths(files), step, 0);
          writer.finish();
        }),
    }),
  );
  logOperation('compress', zip.name, files.length);
  return zip;
}

/**
 * #846 Add to archive: a new ZIP with what was in the old one and the new files. A ZIP made in VidoraX is replaced (the
 * old one stays as a version); any other stays as it is and the new one is put beside it.
 */
export async function addToZip(archive: FileEntry, files: readonly FileEntry[], level: ZipLevel): Promise<void> {
  const label = fileLabel(archive);
  const oldBytes = bytesOf(archive.fileSize);
  const total = oldBytes + files.reduce((sum, file) => sum + bytesOf(file.fileSize), 0);
  const built = scratchFile('archive.zip');
  const unpacked = scratchFile('entry');
  try {
    await addJob('compress', label, total, async (step) => {
      await writingFile(built, (sink) =>
        reading(archive, async (source) => {
          const old = openZip(source);
          const kept = old.entries.filter((entry) => !entry.folder);
          if (kept.some((entry) => entry.encrypted)) throw new ArchiveError('needs-password');
          const writer = new ZipWriter(sink, { level, random });
          for (const [index, entry] of kept.entries()) {
            unpacked.create({ overwrite: true });
            await old.extract(entry, unpacked, async () => step((oldBytes * index) / kept.length));
            await readingFile(unpacked, (bytes) => writer.add(entry.path, bytes, entry.modifiedAt ?? Date.now(), async () => step((oldBytes * index) / kept.length)));
          }
          await addAll(writer, uniquePaths(files, kept.map((entry) => entry.path)), step, oldBytes);
          writer.finish();
        }),
      );
      const put = async (target: File) => void (await copyBytes(built, target, async () => step(total)));
      if (isLocalFileId(archive.id)) {
        await rewriteLocalFile(archive.id, (target) => {
          target.create({ overwrite: true });
          return put(target);
        });
      } else {
        await createLocalFile({ name: label, folderId: archive.folderId, taken: [label], write: put });
      }
    });
  } finally {
    for (const file of [built, unpacked]) if (file.exists) file.delete();
  }
  logOperation('compress', label, files.length);
}
