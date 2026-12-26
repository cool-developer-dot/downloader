/** Reads TAR files and unpacks gzip (guide 57: "7z/TAR/GZ"). Pure. */
import { PIECE, safeEntryPath, u32, type ByteSink, type ByteSource, type Checkpoint } from './byte-file';
import { crc32 } from './crc32';
import { DamagedArchiveError, Inflater, joinBytes } from './inflate';
import { textOf } from './zip-crypto';
import { ArchiveError, MAX_ENTRIES, MAX_TOTAL_BYTES, type ArchiveEntry } from './zip-read';

export type TarEntry = ArchiveEntry & { dataAt: number };

const BLOCK = 512;

function field(header: Uint8Array, at: number, length: number): string {
  let end = at;
  while (end < at + length && header[end] !== 0) end += 1;
  return textOf(header.subarray(at, end));
}

function octal(header: Uint8Array, at: number, length: number): number {
  // Sizes of 8 GB and more are kept as a binary number.
  if (header[at]! & 0x80) {
    let value = 0;
    for (let i = at + 1; i < at + length; i += 1) value = value * 256 + header[i]!;
    return value;
  }
  return parseInt(field(header, at, length).trim() || '0', 8);
}

export function readTar(source: ByteSource): TarEntry[] {
  const entries: TarEntry[] = [];
  let longName: string | null = null;
  let at = 0;
  while (at + BLOCK <= source.size) {
    const header = source.read(at, BLOCK);
    if (header.every((value) => value === 0)) break;
    let sum = 0;
    for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : header[i]!;
    const size = octal(header, 124, 12);
    if (sum !== octal(header, 148, 8) || !Number.isFinite(size) || size < 0) throw new ArchiveError('damaged');
    const type = String.fromCharCode(header[156]!);
    const dataAt = at + BLOCK;
    at = dataAt + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'L' || type === 'x') {
      if (size > 65536) throw new ArchiveError('damaged');
      const text = source.read(dataAt, size);
      longName = type === 'L' ? field(text, 0, size) : (/\d+ path=([^\n]*)\n/.exec(textOf(text))?.[1] ?? longName);
      continue;
    }
    const prefix = field(header, 257, 5) === 'ustar' ? field(header, 345, 155) : '';
    const name: string = longName ?? (prefix ? `${prefix}/` : '') + field(header, 0, 100);
    longName = null;
    const path = safeEntryPath(name);
    // Files and folders only: links and devices have no place here.
    if (!path || !(type === '0' || type === '\0' || type === '5' || type === '7')) continue;
    if (dataAt + size > source.size) throw new ArchiveError('damaged');
    entries.push({ path, folder: type === '5' || name.endsWith('/'), size, compressedSize: size, encrypted: false, modifiedAt: octal(header, 136, 12) * 1000 || null, dataAt });
    if (entries.length > MAX_ENTRIES) throw new ArchiveError('too-many');
  }
  if (entries.length === 0) throw new ArchiveError('damaged');
  return entries;
}

export async function extractTarEntry(source: ByteSource, entry: TarEntry, sink: ByteSink, checkpoint: Checkpoint): Promise<void> {
  for (let done = 0; done < entry.size; ) {
    const part = source.read(entry.dataAt + done, Math.min(PIECE, entry.size - done));
    if (part.length === 0) throw new ArchiveError('damaged');
    sink.write(part);
    done += part.length;
    await checkpoint(done);
  }
}

/** Unpacks a `.gz`; returns the name kept inside it, if any. `checkpoint` counts the bytes of the packed file. */
export async function gunzip(source: ByteSource, sink: ByteSink, checkpoint: Checkpoint): Promise<string | null> {
  const head = source.read(0, Math.min(source.size, 65536));
  if (head.length < 18 || head[0] !== 0x1f || head[1] !== 0x8b || head[2] !== 8) throw new ArchiveError('damaged');
  const flags = head[3]!;
  let at = 10;
  const text = (): string => {
    const start = at;
    while (at < head.length && head[at] !== 0) at += 1;
    return textOf(head.subarray(start, at++));
  };
  if (flags & 4) at += 2 + (head[at]! | (head[at + 1]! << 8));
  const name = flags & 8 ? text() : null;
  if (flags & 16) text();
  if (flags & 2) at += 2;
  const inflater = new Inflater(() => {
    const bytes = at < source.size ? source.read(at, Math.min(PIECE, source.size - at)) : new Uint8Array(0);
    at += bytes.length;
    return bytes;
  });
  let crc = 0;
  let total = 0;
  try {
    for (let part = inflater.next(); part; part = inflater.next()) {
      total += part.length;
      if (total > MAX_TOTAL_BYTES) throw new ArchiveError('too-large');
      if (total > 100 * 1024 * 1024 && total > source.size * 200) throw new ArchiveError('bomb');
      crc = crc32(part, crc);
      sink.write(part);
      await checkpoint(at);
    }
  } catch (error) {
    if (error instanceof DamagedArchiveError) throw new ArchiveError('damaged');
    throw error;
  }
  const rest = inflater.leftover();
  const trailer = rest.length >= 8 ? rest : joinBytes([rest, at < source.size ? source.read(at, 8) : new Uint8Array(0)]);
  if (trailer.length < 8 || u32(trailer, 0) !== crc) throw new ArchiveError('damaged');
  return name ? safeEntryPath(name).split('/').pop() || null : null;
}
