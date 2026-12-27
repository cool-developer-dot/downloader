/**
 * Listing Android's downloads opens every file to see that it is still there: seconds, with a few hundred of them. The
 * last listing is therefore kept and answered at once, while a new one is read behind it; `changed` tells the lists
 * when that one differs. Asking again while it is being read does not start another. Pure.
 */
export function createKeptRows<T>(options: {
  read: () => Promise<T[]>;
  saved: { get: () => T[] | null; set: (rows: T[]) => void };
  changed: () => void;
  /** How long a listing counts as current. */
  freshMs?: number;
  now?: () => number;
}) {
  const { read, saved, changed, freshMs = 1500, now = Date.now } = options;
  let rows: T[] | null = null;
  let readAt = -Infinity;
  let reading: Promise<T[]> | null = null;
  // A delete during a read: what that read brings may still have the deleted rows.
  let edits = 0;

  const refresh = (): Promise<T[]> => {
    reading ??= (async () => {
      const editsBefore = edits;
      try {
        const next = await read();
        if (editsBefore !== edits) return rows ?? next;
        const differs = rows !== null && JSON.stringify(rows) !== JSON.stringify(next);
        if (rows === null || differs) saved.set(next);
        rows = next;
        readAt = now();
        if (differs) changed();
        return next;
      } finally {
        reading = null;
      }
    })();
    return reading;
  };

  return {
    /** What is known now, without reading. */
    current: (): T[] => rows ?? [],
    async load(): Promise<T[]> {
      rows ??= saved.get();
      if (rows === null) return refresh();
      if (now() - readAt > freshMs) refresh().catch(() => undefined);
      return rows;
    },
    /** Rows deleted here leave at once. */
    keep(filter: (row: T) => boolean): void {
      edits += 1;
      rows = (rows ?? []).filter(filter);
      saved.set(rows);
    },
  };
}
