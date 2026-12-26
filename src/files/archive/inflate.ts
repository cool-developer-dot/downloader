/**
 * Raw DEFLATE decompression (RFC 1951), in steps: every `next()` returns up to 64 KB, so a large file never has to be in
 * memory and the caller can show progress, pause or stop between two steps. Pure.
 */

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const WINDOW = 32768;
const STEP = 65536;
const MAX_MATCH = 258;

export class DamagedArchiveError extends Error {
  constructor(message = 'damaged') {
    super(message);
    this.name = 'DamagedArchiveError';
  }
}

/** Canonical Huffman code: how many codes each length has, and the symbols in code order. */
type Huffman = { count: Uint16Array; symbol: Uint16Array };

function buildHuffman(lengths: ArrayLike<number>, from: number, size: number): Huffman {
  const count = new Uint16Array(16);
  const symbol = new Uint16Array(size);
  for (let i = 0; i < size; i += 1) count[lengths[from + i]!]! += 1;
  const offsets = new Uint16Array(16);
  for (let length = 1; length < 15; length += 1) offsets[length + 1] = offsets[length]! + count[length]!;
  let left = 1;
  for (let length = 1; length <= 15; length += 1) {
    left = left * 2 - count[length]!;
    if (left < 0) throw new DamagedArchiveError();
  }
  for (let i = 0; i < size; i += 1) {
    const length = lengths[from + i]!;
    if (length !== 0) symbol[offsets[length]!++] = i;
  }
  count[0] = 0;
  return { count, symbol };
}

let fixed: { literal: Huffman; distance: Huffman } | null = null;
function fixedTables() {
  if (!fixed) {
    const lengths = new Uint8Array(288);
    lengths.fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
    fixed = { literal: buildHuffman(lengths, 0, 288), distance: buildHuffman(new Uint8Array(30).fill(5), 0, 30) };
  }
  return fixed;
}

type Mode = 'head' | 'stored' | 'codes' | 'done';

export class Inflater {
  private readonly refill: () => Uint8Array;
  private input: Uint8Array = new Uint8Array(0);
  private at = 0;
  private hold = 0;
  private bits = 0;
  private readonly out = new Uint8Array(WINDOW + STEP + MAX_MATCH);
  /** How much of `out` holds real data, and where the part not handed out yet starts. */
  private end = 0;
  private start = 0;
  private mode: Mode = 'head';
  private last = false;
  private storedLeft = 0;
  private literal: Huffman | null = null;
  private distance: Huffman | null = null;

  /** `refill` returns the next compressed bytes (any amount), or an empty array at the end. */
  constructor(refill: () => Uint8Array) {
    this.refill = refill;
  }

  /** The next decompressed bytes (a copy), or null at the end. Throws `DamagedArchiveError`. */
  next(): Uint8Array | null {
    if (this.end > WINDOW) {
      // Keep the last 32 KB: a match may point back into it.
      this.out.copyWithin(0, this.end - WINDOW, this.end);
      this.end = WINDOW;
    }
    this.start = this.end;
    const limit = this.start + STEP;
    while (this.end < limit && this.mode !== 'done') {
      if (this.mode === 'head') this.readHead();
      else if (this.mode === 'stored') this.copyStored(limit);
      else this.decode(limit);
    }
    return this.end > this.start ? this.out.slice(this.start, this.end) : null;
  }

  /** The bytes read from `refill` that the data did not need (a gzip's trailer). */
  leftover(): Uint8Array {
    const whole = this.bits >> 3;
    const back = new Uint8Array(whole + this.input.length - this.at);
    for (let i = 0; i < whole; i += 1) back[i] = (this.hold >>> ((this.bits & 7) + i * 8)) & 255;
    back.set(this.input.subarray(this.at), whole);
    return back;
  }

  private byte(): number {
    if (this.at >= this.input.length) {
      this.input = this.refill();
      this.at = 0;
      if (this.input.length === 0) throw new DamagedArchiveError('ends too early');
    }
    return this.input[this.at++]!;
  }

  private take(count: number): number {
    while (this.bits < count) {
      this.hold |= this.byte() << this.bits;
      this.bits += 8;
    }
    const value = this.hold & ((1 << count) - 1);
    this.hold >>>= count;
    this.bits -= count;
    return value;
  }

  private symbol(huffman: Huffman): number {
    const { count, symbol } = huffman;
    let code = 0;
    let first = 0;
    let index = 0;
    let hold = this.hold;
    let bits = this.bits;
    for (let length = 1; length <= 15; length += 1) {
      if (bits === 0) {
        hold = this.byte();
        bits = 8;
      }
      code |= hold & 1;
      hold >>>= 1;
      bits -= 1;
      const here = count[length]!;
      if (code - here < first) {
        this.hold = hold;
        this.bits = bits;
        return symbol[index + (code - first)]!;
      }
      index += here;
      first = (first + here) << 1;
      code <<= 1;
    }
    throw new DamagedArchiveError();
  }

