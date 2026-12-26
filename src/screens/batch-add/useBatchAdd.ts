import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { addLinkFromBatch, type BatchLinkResult } from '@/browser/media-actions/batch-add.service';
import { pendingNavigationService } from '@/browser/services';
import { classifyIntakeLink } from '@/browser/services/link-intake';
import { useBrowserStore } from '@/browser/stores';
import { batchLinksFromText } from '@/downloads/bulk/batch-text';
import { linkRuleSkip } from '@/downloads/bulk/link-rules';
import { looksLikePlaylistUrl, parsePlaylist } from '@/downloads/bulk/playlist-parse';
import { navigation, routePaths } from '@/navigation';
import { useSettingsStore } from '@/store/settings';

import { batchAddPrefill } from './batch-add-prefill';

const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
const PLAYLIST_TIMEOUT_MS = 10_000;
const MAX_PLAYLISTS_PER_LOAD = 5;

export type BatchRow = {
  url: string;
  /** #347: mirrors given on the link's line (`link | mirror`); none = today's row. */
  mirrors: string[];
  status: 'pending' | 'running' | 'done';
  result: BatchLinkResult | null;
};

/** Outcomes a second run of the list leaves alone. */
const SETTLED: ReadonlySet<string> = new Set(['added', 'duplicate']);

export type PlaylistNotice = { kind: 'loaded'; count: number } | { kind: 'stream' | 'none' | 'failed' } | null;

