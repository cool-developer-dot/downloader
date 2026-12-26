/**
 * Card speed test (#969) and Fake capacity check (#970). Both write their own files into a folder the user picks,
 * read them back and delete them; nothing that was there is touched.
 */
import { Directory, Paths, type File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';

import { readingFile, writingFile } from '@/files/ops/bytes';
import { addJob } from '@/files/ops/jobs';

import { BLOCK, isBlock, stampBlock } from './card-pattern';

const SPEED_BLOCKS = 64;
/** Cards are often FAT32: no file over 4 GB. */
const FILE_BLOCKS = 1024;

const randomBlock = () => {
  const base = new Uint8Array(BLOCK);
  // getRandomBytes gives at most 1024 at a time.
  for (let at = 0; at < BLOCK; at += 1024) base.set(Crypto.getRandomBytes(1024), at);
  return base;
};
const newFile = (folder: Directory, index: number): File => folder.createFile(`vidorax-check-${Date.now().toString(36)}-${index}.bin`, 'application/octet-stream');
const drop = (files: readonly File[]) => {
  for (const file of files) {
    try {
      file.delete();
    } catch {
      // The card was taken out: nothing left to delete.
    }
  }
};

export type SpeedResult = { write: number; read: number };

/** Bytes a second, writing and then reading 64 MB. `treeUri` null: VidoraX's own storage. */
export function testSpeed(title: string, treeUri: string | null): Promise<SpeedResult> {
  return addJob('check', title, SPEED_BLOCKS * 2 * BLOCK, async (step) => {
    const file = newFile(treeUri ? new Directory(treeUri) : new Directory(Paths.cache), 0);
    try {
      const base = randomBlock();
      let spent = 0;
      const timed = <T,>(work: () => T): T => {
        const from = performance.now();
        const result = work();
        spent += performance.now() - from;
        return result;
      };
      await writingFile(file, async (sink) => {
        for (let block = 0; block < SPEED_BLOCKS; block += 1) {
          const bytes = stampBlock(base, block);
          timed(() => sink.write(bytes));
          await step((block + 1) * BLOCK);
        }
      });
      const write = (SPEED_BLOCKS * BLOCK * 1000) / Math.max(1, spent);
      spent = 0;
      await readingFile(file, async (source) => {
        for (let block = 0; block < SPEED_BLOCKS; block += 1) {
          timed(() => source.read(block * BLOCK, BLOCK));
          await step((SPEED_BLOCKS + block + 1) * BLOCK);
        }
      });
      return { write, read: (SPEED_BLOCKS * BLOCK * 1000) / Math.max(1, spent) };
    } finally {
      drop([file]);
    }
  });
}

export type CapacityResult = { written: number; good: number; full: boolean };

/** Writes up to `bytes` (or until the card is full), then reads all of it back. `good` counts what came back right. */
export function testCapacity(title: string, treeUri: string, bytes: number): Promise<CapacityResult> {
  const wanted = Math.ceil(bytes / BLOCK);
  return addJob('check', title, wanted * 2 * BLOCK, async (step) => {
    const folder = new Directory(treeUri);
    const base = randomBlock();
    const files: File[] = [];
    let written = 0;
    let full = false;
    try {
      while (written < wanted && !full) {
        const before = written;
        const file = newFile(folder, files.length);
        files.push(file);
        await writingFile(file, async (sink) => {
          while (written < wanted && written - before < FILE_BLOCKS) {
            try {
              sink.write(stampBlock(base, written));
            } catch {
              full = true;
              return;
            }
            written += 1;
            await step(written * BLOCK);
          }
        }).catch((error: unknown) => {
          // Closing a file on a full card fails too; a stopped job goes on up.
          if (!full) throw error;
        });
      }
      let good = 0;
      for (const [index, file] of files.entries()) {
        const first = index * FILE_BLOCKS;
        await readingFile(file, async (source) => {
          for (let block = first; block < Math.min(written, first + FILE_BLOCKS); block += 1) {
            if (isBlock(source.read((block - first) * BLOCK, BLOCK), base, block)) good += 1;
            await step((wanted + block + 1) * BLOCK);
          }
        });
      }
      return { written: written * BLOCK, good: good * BLOCK, full };
    } finally {
      drop(files);
    }
  });
}
