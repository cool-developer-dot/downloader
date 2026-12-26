/**
 * B4 #29 Auto-hide address bar. A small state machine over the page's scroll reports (the existing `scroll` bridge
 * message, ≤ 5/s): scrolling down hides the bar, scrolling up shows it, and it is always shown at the top of the
 * page, while the page loads, while the address bar is being edited and while "Video available" is offered. The
 * download bar is never hidden (it is not part of this).
 *
 * The bar never changes while a finger is on the page. With the bar at the top a change moves the page by the bar's
 * height; under a finger that counts as a fast drag the other way, so letting go threw the page back and flipped the
 * bar again. What the movement asked for is applied when the finger lifts. Pure.
 */

export const AUTO_HIDE_TOP_PX = 32;
export const AUTO_HIDE_HIDE_AFTER_PX = 72;
export const AUTO_HIDE_SHOW_AFTER_PX = 36;
/**
 * Hiding or showing the bar resizes the page once, and a page at its end is pulled back by the bar's height. That is
 * not the user scrolling: reports of this time (the 160 ms slide and the next report, up to 200 ms later) only move
 * the starting point.
 */
export const AUTO_HIDE_SETTLE_MS = 500;
/** After a page has loaded: its old scroll position is restored then, which is not the user scrolling down. */
export const AUTO_HIDE_AFTER_LOAD_MS = 1000;

export type AutoHideState = {
  hidden: boolean;
  /** Where the current scroll direction began. */
  anchorY: number;
  lastY: number;
  direction: 'down' | 'up' | 'none';
  /** Until then the page is still moving because the bar changed. */
  settleUntil: number;
  /** A finger is on the page (as of the last report). */
  touching: boolean;
};

export const INITIAL_AUTO_HIDE: AutoHideState = {
  hidden: false,
  anchorY: 0,
  lastY: 0,
  direction: 'none',
  settleUntil: 0,
  touching: false,
};

export type AutoHideReport = { y: number; touching: boolean; nowMs: number };

/** Reasons the bar must be visible right now, whatever the scroll does. */
export type AutoHideHold = {
  enabled: boolean;
  loading: boolean;
  editing: boolean;
  videoOffer: boolean;
};

export function isHeld(hold: AutoHideHold): boolean {
  return !hold.enabled || hold.loading || hold.editing || hold.videoOffer;
}

/** The state after the page reported where it is. */
export function onAutoHideScroll(state: AutoHideState, report: AutoHideReport, hold: AutoHideHold): AutoHideState {
  const { touching, nowMs } = report;
  const y = Math.max(0, Number.isFinite(report.y) ? report.y : 0);
  if (isHeld(hold) || y <= AUTO_HIDE_TOP_PX) {
    const hidden = state.hidden && touching;
    return { hidden, anchorY: y, lastY: y, direction: 'none', settleUntil: 0, touching };
  }
  if (nowMs < state.settleUntil) {
    return { ...state, anchorY: y, lastY: y, direction: 'none', touching };
  }
  const delta = y - state.lastY;
  // Not moved since the last report (the lift): the movement before it still counts.
  const direction = delta === 0 ? state.direction : delta > 0 ? 'down' : 'up';
  const anchorY = direction === state.direction ? state.anchorY : state.lastY;
  const flips = state.hidden
    ? direction === 'up' && anchorY - y >= AUTO_HIDE_SHOW_AFTER_PX
    : direction === 'down' && y - anchorY >= AUTO_HIDE_HIDE_AFTER_PX;
  if (flips && !touching) {
    return { hidden: !state.hidden, anchorY: y, lastY: y, direction, settleUntil: nowMs + AUTO_HIDE_SETTLE_MS, touching };
  }
  return { ...state, anchorY, lastY: y, direction, touching };
}

/** A hold (loading, editing, an offer, the setting turned off) shows the bar at once, or as the finger lifts. */
export function onAutoHideHold(state: AutoHideState, hold: AutoHideHold): AutoHideState {
  return isHeld(hold) && state.hidden && !state.touching
    ? { ...state, hidden: false, anchorY: state.lastY, direction: 'none' }
    : state;
}

/** The page has finished loading: the bar stays while its scroll position is put back. */
export function onAutoHideLoaded(state: AutoHideState, nowMs: number): AutoHideState {
  return { ...state, direction: 'none', settleUntil: nowMs + AUTO_HIDE_AFTER_LOAD_MS };
}
