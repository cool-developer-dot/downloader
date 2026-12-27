/**
 * The Browser tab has its own stack: its page (the web view) at the bottom, and Bookmarks, History, Display… over it.
 * `navigate('/browser')` with one of those open does not go back to the page: the stack only reuses the screen on top,
 * so it pushed a SECOND browser. Every page loaded again, and a link opened from another app was lost on the way.
 *
 * The page registers here how to close what lies over it; `safeNavigate` runs that first, whoever calls it.
 */
const BROWSER_PATH = '/browser';

let closeOverPage: (() => void) | null = null;

/** Registered by the Browser page while it is mounted. Returns the clean-up. */
export function registerBrowserPage(close: () => void): () => void {
  closeOverPage = close;
  return () => {
    if (closeOverPage === close) closeOverPage = null;
  };
}

/** The Browser page itself, not one of its other screens. */
export function isBrowserPagePath(target: unknown): boolean {
  const path = typeof target === 'string' ? target : (target as { pathname?: unknown } | null)?.pathname;
  return typeof path === 'string' && path.split(/[?#]/)[0].replace(/\/+$/, '') === BROWSER_PATH;
}

/** Before going to `target`: when it is the Browser page, closes the browser screens lying over it. */
export function closeScreensOverBrowserPage(target: unknown): void {
  if (!closeOverPage || !isBrowserPagePath(target)) return;
  try {
    closeOverPage();
  } catch {
    // The stack is being torn down: navigating works as before.
  }
}
