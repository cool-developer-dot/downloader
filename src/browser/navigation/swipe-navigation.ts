/**
 * B6 #45 Swipe navigation: a swipe in from a page's edge goes back or forward, with an arrow that fills as it passes
 * the trigger; so does a horizontal swipe on the browser's bottom toolbar. With 2- or 3-button navigation both page
 * edges are the browser's. With Android's gesture navigation both belong to the system, whose Back gesture goes back a
 * page from either side: while there is a page to go forward to, the browser takes the middle of the forward edge
 * (`VidoraWeb.reserveForwardEdge`, Android 10+), so that swipe goes forward. Right-to-left mirrors the direction: the finger
 * moving toward the reading start (right in English, left in Urdu) goes back. Pure.
 */

export type SwipeOutcome = 'back' | 'forward';

/** Distance that triggers (dp); a fast fling triggers after half of it. */
export const SWIPE_TRIGGER_DP = 80;
export const SWIPE_FLING_DP_PER_S = 900;
/** Width of the page-edge zones with button navigation, and of the forward edge taken from gesture navigation. */
export const SWIPE_EDGE_DP = 24;
export const RESERVED_EDGE_DP = 40;

/** Which way a horizontal movement `dx` (positive = finger moved right) goes. */
export function swipeDirection(dx: number, rtl: boolean): SwipeOutcome | null {
  if (!Number.isFinite(dx) || dx === 0) return null;
  const towardStart = rtl ? dx < 0 : dx > 0;
  return towardStart ? 'back' : 'forward';
}

/** 0…1 progress toward the trigger, for the arrow. */
export function swipeProgress(dx: number): number {
  if (!Number.isFinite(dx)) return 0;
  return Math.min(1, Math.abs(dx) / SWIPE_TRIGGER_DP);
}

/** What a finished swipe does; null when it was too short or there is nowhere to go. */
export function swipeOutcome(input: {
  dx: number;
  vx: number;
  rtl: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}): SwipeOutcome | null {
  const direction = swipeDirection(input.dx, input.rtl);
  if (!direction) return null;
  const distance = Math.abs(input.dx);
  const flingSameWay = Number.isFinite(input.vx) && Math.sign(input.vx) === Math.sign(input.dx);
  const fast = flingSameWay && Math.abs(input.vx) >= SWIPE_FLING_DP_PER_S && distance >= SWIPE_TRIGGER_DP / 2;
  if (distance < SWIPE_TRIGGER_DP && !fast) return null;
  if (direction === 'back' && !input.canGoBack) return null;
  if (direction === 'forward' && !input.canGoForward) return null;
  return direction;
}

/** Page-edge swipes only where the edges are not the system's. */
export function pageEdgeSwipesAvailable(mode: string | null | undefined): boolean {
  return mode === 'threeButton' || mode === 'twoButton';
}

export type EdgeZones = { left: number; right: number };

/** The edge a forward swipe starts from: the side opposite to where Back comes from. */
export function forwardEdge(rtl: boolean): 'left' | 'right' {
  return rtl ? 'left' : 'right';
}

/** Width of each page edge that answers a swipe (0 = the edge is the system's, or the setting is off). */
export function edgeZones(input: {
  enabled: boolean;
  mode: string | null | undefined;
  /** Android gave the browser the forward edge. */
  forwardReserved: boolean;
  rtl: boolean;
}): EdgeZones {
  if (!input.enabled) return { left: 0, right: 0 };
  if (pageEdgeSwipesAvailable(input.mode)) return { left: SWIPE_EDGE_DP, right: SWIPE_EDGE_DP };
  if (!input.forwardReserved) return { left: 0, right: 0 };
  return forwardEdge(input.rtl) === 'left' ? { left: RESERVED_EDGE_DP, right: 0 } : { left: 0, right: RESERVED_EDGE_DP };
}
