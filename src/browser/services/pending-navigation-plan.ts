/**
 * What BrowserScreen does with a parked navigation (a typed address, a history or bookmark row…) when the Browser is in
 * front. Pure.
 *
 * A typed address is parked when its tab had no live page to load it into at that moment. It used to be dropped
 * without a word when its tab was gone, and to wait for good when that tab's page never came up — the Search screen
 * had already closed, so the user was back on the start page with nothing loading (tester's video, 2026-12-11). Now a
 * parked address always ends up loading: in its own tab, or — when that tab is gone or its page never comes up — in a
 * new tab (never over the page in front).
 */

/** How long a parked address waits for its tab's page before it opens in a new tab instead. */
export const PENDING_PAGE_WAIT_MS = 1500;

export type PendingPlanInput = {
  /** The parked address's tab still exists. */
  targetExists: boolean;
  /** That tab's page is up and can take the load. */
  targetHasController: boolean;
  /** How long this address has waited for its tab's page while the Browser was in front. */
  waitedMs: number;
};

export type PendingPlan =
  /** Load it in its own tab now. */
  | { kind: 'load-target' }
  /** Its tab is gone, or no page will take it in time: open it in a new tab. */
  | { kind: 'new-tab' }
  /** Make sure its tab's page is mounted and wait a little longer. */
  | { kind: 'mount-and-wait' };

export function planPendingNavigation(input: PendingPlanInput): PendingPlan {
  if (input.targetExists) {
    if (input.targetHasController) {
      return { kind: 'load-target' };
    }
    return input.waitedMs >= PENDING_PAGE_WAIT_MS ? { kind: 'new-tab' } : { kind: 'mount-and-wait' };
  }
  return { kind: 'new-tab' };
}
