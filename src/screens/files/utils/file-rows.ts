/**
 * Files F1 · #779 File type icons: what a file row and a folder row show — the type's icon, "size · date" — and the
 * order of a folder's rows (F2's settings: sort, direction, folders first). Pure.
 */

import type { DsIconName } from '@/design/DsIcon';
import { fileExtension, type FileType } from '@/files/ui/file-types';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import type { DateFormat, DetailColumn } from '@/files/ui/files-extras';
import type { FileEntry, FolderEntry, FolderStats } from '@/files/ui/files-index';
import type { FilesSortDirection, FilesSortKey } from '@/files/ui/files-view-settings';
import { sortFileRows, type SortFields } from '@/files/ui/sort-files';
import type { InterpolationParams, TranslationKey } from '@/localization/types';

/** One icon per file type; an unknown type gets the plain file. */
export const FILE_TYPE_ICONS: Readonly<Record<FileType, DsIconName>> = {
  video: 'film',
  audio: 'music',
  image: 'image',
  doc: 'file-text',
  archive: 'file-archive',
  apk: 'package',
  other: 'file',
};

export function fileTypeIcon(type: FileType | null | undefined): DsIconName {
  return (type && FILE_TYPE_ICONS[type]) || 'file';
}

/** "1.5 MB" (1024-based, like the rest of the app); null when unknown. */
export function formatFileBytes(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const DATE_STYLES: Record<Exclude<DateFormat, 'iso'>, Intl.DateTimeFormatOptions> = {
  auto: { month: 'short', day: 'numeric', year: 'numeric' },
  short: { day: '2-digit', month: '2-digit', year: '2-digit' },
  long: { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' },
};

/** "Nov 25, 2026" in the app's language, or another #773 format; null for a missing or broken date. */
export function formatFileDate(iso: string | null | undefined, locale: string, format: DateFormat = 'auto'): string | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  if (format === 'iso') {
    const two = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  }
  try {
    return new Intl.DateTimeFormat(locale, DATE_STYLES[format]).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * A file row's second line, "size · date" (or the #769 columns), with whatever of them is known. A file no tile takes (a font, a 3D
 * model, a program: formats guide, "Other files") also names its format, "TTF · 140 B · Dec 10, 2026", since neither
 * its tile nor its icon says what it is.
 */
export function fileMetaLine(
  file: Pick<FileEntry, 'fileSize' | 'downloadedAt'> & Partial<Pick<FileEntry, 'fileType' | 'fileName'>>,
  locale: string,
  look: { columns?: readonly DetailColumn[]; dateFormat?: DateFormat } = {},
): string {
  const { columns = ['size', 'date'], dateFormat } = look;
  const bytes = fileBytes(file);
  const size = columns.includes('size') && bytes > 0 ? formatFileBytes(bytes) : null;
  const format = file.fileType === 'other' || columns.includes('type') ? fileExtension(file.fileName).toUpperCase() || null : null;
  return [format, size, columns.includes('date') ? formatFileDate(file.downloadedAt, locale, dateFormat) : null].filter((part): part is string => Boolean(part)).join(' · ');
}

type Translate = (key: TranslationKey, params?: InterpolationParams) => string;

/** "1 item" / "{n} items" (a folder's files and subfolders). */
export function itemCountText(count: number, t: Translate): string {
  return count === 1 ? t('fileManager.itemsOne') : t('fileManager.itemsOther', { count });
}

/** "1 file" / "{n} files". */
export function fileCountText(count: number, t: Translate): string {
  return count === 1 ? t('fileManager.filesOne') : t('fileManager.filesOther', { count });
}

/** A folder row's second line, "{n} items · {size}" (no size while it is empty); '' until its stats are known. */
export function folderMetaLine(stats: FolderStats | null | undefined, t: Translate, show: { count?: boolean; size?: boolean } = {}): string {
  if (!stats) {
    return '';
  }
  const size = show.size !== false && stats.totalBytes > 0 ? formatFileBytes(stats.totalBytes) : null;
  return [show.count === false ? null : itemCountText(stats.itemCount, t), size].filter((part): part is string => Boolean(part)).join(' · ');
}

export type FolderListEntry =
  | { kind: 'folder'; key: string; folder: FolderEntry }
  | { kind: 'file'; key: string; file: FileEntry };

export function folderEntryOf(folder: FolderEntry): FolderListEntry {
  return { kind: 'folder', key: `folder:${folder.id}`, folder };
}

export function fileEntryOf(file: FileEntry): FolderListEntry {
  return { kind: 'file', key: `file:${file.id}`, file };
}

/** What a row is sorted by (a folder's size is everything in it, when known). */
function sortFieldsOf(row: FolderListEntry, folderSizes: Readonly<Record<string, number>> | undefined): SortFields {
  return row.kind === 'folder'
    ? { isFolder: true, name: row.folder.name, date: row.folder.createdAt, sizeBytes: folderSizes?.[row.folder.id] ?? 0, type: null }
    : { isFolder: false, name: fileLabel(row.file), date: row.file.downloadedAt, sizeBytes: fileBytes(row.file), type: row.file.fileType };
}

export type FolderListOptions = {
  foldersFirst: boolean;
  /** F2's Sort by (default Name). */
  sortKey?: FilesSortKey;
  /** F2's Ascending / Descending (default ascending). */
  sortDirection?: FilesSortDirection;
  /** Each subfolder's total size, for the Size sort. */
  folderSizes?: Readonly<Record<string, number>>;
};

/**
 * A folder screen's rows in F2's order (Name ascending by default): with `foldersFirst`, the subfolders and then the
 * files; without it, folders and files mixed. Equal values keep their order (stable).
 */
export function folderListEntries(
  folders: readonly FolderEntry[],
  files: readonly FileEntry[],
  options: FolderListOptions,
): FolderListEntry[] {
  const rows = [...folders.map(folderEntryOf), ...files.map(fileEntryOf)];
  return sortFileRows(rows, (row) => sortFieldsOf(row, options.folderSizes), {
    foldersFirst: options.foldersFirst,
    sortKey: options.sortKey ?? 'name',
    sortDirection: options.sortDirection ?? 'asc',
  });
}
