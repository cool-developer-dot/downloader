import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';

import { addLinkFromBatch } from '@/browser/media-actions/batch-add.service';
import { pendingNavigationService } from '@/browser/services';
import { classifyIntakeLink } from '@/browser/services/link-intake';
import { useBrowserStore } from '@/browser/stores';
import { batchLinksFromText } from '@/downloads/bulk/batch-text';
import { linkRuleSkip } from '@/downloads/bulk/link-rules';
import { looksLikePlaylistUrl, parsePlaylist } from '@/downloads/bulk/playlist-parse';
import { navigation, routePaths } from '@/navigation';
import { useSettingsStore } from '@/store/settings';

import { batchAddPrefill } from './batch-add-prefill';
import { batchSessions, settledRows } from './batch-session';

const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
const PLAYLIST_TIMEOUT_MS = 10_000;
const MAX_PLAYLISTS_PER_LOAD = 5;

export type { BatchRow } from './batch-session';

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
 * playlists with a choice of items (#368, #369). Links run one at a time, in a session that outlives the screen.
 */
export function useBatchAdd(kind: keyof typeof batchSessions = 'links') {
  const session = batchSessions[kind];
  // Links the Page Link Grabber (#484) found on a page arrive here; the user still chooses and starts the run.
  useState(() => session.open(batchAddPrefill.take()));
  useEffect(() => session.close, [session]);
  const { text, rows, running, unselected, titles } = useStore(session.store);
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [playlistNotice, setPlaylistNotice] = useState<PlaylistNotice>(null);
  const rules = useSettingsStore((state) => state.linkRules);

  const parsed = useMemo(() => batchLinksFromText(text), [text]);
  const ruleSkipped = useMemo(() => parsed.links.filter((url) => linkRuleSkip(url, rules) !== null), [parsed.links, rules]);
  /** Every link the text stands for that the rules let through, chosen or not. */
  const candidates = useMemo(() => parsed.links.filter((url) => linkRuleSkip(url, rules) === null), [parsed.links, rules]);
  const links = useMemo(() => candidates.filter((url) => !unselected.has(url)), [candidates, unselected]);
  const playlistLinks = useMemo(() => parsed.links.filter(looksLikePlaylistUrl), [parsed.links]);

  const setText = useCallback((next: string) => session.store.setState({ text: next }), [session]);
  const toggle = useCallback(
    (url: string) =>
      session.store.setState((state) => {
        const next = new Set(state.unselected);
        if (!next.delete(url)) next.add(url);
        return { unselected: next };
      }),
    [session],
  );
  const selectAll = useCallback(() => session.store.setState({ unselected: new Set() }), [session]);
  const selectNone = useCallback(() => session.store.setState({ unselected: new Set(candidates) }), [candidates, session]);

  const start = useCallback(
    () =>
      session.start(
        links.map((url) => ({ url, mirrors: parsed.mirrors[url] ?? [] })),
        ({ url, mirrors }, signal) => addLinkFromBatch(url, signal, { rules, title: titles[url] ?? null, mirrors }),
      ),
    [links, parsed.mirrors, rules, session, titles],
  );
  const stop = session.stop;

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
      session.store.setState((state) => ({
        text: state.text
          .split(/\r?\n/)
          .flatMap((line) => replacements.get(line.trim()) ?? [line])
          .join('\n'),
        titles: { ...state.titles, ...newTitles },
      }));
    }
    setPlaylistNotice(
      added > 0 ? { kind: 'loaded', count: added } : stream ? { kind: 'stream' } : failed ? { kind: 'failed' } : { kind: 'none' },
    );
    setPlaylistBusy(false);
  }, [playlistBusy, playlistLinks, session]);

  /** Links of this list still to add: none once every one is downloaded or already there. */
  const remaining = useMemo(() => {
    const done = new Set(settledRows(rows).map((row) => row.url));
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