async function readPlaylist(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PLAYLIST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const text = await response.text();
    return text.length > MAX_PLAYLIST_BYTES ? null : text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Batch Add (#292), with patterns (#485), include/exclude rules (#505) and
 * playlists with a choice of items (#368, #369). Links run one at a time; leaving the screen stops the run (a link
 * already handed to the engine stays queued there).
 */
export function useBatchAdd() {
  // Links the Page Link Grabber (#484) found on a page arrive here; the user still chooses and starts the run.
  const [text, setText] = useState(() => batchAddPrefill.take() ?? '');
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [running, setRunning] = useState(false);
  const [unselected, setUnselected] = useState<ReadonlySet<string>>(() => new Set());
  const [titles, setTitles] = useState<Readonly<Record<string, string>>>({});
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [playlistNotice, setPlaylistNotice] = useState<PlaylistNotice>(null);
  const rules = useSettingsStore((state) => state.linkRules);
  const abortRef = useRef<AbortController | null>(null);
  // Set synchronously: a second tap before the next render must not start a second run.
  const runningRef = useRef(false);

  useEffect(() => () => abortRef.current?.abort(), []);

  const parsed = useMemo(() => batchLinksFromText(text), [text]);
  const ruleSkipped = useMemo(() => parsed.links.filter((url) => linkRuleSkip(url, rules) !== null), [parsed.links, rules]);
  /** Every link the text stands for that the rules let through, chosen or not. */
  const candidates = useMemo(() => parsed.links.filter((url) => linkRuleSkip(url, rules) === null), [parsed.links, rules]);
  const links = useMemo(() => candidates.filter((url) => !unselected.has(url)), [candidates, unselected]);
  const playlistLinks = useMemo(() => parsed.links.filter(looksLikePlaylistUrl), [parsed.links]);

  const toggle = useCallback((url: string) => {
    setUnselected((current) => {
      const next = new Set(current);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }, []);
  const selectAll = useCallback(() => setUnselected(new Set()), []);
  const selectNone = useCallback(() => setUnselected(new Set(candidates)), [candidates]);

  const start = useCallback(async () => {
    if (runningRef.current) {
      return;
    }
    // Running the list again checks what is left: a link already added is not downloaded a second time.
    const settled = rows.filter((row) => row.result && SETTLED.has(row.result.outcome));
    const done = new Set(settled.map((row) => row.url));
    const queue = links.filter((url) => !done.has(url)).map((url) => ({ url, mirrors: parsed.mirrors[url] ?? [] }));
    if (queue.length === 0) {
      return;
    }
    runningRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setRows([...settled, ...queue.map(({ url, mirrors }): BatchRow => ({ url, mirrors, status: 'pending', result: null }))]);
    for (let index = 0; index < queue.length; index += 1) {
      if (controller.signal.aborted) {
        break;
      }
      setRows((current) => current.map((row, i) => (i === settled.length + index ? { ...row, status: 'running' } : row)));
      let result: BatchLinkResult;
      try {
        result = await addLinkFromBatch(queue[index]!.url, controller.signal, {
          rules,
          title: titles[queue[index]!.url] ?? null,
          mirrors: queue[index]!.mirrors,
        });
      } catch {
        result = { url: queue[index]!.url, outcome: 'needs-review', detail: 'ERROR', title: null, downloadId: null };
      }
      // Stop while this link was being checked: it was never decided, so it waits like the links after it.
      if (controller.signal.aborted && result.outcome === 'needs-review') {
        setRows((current) => current.map((row, i) => (i === settled.length + index ? { ...row, status: 'pending', result: null } : row)));
        break;
      }
      setRows((current) => current.map((row, i) => (i === settled.length + index ? { ...row, status: 'done', result } : row)));
    }
    runningRef.current = false;
    setRunning(false);
  }, [links, parsed.mirrors, rows, rules, titles]);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const openInBrowser = useCallback((url: string) => {
    // A History-style open: the page loads in the browser, where detection and the usual checks decide.
    pendingNavigationService.set(url, { targetTabId: useBrowserStore.getState().activeTabId });
    navigation.navigate(routePaths.browser);
  }, []);

  /** #368: each playlist link in the text is replaced by the files it lists (an HLS stream stays one link). */
  const loadPlaylists = useCallback(async () => {
    if (playlistBusy) return;
    setPlaylistBusy(true);
    setPlaylistNotice(null);
    let added = 0;
    let stream = false;
    let failed = false;
    const replacements = new Map<string, string[]>();
    const newTitles: Record<string, string> = {};
    for (const url of playlistLinks.slice(0, MAX_PLAYLISTS_PER_LOAD)) {
      if (classifyIntakeLink(url) !== 'ok') continue;
      const body = await readPlaylist(url);
      if (body === null) {
        failed = true;
        continue;
      }
      const result = parsePlaylist(body, url);
      if (result.kind === 'hls') {
        stream = true;
        continue;
      }
      if (result.kind === 'playlist') {
        replacements.set(url, result.entries.map((entry) => entry.url));
        for (const entry of result.entries) {
          if (entry.title) newTitles[entry.url] = entry.title;
        }
        added += result.entries.length;
      }
    }
    if (replacements.size > 0) {
      setText((current) =>
        current
          .split(/\r?\n/)
          .flatMap((line) => replacements.get(line.trim()) ?? [line])
          .join('\n'),
      );
      setTitles((current) => ({ ...current, ...newTitles }));
    }
    setPlaylistNotice(
      added > 0 ? { kind: 'loaded', count: added } : stream ? { kind: 'stream' } : failed ? { kind: 'failed' } : { kind: 'none' },
    );
    setPlaylistBusy(false);
  }, [playlistBusy, playlistLinks]);

  /** Links of this list still to add: none once every one is downloaded or already there. */
  const remaining = useMemo(() => {
    const done = new Set(rows.filter((row) => row.result && SETTLED.has(row.result.outcome)).map((row) => row.url));
    return links.filter((url) => !done.has(url)).length;
  }, [links, rows]);

  return {
    text,
    setText,
    remaining,
    links,
    candidates,
    truncated: parsed.truncated,
    ruleSkipped,
    unselected,
    toggle,
    selectAll,
    selectNone,
    titles,
    playlistLinks,
    playlistBusy,
    playlistNotice,
    loadPlaylists,
    rows,
    running,
    start,
    stop,
    openInBrowser,
  };
}
