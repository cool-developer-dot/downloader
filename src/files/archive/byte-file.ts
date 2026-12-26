/** What the archive code needs of a file: expo-file-system's `FileHandle` is one, and so is a test's array. */
export type ByteSource = { size: number; read: (offset: number, length: number) => Uint8Array };
export type ByteSink = { write: (bytes: Uint8Array) => void };

/** Lets a long job show progress, wait while paused, and stop (it throws). */
export type Checkpoint = (doneBytes: number) => Promise<void>;

export const PIECE = 256 * 1024;

export function u16(bytes: Uint8Array, at: number): number {
  return bytes[at]! | (bytes[at + 1]! << 8);
}

export function u32(bytes: Uint8Array, at: number): number {
  return (bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24)) >>> 0;
}

/** A path inside an archive made safe: no drive, no leading slash, no "..", no characters a file name can't have. */
export function safeEntryPath(name: string): string {
  return name
    .replace(/\\/g, '/')
    .replace(/^[A-Za-z]:/, '')
    .split('/')
    .map((part) => part.replace(/[\u0000-\u001f:*?"<>|]/g, '_').trim())
    .filter((part) => part !== '' && part !== '.' && part !== '..')
    .join('/');
}
