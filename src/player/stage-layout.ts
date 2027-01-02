/**
 * The Player's black stage (full screen, landscape, Kids mode): how the video area fills the screen and what keeps
 * clear of the seek bar's dock along its bottom.
 */

/**
 * The stage is the same view as the page's video card, which has a fixed height. React Native keeps that height as the
 * view's flex basis after the style changes, so with `flex: 1` (which never shrinks) the stage stayed as tall as the
 * card and pushed the seek bar off the bottom of a sideways screen. Able to shrink, it always fits the screen.
 */
export const PLAYER_STAGE_STYLE = { flexGrow: 1, flexShrink: 1, flexBasis: 0, position: 'relative' } as const;

/** Times (16) and the space above them (8) lie under the bar: with this under them its touch area starts at 48 dp. */
export const PLAYER_DOCK_BOTTOM = 24;

/** The dock's height before it is measured: 8 + the 44 dp bar + 8 + the times + the space under them. */
export const PLAYER_DOCK_HEIGHT = 8 + 44 + 8 + 16 + PLAYER_DOCK_BOTTOM;

/** The dock lies over the picture (which so keeps its size); these parts move up by its height while it shows. */
export function stageBottomInsets({
  dockVisible,
  dockHeight,
  oneHand,
}: {
  dockVisible: boolean;
  dockHeight: number;
  oneHand: boolean;
}): { controls: number | null; overlays: number | null } {
  if (!dockVisible) {
    return { controls: null, overlays: null };
  }
  const height = Number.isFinite(dockHeight) && dockHeight > 0 ? dockHeight : PLAYER_DOCK_HEIGHT;
  // Centred on the picture, the buttons are clear of the dock; in one-hand mode they sit at the bottom corner.
  return { controls: oneHand ? height : null, overlays: height };
}
