/**
 * Raw DEFLATE compression (RFC 1951) with the format's fixed codes, one self-contained piece at a time: enough for the
 * ZIP files VidoraX makes, and any unzip program reads it. `effort` is how many earlier places are tried for a match.
 * Pure.
 */

const HASH_BITS = 15;
const HASH_SIZE = 1 << HASH_BITS;
const WINDOW = 32768;
const MIN_MATCH = 3;
const MAX_MATCH = 258;

const LENGTH_CODE = new Uint8Array(259);
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
for (let code = 0; code < 29; code += 1) {
  const until = code < 28 ? LENGTH_BASE[code + 1]! : 259;
  for (let length = LENGTH_BASE[code]!; length < until; length += 1) LENGTH_CODE[length] = code;
}
LENGTH_CODE[258] = 28;

function reverse(value: number, bits: number): number {
  let result = 0;
  for (let i = 0; i < bits; i += 1) {
    result = (result << 1) | (value & 1);
    value >>= 1;
  }
  return result;
}

const LITERAL_CODE = new Uint16Array(288);
const LITERAL_BITS = new Uint8Array(288);
for (let i = 0; i < 288; i += 1) {
  const [code, bits] = i < 144 ? [0x30 + i, 8] : i < 256 ? [0x190 + i - 144, 9] : i < 280 ? [i - 256, 7] : [0xc0 + i - 280, 8];
  LITERAL_CODE[i] = reverse(code!, bits!);
  LITERAL_BITS[i] = bits!;
}
const DISTANCE_CODE = new Uint8Array(30).map((_, i) => reverse(i, 5));

class BitWriter {
  private bytes: Uint8Array;
  private size = 0;
  private hold = 0;
  private bits = 0;

  constructor(expected: number) {
    this.bytes = new Uint8Array(expected);
  }

  put(value: number, count: number): void {
    this.hold |= value << this.bits;
    this.bits += count;
    while (this.bits >= 8) {
      this.byte(this.hold & 255);
      this.hold >>>= 8;
      this.bits -= 8;
    }
  }

  align(): void {
    if (this.bits > 0) {
      this.byte(this.hold & 255);
      this.hold = 0;
      this.bits = 0;
    }
  }

  byte(value: number): void {
    if (this.size === this.bytes.length) {
      const larger = new Uint8Array(this.bytes.length * 2 + 64);
      larger.set(this.bytes);
      this.bytes = larger;
    }
    this.bytes[this.size++] = value;
  }

  done(): Uint8Array {
    return this.bytes.slice(0, this.size);
  }
}

/** One piece of a DEFLATE stream, ending on a whole byte. Pieces put one after another are one stream. */
export function deflatePiece(data: Uint8Array, last: boolean, effort: number): Uint8Array {
  const out = new BitWriter((data.length >> 1) + 64);
  out.put(last ? 1 : 0, 1);
  out.put(1, 2);
  const head = new Int32Array(HASH_SIZE).fill(-1);
  const previous = new Int32Array(data.length);
  const lastHashed = data.length - MIN_MATCH;
  const hashAt = (i: number) => ((data[i]! << 10) ^ (data[i + 1]! << 5) ^ data[i + 2]!) & (HASH_SIZE - 1);
  const remember = (i: number) => {
    const hash = hashAt(i);
    previous[i] = head[hash]!;
    head[hash] = i;
  };
  let i = 0;
  while (i < data.length) {
    let best = 0;
    let back = 0;
    if (i <= lastHashed) {
      let candidate = head[hashAt(i)]!;
      const most = Math.min(MAX_MATCH, data.length - i);
      for (let tries = effort; candidate >= 0 && i - candidate <= WINDOW && tries > 0; tries -= 1) {
        if (data[candidate + best] === data[i + best]) {
          let length = 0;
          while (length < most && data[candidate + length] === data[i + length]) length += 1;
          if (length > best) {
            best = length;
            back = i - candidate;
            if (length === most) break;
          }
        }
        candidate = previous[candidate]!;
      }
    }
    if (best >= MIN_MATCH) {
      writeMatch(out, best, back);
      const until = i + best;
      for (; i < until; i += 1) if (i <= lastHashed) remember(i);
    } else {
      const literal = data[i]!;
      out.put(LITERAL_CODE[literal]!, LITERAL_BITS[literal]!);
      if (i <= lastHashed) remember(i);
      i += 1;
    }
  }
  out.put(LITERAL_CODE[256]!, LITERAL_BITS[256]!);
  if (!last) {
    // An empty stored block brings the stream to a whole byte.
    out.put(0, 3);
    out.align();
    for (const value of [0, 0, 255, 255]) out.byte(value);
  }
  out.align();
  return out.done();
}

function writeMatch(out: BitWriter, length: number, back: number): void {
  const lengthCode = LENGTH_CODE[length]!;
  out.put(LITERAL_CODE[257 + lengthCode]!, LITERAL_BITS[257 + lengthCode]!);
  if (LENGTH_EXTRA[lengthCode]) out.put(length - LENGTH_BASE[lengthCode]!, LENGTH_EXTRA[lengthCode]!);
  const distance = back - 1;
  if (distance < 4) {
    out.put(DISTANCE_CODE[distance]!, 5);
    return;
  }
  const extra = 30 - Math.clz32(distance);
  const code = 2 * extra + 2 + ((distance >> extra) & 1);
  out.put(DISTANCE_CODE[code]!, 5);
  out.put(distance & ((1 << extra) - 1), extra);
}
