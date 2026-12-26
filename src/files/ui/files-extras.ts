/** The Files screens' other choices (placement guide, screens 26–29 and 56–59), beside `files-view-settings.ts`. */
import { ZIP_LEVELS, type ZipLevel } from '@/files/archive/zip-write';
import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';

/** The top level of VidoraX's folders, where a folder id is expected. */
export const ROOT_FOLDER = 'root';

export const DATE_FORMATS = ['auto', 'short', 'long', 'iso'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];
export const CONFLICT_CHOICES = ['ask', 'keep-both', 'replace', 'skip'] as const;
export type ConflictChoice = (typeof CONFLICT_CHOICES)[number];
export const DETAIL_COLUMNS = ['size', 'date', 'type'] as const;
export type DetailColumn = (typeof DETAIL_COLUMNS)[number];
export type FolderLook = { viewMode: 'list' | 'grid'; sortKey: string; sortDirection: 'asc' | 'desc' };
export type SavedSearch = { name: string; query: string; params: Record<string, string> };

export const FILES_EXTRAS_DEFAULTS = {
  /** #745: the overview (types and free space) on the Files tab. */
  overview: true,
  batteryInfo: false,
  breadcrumbs: true,
  swipe: true,
  dragMove: false,
  plusButton: true,
  homeFolder: '' as string,
  perFolderLook: false,
  folderLooks: {} as Record<string, FolderLook>,
  columns: ['size', 'date'] as DetailColumn[],
  folderSize: true,
  itemCount: true,
  dateFormat: 'auto' as DateFormat,
  apkIcons: true,
  quickShareBar: true,
  /** Folder ids: the open tabs, the last folders, the starred ones and the user's own places. */
  tabs: [] as string[],
  recentFolders: [] as string[],
  starred: [] as string[],
  sidebar: [] as string[],
  conflict: 'ask' as ConflictChoice,
  keepDates: true,
  numbering: true,
  /** #947: the kinds of file another app opens (`AssociationKind`). */
  openElsewhere: [] as string[],
  readOnly: false,
  hideHistory: false,
  /** #982 Guest mode of Files: look, don't change. `guestKept` is what the owner had before. */
  guest: false,
  guestKept: [] as string[],
  askSensitive: false,
  zipLevel: 'fast' as ZipLevel,
  deleteAfterExtract: false,
  recursive: true,
  regex: false,
  fastIndex: true,
  searches: [] as string[],
  savedSearches: [] as SavedSearch[],
  scheduledClean: false,
  lastClean: 0,
};
export type FilesExtras = typeof FILES_EXTRAS_DEFAULTS;

const strings = (value: unknown[], max: number) => [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && entry !== ''))].slice(0, max);
const LIST_LIMIT: Partial<Record<keyof FilesExtras, number>> = { tabs: 8, recentFolders: 30, starred: 100, sidebar: 30, searches: 20, openElsewhere: 5, guestKept: 2 };

/** Every value of its own kind; anything else is the default. */
export function normalizeFilesExtras(value: unknown): FilesExtras {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(FILES_EXTRAS_DEFAULTS)) {
    const given = raw[key];
    const limit = LIST_LIMIT[key as keyof FilesExtras];
    if (limit) next[key] = Array.isArray(given) ? strings(given, limit) : fallback;
    else next[key] = typeof given === typeof fallback && given !== null && Array.isArray(given) === Array.isArray(fallback) ? given : fallback;
  }
  const extras = next as FilesExtras;
  const oneOf = <T extends string>(choice: T, choices: readonly T[], fallback: T) => (choices.includes(choice) ? choice : fallback);
  extras.dateFormat = oneOf(extras.dateFormat, DATE_FORMATS, 'auto');
  extras.conflict = oneOf(extras.conflict, CONFLICT_CHOICES, 'ask');
  extras.zipLevel = oneOf(extras.zipLevel, ZIP_LEVELS, 'fast');
  extras.columns = DETAIL_COLUMNS.filter((column) => extras.columns.includes(column));
  extras.savedSearches = extras.savedSearches
    .filter((search) => typeof search?.name === 'string' && typeof search.query === 'string' && search.params !== null && typeof search.params === 'object')
    .slice(0, 30);
  extras.folderLooks = Object.fromEntries(
    Object.entries(extras.folderLooks).filter(([, look]) => (look?.viewMode === 'list' || look?.viewMode === 'grid') && typeof look.sortKey === 'string' && (look.sortDirection === 'asc' || look.sortDirection === 'desc')),
  );
  return extras;
}

function read(): FilesExtras {
  try {
    return normalizeFilesExtras(mmkvGetObject(mmkvKeys.filesExtras));
  } catch {
    return { ...FILES_EXTRAS_DEFAULTS };
  }
}

const useStore = createStore<FilesExtras>()(() => read());

export const filesExtras = (): FilesExtras => useStore.getState();
export const useFilesExtra = <K extends keyof FilesExtras>(key: K): FilesExtras[K] => useStore((state) => state[key]);

export function setFilesExtras(change: Partial<FilesExtras>): void {
  const current = useStore.getState();
  const next = normalizeFilesExtras({ ...current, ...change });
  // A guest can't switch these off again.
  if (current.guest && next.guest) Object.assign(next, { readOnly: true, hideHistory: true });
  mmkvSetObject(mmkvKeys.filesExtras, next);
  useStore.setState(next);
}

/** #982: a guest changes nothing, leaves no history and can't open Private; the owner's own choices come back after. */
export function setFilesGuest(on: boolean): void {
  const { guest, guestKept, readOnly, hideHistory } = useStore.getState();
  if (guest === on) return;
  if (on) setFilesExtras({ guest: true, guestKept: [readOnly ? 'readOnly' : '', hideHistory ? 'hideHistory' : ''], readOnly: true, hideHistory: true });
  else setFilesExtras({ guest: false, guestKept: [], readOnly: guestKept.includes('readOnly'), hideHistory: guestKept.includes('hideHistory') });
}

/** After a restore wrote the key: read it again. */
export const reloadFilesExtras = () => useStore.setState(read());

/** Puts an id first in a list (newest first), once. */
export const withFirst = (list: readonly string[], id: string): string[] => [id, ...list.filter((other) => other !== id)];
export const toggled = (list: readonly string[], id: string): string[] => (list.includes(id) ? list.filter((other) => other !== id) : [...list, id]);