  private readHead(): void {
    if (this.last) {
      this.mode = 'done';
      return;
    }
    this.last = this.take(1) === 1;
    const type = this.take(2);
    if (type === 0) {
      this.take(this.bits & 7);
      const length = this.take(16);
      if ((this.take(16) ^ 0xffff) !== length) throw new DamagedArchiveError();
      this.storedLeft = length;
      this.mode = 'stored';
      return;
    }
    if (type === 3) throw new DamagedArchiveError();
    if (type === 1) {
      const tables = fixedTables();
      this.literal = tables.literal;
      this.distance = tables.distance;
    } else {
      this.readTables();
    }
    this.mode = 'codes';
  }

  private readTables(): void {
    const literals = this.take(5) + 257;
    const distances = this.take(5) + 1;
    const codes = this.take(4) + 4;
    if (literals > 286 || distances > 30) throw new DamagedArchiveError();
    const lengths = new Uint8Array(320);
    for (let i = 0; i < codes; i += 1) lengths[CODE_LENGTH_ORDER[i]!] = this.take(3);
    const table = buildHuffman(lengths, 0, 19);
    lengths.fill(0);
    let i = 0;
    while (i < literals + distances) {
      const symbol = this.symbol(table);
      if (symbol < 16) {
        lengths[i++] = symbol;
        continue;
      }
      let value = 0;
      let repeat: number;
      if (symbol === 16) {
        if (i === 0) throw new DamagedArchiveError();
        value = lengths[i - 1]!;
        repeat = 3 + this.take(2);
      } else {
        repeat = symbol === 17 ? 3 + this.take(3) : 11 + this.take(7);
      }
      if (i + repeat > literals + distances) throw new DamagedArchiveError();
      while (repeat-- > 0) lengths[i++] = value;
    }
    if (lengths[256] === 0) throw new DamagedArchiveError();
    this.literal = buildHuffman(lengths, 0, literals);
    this.distance = buildHuffman(lengths, literals, distances);
  }

  private copyStored(limit: number): void {
    // Whole bytes still held from the header come first.
    while (this.storedLeft > 0 && this.bits >= 8 && this.end < limit) {
      this.out[this.end++] = this.take(8);
      this.storedLeft -= 1;
    }
    while (this.storedLeft > 0 && this.end < limit) {
      if (this.at >= this.input.length) {
        this.out[this.end++] = this.byte();
        this.storedLeft -= 1;
        continue;
      }
      const size = Math.min(this.storedLeft, limit - this.end, this.input.length - this.at);
      this.out.set(this.input.subarray(this.at, this.at + size), this.end);
      this.at += size;
      this.end += size;
      this.storedLeft -= size;
    }
    if (this.storedLeft === 0) this.mode = 'head';
  }

  private decode(limit: number): void {
    const out = this.out;
    const literal = this.literal!;
    const distance = this.distance!;
    let end = this.end;
    while (end < limit) {
      const symbol = this.symbol(literal);
      if (symbol < 256) {
        out[end++] = symbol;
        continue;
      }
      if (symbol === 256) {
        this.mode = 'head';
        break;
      }
      const lengthCode = symbol - 257;
      if (lengthCode >= 29) throw new DamagedArchiveError();
      const length = LENGTH_BASE[lengthCode]! + this.take(LENGTH_EXTRA[lengthCode]!);
      const distanceCode = this.symbol(distance);
      if (distanceCode >= 30) throw new DamagedArchiveError();
      const back = DISTANCE_BASE[distanceCode]! + this.take(DISTANCE_EXTRA[distanceCode]!);
      if (back > end) throw new DamagedArchiveError();
      for (let i = 0; i < length; i += 1) {
        out[end] = out[end - back]!;
        end += 1;
      }
    }
    this.end = end;
  }
}

/** Everything at once, for something small (a manifest, a chapter). Stops at `maxBytes`. */
export function inflateAll(data: Uint8Array, maxBytes: number): Uint8Array {
  let given = false;
  const inflater = new Inflater(() => {
    if (given) return new Uint8Array(0);
    given = true;
    return data;
  });
  const parts: Uint8Array[] = [];
  let total = 0;
  for (let part = inflater.next(); part; part = inflater.next()) {
    total += part.length;
    if (total > maxBytes) throw new DamagedArchiveError('too large');
    parts.push(part);
  }
  return joinBytes(parts, total);
}

export function joinBytes(parts: readonly Uint8Array[], total = parts.reduce((sum, part) => sum + part.length, 0)): Uint8Array {
  const all = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
