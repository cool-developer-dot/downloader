/** Reads ZIP files (guide 57: Browse, Partial extract, Extract ZIP, password-protected ZIP). Pure. */
import { PIECE, safeEntryPath, u16, u32, type ByteSink, type ByteSource, type Checkpoint } from './byte-file';
import { crc32 } from './crc32';
import { DamagedArchiveError, Inflater } from './inflate';
import { textOf, ZipCrypto, ZIP_CRYPTO_HEADER } from './zip-crypto';

export type ArchiveEntry = {
  /** Its path in the archive, made safe. */
  path: string;
  folder: boolean;
  size: number;
  compressedSize: number;
  encrypted: boolean;
  modifiedAt: number | null;
};
export type ZipEntry = ArchiveEntry & { method: number; crc: number; headerAt: number; timeCheck: number; descriptor: boolean };

export type ArchiveProblem = 'damaged' | 'unsupported' | 'too-many' | 'too-large' | 'bomb' | 'wrong-password' | 'needs-password';
export class ArchiveError extends Error {
  readonly problem: ArchiveProblem;

  constructor(problem: ArchiveProblem) {
    super(problem);
    this.problem = problem;
    this.name = 'ArchiveError';
  }
}

export const MAX_ENTRIES = 10_000;
export const MAX_TOTAL_BYTES = 8 * 1024 ** 3;
/** More than this many times its own size, and more than 100 MB: made to fill the phone. */
const BOMB_RATIO = 200;
const BOMB_FLOOR = 100 * 1024 * 1024;

const END_SIZE = 22;

function dosTime(date: number, time: number): number | null {
  if (date === 0) return null;
  return new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime();
}

export function readZip(source: ByteSource): ZipEntry[] {
  const tailSize = Math.min(source.size, 65535 + END_SIZE);
  const tail = source.read(source.size - tailSize, tailSize);
  let end = -1;
  for (let i = tail.length - END_SIZE; i >= 0; i -= 1) {
    if (tail[i] === 0x50 && u32(tail, i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ArchiveError('damaged');
  let count = u16(tail, end + 10);
  let size = u32(tail, end + 12);
  let at = u32(tail, end + 16);
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) {
    const located = end - 20;
    if (located < 0 || u32(tail, located) !== 0x07064b50) throw new ArchiveError('damaged');
    const record = source.read(u64(tail, located + 8), 56);
    if (record.length < 56 || u32(record, 0) !== 0x06064b50) throw new ArchiveError('damaged');
    count = u64(record, 32);
    size = u64(record, 40);
    at = u64(record, 48);
  }
  if (count > MAX_ENTRIES) throw new ArchiveError('too-many');
  if (at + size > source.size) throw new ArchiveError('damaged');
  const directory = source.read(at, size);
  const entries: ZipEntry[] = [];
  let total = 0;
  let i = 0;
  for (let n = 0; n < count; n += 1) {
    if (i + 46 > directory.length || u32(directory, i) !== 0x02014b50) throw new ArchiveError('damaged');
    const flags = u16(directory, i + 8);
    const nameLength = u16(directory, i + 28);
    const extraLength = u16(directory, i + 30);
    const nameBytes = directory.subarray(i + 46, i + 46 + nameLength);
    const sizes = { size: u32(directory, i + 24), compressedSize: u32(directory, i + 20), headerAt: u32(directory, i + 42) };
    readZip64(directory.subarray(i + 46 + nameLength, i + 46 + nameLength + extraLength), sizes);
    const name = textOf(nameBytes);
    const path = safeEntryPath(name);
    total += sizes.size;
    if (total > MAX_TOTAL_BYTES) throw new ArchiveError('too-large');
    if (path) {
      entries.push({
        path,
        folder: /[/\\]$/.test(name),
        ...sizes,
        encrypted: (flags & 1) === 1,
        modifiedAt: dosTime(u16(directory, i + 14), u16(directory, i + 12)),
        method: u16(directory, i + 10),
        crc: u32(directory, i + 16),
        timeCheck: directory[i + 13]!,
        descriptor: (flags & 8) === 8,
      });
    }
    i += 46 + nameLength + extraLength + u16(directory, i + 32);
  }
  if (total > BOMB_FLOOR && total > source.size * BOMB_RATIO) throw new ArchiveError('bomb');
  return entries;
}

function u64(bytes: Uint8Array, at: number): number {
  return u32(bytes, at) + u32(bytes, at + 4) * 4294967296;
}

function readZip64(extra: Uint8Array, sizes: { size: number; compressedSize: number; headerAt: number }): void {
  for (let i = 0; i + 4 <= extra.length; i += 4 + u16(extra, i + 2)) {
    if (u16(extra, i) !== 1) continue;
    let at = i + 4;
    for (const key of ['size', 'compressedSize', 'headerAt'] as const) {
      if (sizes[key] === 0xffffffff && at + 8 <= extra.length) {
        sizes[key] = u64(extra, at);
        at += 8;
      }
    }
    return;
  }
}

/** Writes one file of the archive into `sink`. The checksum is checked at the end. */
export async function extractZipEntry(source: ByteSource, entry: ZipEntry, sink: ByteSink, checkpoint: Checkpoint, password?: string): Promise<void> {
  if (entry.method !== 0 && entry.method !== 8) throw new ArchiveError('unsupported');
  const header = source.read(entry.headerAt, 30);
  if (header.length < 30 || u32(header, 0) !== 0x04034b50) throw new ArchiveError('damaged');
  let at = entry.headerAt + 30 + u16(header, 26) + u16(header, 28);
  let left = entry.compressedSize;
  let crypto: ZipCrypto | null = null;
  if (entry.encrypted) {
    if (!password) throw new ArchiveError('needs-password');
    crypto = new ZipCrypto(password);
    const start = crypto.decrypt(source.read(at, ZIP_CRYPTO_HEADER).slice());
    const expected = entry.descriptor ? entry.timeCheck : entry.crc >>> 24;
    if (start[ZIP_CRYPTO_HEADER - 1] !== expected) throw new ArchiveError('wrong-password');
    at += ZIP_CRYPTO_HEADER;
    left -= ZIP_CRYPTO_HEADER;
  }
  const refill = (): Uint8Array => {
    const size = Math.min(left, PIECE);
    if (size <= 0) return new Uint8Array(0);
    const bytes = source.read(at, size);
    at += bytes.length;
    left -= bytes.length;
    return crypto ? crypto.decrypt(bytes.slice()) : bytes;
  };
  const inflater = entry.method === 8 ? new Inflater(refill) : null;
  let crc = 0;
  let written = 0;
  try {
    for (;;) {
      const part = inflater ? inflater.next() : refill();
      if (!part || part.length === 0) break;
      written += part.length;
      if (written > entry.size) throw new ArchiveError('damaged');
      crc = crc32(part, crc);
      sink.write(part);
      await checkpoint(written);
    }
  } catch (error) {
    // The one-byte check lets 1 wrong password in 256 through: what follows is then nonsense.
    if (error instanceof DamagedArchiveError) throw new ArchiveError(entry.encrypted ? 'wrong-password' : 'damaged');
    throw error;
  }
  if (written !== entry.size || crc !== entry.crc) throw new ArchiveError(entry.encrypted ? 'wrong-password' : 'damaged');
}
