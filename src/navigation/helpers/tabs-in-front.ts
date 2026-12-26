/**
 * Whether the bottom tabs are the screen in front. Some screens lie over them (the Player, Private, Remote control, …);
 * from there a tab's screen must be opened in the tabs underneath: a plain push would mount a second set of tabs, with a
 * second browser. Pure state, set by the app's stack.
 */
const TABS = ['browser', 'downloads', 'library', 'files', 'settings'];
let inFront = true;

export function setTabsInFront(front: boolean): void {
  inFront = front;
}

export function isTabPath(path: string): boolean {
  return TABS.includes(path.split(/[/?#]/)[1] ?? '');
}

/** True when `target` belongs to the tabs and something lies over them now. */
export function opensInTabsBelow(target: unknown): boolean {
  if (inFront) return false;
  const path = typeof target === 'string' ? target : (target as { pathname?: unknown } | null)?.pathname;
  return typeof path === 'string' && isTabPath(path);
}
