/** Makes ZIP files (guide 57: Create ZIP, Add to archive, Compression level, Password-protected ZIP). Pure. */
import { PIECE, type ByteSink, type ByteSource, type Checkpoint } from './byte-file';
import { crc32 } from './crc32';
import { deflatePiece } from './deflate';
import { utf8Bytes, ZipCrypto, ZIP_CRYPTO_HEADER } from './zip-crypto';
import { ArchiveError } from './zip-read';

export const ZIP_LEVELS = ['none', 'fast', 'best'] as const;
export type ZipLevel = (typeof ZIP_LEVELS)[number];
const EFFORT: Record<Exclude<ZipLevel, 'none'>, number> = { fast: 6, best: 96 };

/** Already compressed: squeezing them again costs time and saves nothing. */
const PACKED = /\.(mp4|m4v|mkv|webm|mov|avi|3gp|ts|flv|mp3|m4a|aac|ogg|opus|flac|jpe?g|png|gif|webp|heic|avif|zip|rar|7z|gz|bz2|xz|apk|epub|docx|xlsx|pptx|pdf)$/i;

/** 4 GB is the plain ZIP format's limit. */
const LIMIT = 0xffffffff;

type Written = { name: Uint8Array; crc: number; compressed: number; size: number; method: number; flags: number; date: number; time: number; at: number };

function bytes(...fields: [value: number, width: 2 | 4][]): Uint8Array {
  const out = new Uint8Array(fields.reduce((sum, [, width]) => sum + width, 0));
  let at = 0;
  for (const [value, width] of fields) {
    for (let i = 0; i < width; i += 1) out[at++] = Math.floor(value / 2 ** (8 * i)) & 255;
  }
  return out;
}

export type ZipWriterOptions = { level: ZipLevel; password?: string; random: (size: number) => Uint8Array };

/** Writes front to back only, so it works on any sink; the sizes follow each file's data ("data descriptor"). */
export class ZipWriter {
  private readonly sink: ByteSink;
  private readonly options: ZipWriterOptions;
  private at = 0;
  private readonly files: Written[] = [];

  constructor(sink: ByteSink, options: ZipWriterOptions) {
    this.sink = sink;
    this.options = options;
  }

  private write(data: Uint8Array): void {
    this.at += data.length;
    if (this.at > LIMIT) throw new ArchiveError('too-large');
    this.sink.write(data);
  }

  async add(path: string, source: ByteSource, modifiedAt: number, checkpoint: Checkpoint): Promise<void> {
    if (source.size > LIMIT) throw new ArchiveError('too-large');
    const { level, password, random } = this.options;
    const when = new Date(modifiedAt);
    const year = Math.max(1980, when.getFullYear());
    const date = ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
    const method = level === 'none' || PACKED.test(path) || source.size === 0 ? 0 : 8;
    const crypto = password ? new ZipCrypto(password) : null;
    // UTF-8 name, sizes after the data, and the password bit.
    const flags = 0x0808 | (crypto ? 1 : 0);
    const name = utf8Bytes(path);
    const file: Written = { name, crc: 0, compressed: 0, size: source.size, method, flags, date, time, at: this.at };
    this.write(bytes([0x04034b50, 4], [20, 2], [flags, 2], [method, 2], [time, 2], [date, 2], [0, 4], [0, 4], [0, 4], [name.length, 2], [0, 2]));
    this.write(name);
    const start = this.at;
    if (crypto) {
      const header = random(ZIP_CRYPTO_HEADER).slice();
      header[ZIP_CRYPTO_HEADER - 1] = time >> 8;
      this.write(crypto.encrypt(header));
    }
    let read = 0;
    while (read < source.size) {
      const piece = source.read(read, Math.min(PIECE, source.size - read));
      if (piece.length === 0) throw new ArchiveError('damaged');
      read += piece.length;
      file.crc = crc32(piece, file.crc);
      const packed = method === 8 ? deflatePiece(piece, read >= source.size, EFFORT[level as keyof typeof EFFORT]) : piece;
      this.write(crypto ? crypto.encrypt(packed.slice()) : packed);
      await checkpoint(read);
    }
    file.compressed = this.at - start;
    this.write(bytes([0x08074b50, 4], [file.crc, 4], [file.compressed, 4], [file.size, 4]));
    this.files.push(file);
  }

  finish(): void {
    const start = this.at;
    for (const f of this.files) {
      this.write(
        bytes([0x02014b50, 4], [20, 2], [20, 2], [f.flags, 2], [f.method, 2], [f.time, 2], [f.date, 2], [f.crc, 4], [f.compressed, 4], [f.size, 4], [f.name.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [f.at, 4]),
      );
      this.write(f.name);
    }
    const size = this.at - start;
    this.write(bytes([0x06054b50, 4], [0, 2], [0, 2], [this.files.length, 2], [this.files.length, 2], [size, 4], [start, 4], [0, 2]));
  }
}
