import { shouldSaveVisit } from '@/browser/history/history-policy';
import { isIncognitoTabId } from '@/browser/incognito/incognito-state';
import { useBrowserStore } from '@/browser/stores';
import { closedTabsService } from '@/browser/tabs/closed-tabs.service';
import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvRemove, mmkvSetObject } from '@/storage/mmkv';
import { profileScopedKey, subscribeActiveProfile } from '@/storage/profile/active-profile';
import { useSettingsStore } from '@/store/settings';

import {
  earlierTrailPages,
  isTrailPage,
  recordTrailPage,
  trailsFromSave,
  trailsToSave,
  trimTrailTo,
  type TrailPage,
} from './tab-trail';

/**
 * #44 — follows every tab's address and keeps its trail (rules: `tab-trail.ts`), in memory and in MMKV, so Back also
 * works in a tab after the app was closed. A closed tab keeps its trail while it can be reopened. An incognito tab's
 * goes with the tab and is never written, and nothing is written while "Save history" is off. Each browser profile has
 * its own; clearing browsing data drops them.
 */

const SAVE_DELAY_MS = 500;

let trails = new Map<string, readonly TrailPage[]>();
let wired = false;
let pending: { key: string; timer: ReturnType<typeof setTimeout> } | null = null;

const trailsKey = () => profileScopedKey(mmkvKeys.browserTabTrails);

function load(): void {
  try {
    trails = trailsFromSave(mmkvGetObject<unknown>(trailsKey()));
  } catch {
    trails = new Map();
  }
}

/** Drops the trails of tabs that are neither open nor reopenable, and writes the rest. */
function write(key: string): void {
  try {
    const known = new Set([
      ...useBrowserStore.getState().tabs.map((tab) => tab.id),
      ...closedTabsService.getAll().map((entry) => entry.id),
    ]);
    for (const tabId of [...trails.keys()]) {
      if (!known.has(tabId)) trails.delete(tabId);
    }
    const { saveHistory } = useSettingsStore.getState();
    const saved = trailsToSave(trails, (id) => shouldSaveVisit(saveHistory, { id }));
    if (saved) mmkvSetObject(key, saved);
    else mmkvRemove(key);
  } catch {
    // Storage unavailable: the trails still serve this session.
  }
}

function cancelSave(): void {
  if (pending) clearTimeout(pending.timer);
  pending = null;
}

function scheduleSave(): void {
  if (pending) return;
  const key = trailsKey();
  pending = {
    key,
    timer: setTimeout(() => {
      pending = null;
      write(key);
    }, SAVE_DELAY_MS),
  };
}

function follow(): void {
  for (const tab of useBrowserStore.getState().tabs) {
    // While a page loads its address may still be a redirect; it is taken when the page is there.
    if (tab.loading || tab.error != null || !isTrailPage(tab.url)) continue;
    const before = trails.get(tab.id) ?? [];
    const after = recordTrailPage(before, { url: tab.url, title: tab.title });
    if (after !== before) {
      trails.set(tab.id, after);
      scheduleSave();
    }
  }
}

export const tabTrail = {
  /** Starts following the tabs (once; the browser screen calls it). */
  ensure(): void {
    if (wired) return;
    wired = true;
    load();
    follow();
    useBrowserStore.subscribe((next, previous) => {
      if (next.tabs === previous.tabs) return;
      follow();
      if (next.tabs.length < previous.tabs.length) {
        for (const tab of previous.tabs) {
          if (isIncognitoTabId(tab.id) && !next.tabs.some((open) => open.id === tab.id)) trails.delete(tab.id);
        }
      }
    });
    // Never at once: a tab being closed or reopened is for a moment in neither list, and lost its trail then.
    closedTabsService.subscribe(scheduleSave);
    // The other profile's tabs come with their own trails. What the last half second added to the old one's is lost.
    subscribeActiveProfile(() => {
      cancelSave();
      load();
    });
  },

  /** The pages before the one this tab shows, newest first. */
  earlier(tabId: string): TrailPage[] {
    const url = useBrowserStore.getState().tabs.find((tab) => tab.id === tabId)?.url ?? '';
    return earlierTrailPages(trails.get(tabId) ?? [], url);
  },

  wentBackTo(tabId: string, url: string): void {
    const trail = trails.get(tabId);
    if (!trail) return;
    trails.set(tabId, trimTrailTo(trail, url));
    scheduleSave();
  },

  /** Clear browsing data. */
  clear(): void {
    cancelSave();
    trails.clear();
    mmkvRemove(trailsKey());
  },
};
