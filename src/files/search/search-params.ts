/**
 * Files F9: the search opened with filters already set, from a link (`/files/search?types=archive,apk&sort=size`) — the
 * Storage page's rows and FILTERS chips. Pure. Unknown values are ignored, so a bad link opens a plain search.
 */

import { isFileType } from '@/files/ui/file-types';
import type { FileType } from '@/files/api';

import { DATE_RANGES, normalizeExtension, OLD_MONTHS, SEARCH_SORTS, SIZE_BUCKETS, type DateRange, type OldMonths, type SearchFilters, type SearchSort, type SizeBucket } from './files-search';

const MB = 1024 * 1024;

type Params = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export function searchStateFromParams(params: Params): { filters: SearchFilters; sort: SearchSort | null } {
  const filters: SearchFilters = {};
  const types = first(params.types)
    .split(',')
    .map((type) => type.trim())
    .filter((type): type is FileType => isFileType(type));
  if (types.length > 0) filters.types = [...new Set(types)];
  const minMb = Number(first(params.minMb));
  if (Number.isFinite(minMb) && minMb > 0) filters.minBytes = minMb * MB;
  const old = Number(first(params.old));
  if ((OLD_MONTHS as readonly number[]).includes(old)) filters.oldMonths = old as OldMonths;
  const size = first(params.size);
  if ((SIZE_BUCKETS as readonly string[]).includes(size)) filters.size = size as SizeBucket;
  const date = first(params.date);
  const range = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(date);
  if ((DATE_RANGES as readonly string[]).includes(date)) filters.date = date as DateRange;
  else if (range) filters.date = { from: `${range[1]}T00:00:00`, to: `${range[2]}T00:00:00` };
  const extension = normalizeExtension(first(params.ext));
  if (extension) filters.extension = extension;
  if (first(params.recent) === '1') filters.recent = true;
  const color = first(params.color);
  if (color) filters.tagColor = color;
  const sort = first(params.sort);
  return { filters, sort: (SEARCH_SORTS as readonly string[]).includes(sort) ? (sort as SearchSort) : null };
}

/**
 * The rest of a link: what is typed, the folder it looks in (#817), inside the files too (#814), as a pattern (#813;
 * null: as it was last), the sheet to open.
 */
export function searchOptionsFromParams(params: Params): { query: string; folder: string | null; content: boolean; regex: boolean | null; open: string | null } {
  const regex = first(params.regex);
  return { query: first(params.q), folder: first(params.folder) || null, content: first(params.content) === '1', regex: regex ? regex === '1' : null, open: first(params.open) || null };
}

/** The link that opens a search again (#816 Saved search); the two functions above read it back. */
export function searchParamsOf(search: { filters: SearchFilters; sort: SearchSort; folder: string | null; content: boolean; regex: boolean }): Record<string, string> {
  const { filters, sort, folder, content, regex } = search;
  const { date } = filters;
  const all: Record<string, string | null | undefined> = {
    types: filters.types?.join(','),
    minMb: filters.minBytes ? String(filters.minBytes / MB) : null,
    old: filters.oldMonths ? String(filters.oldMonths) : null,
    size: filters.size,
    date: date && typeof date === 'object' ? `${date.from.slice(0, 10)}_${date.to.slice(0, 10)}` : date,
    ext: filters.extension,
    recent: filters.recent ? '1' : null,
    color: filters.tagColor,
    sort: sort === 'best' ? null : sort,
    folder,
    content: content ? '1' : null,
    regex: regex ? '1' : '0',
  };
  return Object.fromEntries(Object.entries(all).filter((entry): entry is [string, string] => Boolean(entry[1])));
}
