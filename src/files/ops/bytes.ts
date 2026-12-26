/** Reads and writes a file's bytes, wherever the file is: VidoraX's library, `my-files/`, or Android's Downloads. */
import { File, FileMode, Paths } from 'expo-file-system';

import type { ByteSink, ByteSource, Checkpoint } from '@/files/archive/byte-file';
import { isLocalFileId, localFile } from '@/files/local/local-files';
import { copySystemDownload, isSystemDownloadId } from '@/files/system-downloads/system-downloads';

export type FileRef = { id: string; fileName: string };

const COPY_PIECE = 1024 * 1024;

/** The file on the phone. One in Android's Downloads is first copied to the cache, once. */
export async function fileOnPhone(ref: FileRef): Promise<File> {
  if (isLocalFileId(ref.id)) {
    const file = localFile(ref.id);
    if (!file) throw new Error('missing');
    return file;
  }
  if (isSystemDownloadId(ref.id)) return copySystemDownload(ref);
  const { resolveCompletedMedia } = await import('@/downloads/completed-file/action-service');
  return new File((await resolveCompletedMedia(ref.id)).finalPath);
}

/** Opens a file for reading any part of it, and closes it whatever happens. */
export async function readingFile<T>(file: File, work: (source: ByteSource) => T | Promise<T>): Promise<T> {
  const handle = file.open(FileMode.ReadOnly);
  try {
    const size = handle.size ?? file.size ?? 0;
    return await work({
      size,
      read: (offset, length) => {
        handle.offset = offset;
        return handle.readBytes(Math.max(0, Math.min(length, size - offset)));
      },
    });
  } finally {
    handle.close();
  }
}

export const reading = async <T>(ref: FileRef, work: (source: ByteSource, file: File) => T | Promise<T>): Promise<T> => {
  const file = await fileOnPhone(ref);
  return readingFile(file, (source) => work(source, file));
};

/** Writes a file from its start. */
export async function writingFile<T>(file: File, work: (sink: ByteSink) => T | Promise<T>): Promise<T> {
  const handle = file.open(FileMode.WriteOnly);
  try {
    return await work({ write: (bytes) => handle.writeBytes(bytes) });
  } finally {
    handle.close();
  }
}

/** Copies `from` into the (existing) file `to`; `step` gets the bytes done, after `before`. */
export async function copyBytes(from: File, to: File, step: Checkpoint, before = 0): Promise<number> {
  return readingFile(from, (source) =>
    writingFile(to, async (sink) => {
      for (let at = 0; at < source.size; ) {
        const piece = source.read(at, COPY_PIECE);
        if (piece.length === 0) throw new Error('ends too early');
        sink.write(piece);
        at += piece.length;
        await step(before + at);
      }
      return source.size;
    }),
  );
}

/** A new, empty file in the cache for work that isn't kept. */
export function scratchFile(name: string): File {
  const file = new File(Paths.cache, `work-${Date.now().toString(36)}-${name}`);
  file.create({ overwrite: true, intermediates: true });
  return file;
}

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
export const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
