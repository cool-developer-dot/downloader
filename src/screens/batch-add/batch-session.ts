/**
 * A run of "Add several links" lives outside its screen: a long list takes minutes, and a tap on the Downloads tab (or
 * Back) must not end it. The screen shows the session it finds; one that isn't running is forgotten when the screen
 * closes. Pure: the check of one link is passed in.
 */
import { createStore } from '@/store/shared/create-store';

import type { BatchLinkResult } from '@/browser/media-actions/batch-add.service';

export type BatchRow = {
  url: string;
  /** #347: mirrors given on the link's line (`link | mirror`); none = today's row. */
  mirrors: string[];
  status: 'pending' | 'running' | 'done';
  result: BatchLinkResult | null;
};

export type BatchSessionState = {
  text: string;
  rows: BatchRow[];
  running: boolean;
  unselected: ReadonlySet<string>;
  titles: Readonly<Record<string, string>>;
};

/** Outcomes a second run of the list leaves alone. */
const SETTLED: ReadonlySet<string> = new Set(['added', 'duplicate']);
export const settledRows = (rows: readonly BatchRow[]): BatchRow[] => rows.filter((row) => row.result && SETTLED.has(row.result.outcome));

export type CheckLink = (link: { url: string; mirrors: string[] }, signal: AbortSignal) => Promise<BatchLinkResult>;

const empty = (text = ''): BatchSessionState => ({ text, rows: [], running: false, unselected: new Set(), titles: {} });

export function createBatchSession() {
  const store = createStore<BatchSessionState>()(() => empty());
  let screens = 0;
  let controller: AbortController | null = null;

  return {
    store,
    /** A screen opens. New links replace the last list; during a run they join it and wait for "Check the rest". */
    open(links: string | null): void {
      screens += 1;
      if (links === null) return;
      const { running, text } = store.getState();
      store.setState(running ? { text: `${text.trimEnd()}\n${links}` } : empty(links));
    },
    /** A screen closes: a run goes on, anything else is forgotten. */
    close(): void {
      screens -= 1;
      if (screens === 0 && !store.getState().running) store.setState(empty());
    },
    stop(): void {
      controller?.abort();
    },
    /** Checks the links one at a time. Those already added keep their row and are not downloaded a second time. */
    async start(links: readonly { url: string; mirrors: string[] }[], check: CheckLink): Promise<void> {
      if (store.getState().running) return;
      const settled = settledRows(store.getState().rows);
      const done = new Set(settled.map((row) => row.url));
      const queue = links.filter(({ url }) => !done.has(url));
      if (queue.length === 0) return;
      const { signal } = (controller = new AbortController());
      store.setState({ running: true, rows: [...settled, ...queue.map(({ url, mirrors }): BatchRow => ({ url, mirrors, status: 'pending', result: null }))] });
      const patch = (index: number, change: Partial<BatchRow>) =>
        store.setState(({ rows }) => ({ rows: rows.map((row, i) => (i === settled.length + index ? { ...row, ...change } : row)) }));
      for (const [index, link] of queue.entries()) {
        if (signal.aborted) break;
        patch(index, { status: 'running' });
        const result = await check(link, signal).catch(
          (): BatchLinkResult => ({ url: link.url, outcome: 'needs-review', detail: 'ERROR', title: null, downloadId: null }),
        );
        // Stop while this link was being checked: it was never decided, so it waits like the links after it.
        if (signal.aborted && result.outcome === 'needs-review') {
          patch(index, { status: 'pending', result: null });
          break;
        }
        patch(index, { status: 'done', result });
      }
      store.setState({ running: false });
    },
  };
}

export type BatchSession = ReturnType<typeof createBatchSession>;

/** Add several links and the playlist screen each keep their own list. */
export const batchSessions = { links: createBatchSession(), playlist: createBatchSession() };
