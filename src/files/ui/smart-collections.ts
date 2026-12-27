/** #942 Smart collections: lists that fill themselves by a rule. Pure. */
import { fileExtension, type FileType } from './file-types';

export const SMART_COLLECTIONS = ['large', 'week', 'unwatched', 'screenshots', 'tagged', 'old'] as const;
export type SmartCollection = (typeof SMART_COLLECTIONS)[number];

export type SmartFile = { id: string; fileName: string; fileType: FileType; downloadedAt: string | null };

const DAY = 24 * 60 * 60 * 1000;
const LARGE = 100 * 1024 * 1024;
const PICTURES = new Set(['png', 'jpg', 'jpeg', 'webp']);

/** Names phones give the pictures of their screen (Samsung, Google, Xiaomi…), in English and Urdu. */
export function isScreenshot(file: Pick<SmartFile, 'fileName'>): boolean {
  return PICTURES.has(fileExtension(file.fileName)) && /screen[\s_-]?shot|screen[\s_-]?capture|اسکرین\s?شاٹ/i.test(file.fileName);
}

/** `watched` comes from watch history: the list's own items don't know it. */
export function inCollection(collection: SmartCollection, file: SmartFile, facts: { bytes: number; tagged: boolean; watched: boolean; now: number }): boolean {
  const at = file.downloadedAt ? Date.parse(file.downloadedAt) : Number.NaN;
  switch (collection) {
    case 'large':
      return facts.bytes >= LARGE;
    case 'week':
      return at >= facts.now - 7 * DAY;
    case 'old':
      return at < facts.now - 180 * DAY;
    case 'unwatched':
      return file.fileType === 'video' && !facts.watched;
    case 'screenshots':
      return isScreenshot(file);
    default:
      return facts.tagged;
  }
}

export const isSmartCollection = (value: string): value is SmartCollection => (SMART_COLLECTIONS as readonly string[]).includes(value);
