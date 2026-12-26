/**
 * The classic ZIP password protection ("ZipCrypto"), which every unzip program opens. It keeps a file from being opened
 * by accident or by a curious person; it is not strong encryption, and the screens say so (Private folder is). Pure.
 */
import { CRC_TABLE } from './crc32';

export const ZIP_CRYPTO_HEADER = 12;

export class ZipCrypto {
  private a = 0x12345678;
  private b = 0x23456789;
  private c = 0x34567890;

  constructor(password: string) {
    for (const byte of utf8Bytes(password)) this.update(byte);
  }

  private update(plain: number): void {
    this.a = CRC_TABLE[(this.a ^ plain) & 255]! ^ (this.a >>> 8);
    this.b = (Math.imul(this.b + (this.a & 255), 134775813) + 1) | 0;
    this.c = CRC_TABLE[(this.c ^ (this.b >>> 24)) & 255]! ^ (this.c >>> 8);
  }

  private key(): number {
    const t = (this.c | 2) & 0xffff;
    return (Math.imul(t, t ^ 1) >>> 8) & 255;
  }

  /** In place. */
  decrypt(data: Uint8Array): Uint8Array {
    for (let i = 0; i < data.length; i += 1) {
      const plain = data[i]! ^ this.key();
      this.update(plain);
      data[i] = plain;
    }
    return data;
  }

  /** In place. */
  encrypt(data: Uint8Array): Uint8Array {
    for (let i = 0; i < data.length; i += 1) {
      const plain = data[i]!;
      data[i] = plain ^ this.key();
      this.update(plain);
    }
    return data;
  }
}

export function utf8Bytes(text: string): Uint8Array {
  const encoded = unescape(encodeURIComponent(text));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) bytes[i] = encoded.charCodeAt(i);
  return bytes;
}

/** UTF-8, or Latin-1 when the bytes are not UTF-8 (old ZIP and TAR names). */
export function textOf(bytes: Uint8Array): string {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 4096) raw += String.fromCharCode(...bytes.subarray(i, i + 4096));
  try {
    return decodeURIComponent(escape(raw));
  } catch {
    return raw;
  }
}
