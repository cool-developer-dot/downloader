/** The blocks the card checks write: random bytes with the block's own number stamped every 4 KB. Pure. */
export const BLOCK = 1024 * 1024;
const STAMP_EVERY = 4096;

/** `base` (random, one block long) with the block's number in it. Changes `base` itself. */
export function stampBlock(base: Uint8Array, block: number): Uint8Array {
  for (let at = 0; at < base.length; at += STAMP_EVERY) {
    base[at] = block & 0xff;
    base[at + 1] = (block >>> 8) & 0xff;
    base[at + 2] = (block >>> 16) & 0xff;
    base[at + 3] = (at / STAMP_EVERY) & 0xff;
  }
  return base;
}

/** Whether `read` is that block again: every stamp, and one byte in 61 of the rest. */
export function isBlock(read: Uint8Array, base: Uint8Array, block: number): boolean {
  if (read.length !== base.length) return false;
  const wanted = stampBlock(base, block);
  for (let at = 0; at < read.length; at += STAMP_EVERY) {
    if (read[at] !== wanted[at] || read[at + 1] !== wanted[at + 1] || read[at + 2] !== wanted[at + 2] || read[at + 3] !== wanted[at + 3]) return false;
  }
  for (let at = 0; at < read.length; at += 61) if (read[at] !== wanted[at]) return false;
  return true;
}
