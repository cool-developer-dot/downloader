/**
 * Files #752 Recent files: what was added in the last 30 days, newest first. Pure.
 */

export const RECENT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function timeOf(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isFinite(at) ? at : null;
}

/** The files added within `days` of `now`, newest first; files with no date are left out. */
export function recentFiles<T extends { downloadedAt: string | null }>(files: readonly T[], now: number, days = RECENT_DAYS): T[] {
  const since = now - days * DAY_MS;
  return files
    .map((file) => ({ file, at: timeOf(file.downloadedAt) }))
    .filter((entry): entry is { file: T; at: number } => entry.at != null && entry.at >= since && entry.at <= now + DAY_MS)
    .sort((a, b) => b.at - a.at)
    .map((entry) => entry.file);
}
