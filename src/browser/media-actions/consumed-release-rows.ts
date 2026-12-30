export type DownloadRowLike = { status?: string | null; errorCode?: string | null } | undefined;

/** Ended with nothing saved. A `DUPLICATE` failure is not one: the video is already in the library. */
function endedWithoutFile(row: DownloadRowLike): boolean {
  return row?.status === 'CANCELLED' || (row?.status === 'FAILED' && row.errorCode !== 'DUPLICATE');
}

/** Ids whose download has just failed or been cancelled (each end is reported once). */
export function newlyEndedWithoutFile(
  next: Readonly<Record<string, DownloadRowLike>>,
  previous: Readonly<Record<string, DownloadRowLike>>,
): string[] {
  return Object.keys(next).filter(
    (id) => next[id] !== previous[id] && endedWithoutFile(next[id]) && !endedWithoutFile(previous[id]),
  );
}
