/** The checksum ZIP and gzip files carry. Pure. */
export const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let value = i;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  CRC_TABLE[i] = value >>> 0;
}

/** Goes on from `crc` (0 at the start), so a file is summed piece by piece. */
export function crc32(data: Uint8Array, crc = 0): number {
  let value = ~crc;
  for (let i = 0; i < data.length; i += 1) value = CRC_TABLE[(value ^ data[i]!) & 255]! ^ (value >>> 8);
  return ~value >>> 0;
}
