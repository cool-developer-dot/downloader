/**
 * P8 #692 Customize Controls: which controls on the video the user can show, hide and move, in which groups, and what
 * each part draws from the saved layout (the rules are in `src/player/controls-layout.ts`).
 *
 * Groups (a control moves only inside its own group, where it is drawn): the top bar's rotation-lock and full-screen
 * buttons; on the video, the ⏪ / ⏩ pair, the ⏮ / ⏭ pair (shown only with a list) and the lock button; the mute button
 * and the speed chip. (The portrait page follows the placement guide and is the same for everyone.)
 *
 * Never listed, so never hidden: play / pause, Back, the title, ⋮ (the way back to this sheet and its Reset), the
 * timeline, "Save to VidoraX" for a file from another app, and the locked screen's unlock pill.
 */

import {
  arrangeControls,
  shownControls,
  type ControlGroupLayout,
  type ControlsLayout,
} from '@/player/controls-layout';

export const FULLSCREEN_TOP_BUTTONS = ['orientation', 'fullscreen'] as const;
export type FullscreenTopButton = (typeof FULLSCREEN_TOP_BUTTONS)[number];

export const FULLSCREEN_VIDEO_BUTTONS = ['skipButtons', 'previousNext', 'lock'] as const;
export type FullscreenVideoButton = (typeof FULLSCREEN_VIDEO_BUTTONS)[number];

export const FULLSCREEN_DOCK_BUTTONS = ['mute', 'speed'] as const;
export type FullscreenDockButton = (typeof FULLSCREEN_DOCK_BUTTONS)[number];

export const CONTROL_GROUPS = ['fullscreenTop', 'fullscreenVideo', 'fullscreenDock'] as const;

export type ControlGroupId = (typeof CONTROL_GROUPS)[number];

/** Whether the group's controls can be moved (a group of one, or one whose places are fixed, only shows / hides). */
export const CONTROL_GROUP_REORDERS: Readonly<Record<ControlGroupId, boolean>> = {
  fullscreenTop: true,
  // ⏪ ⏩ sit either side of play / pause, ⏮ ⏭ outside them, the lock in its corner: places, not an order.
  fullscreenVideo: false,
  fullscreenDock: true,
};

/** The controls a group can draw, in the default order. */
export function availableControls(group: ControlGroupId): readonly string[] {
  switch (group) {
    case 'fullscreenTop':
      return FULLSCREEN_TOP_BUTTONS;
    case 'fullscreenVideo':
      return FULLSCREEN_VIDEO_BUTTONS;
    case 'fullscreenDock':
    default:
      return FULLSCREEN_DOCK_BUTTONS;
  }
}

function groupLayout(layout: ControlsLayout, group: ControlGroupId): ControlGroupLayout | undefined {
  return layout[group];
}

/** The full-screen top bar's buttons after the title, in the user's order. Nothing saved → rotation lock, full screen. */
export function fullscreenTopButtons(layout: ControlsLayout): FullscreenTopButton[] {
  return shownControls(FULLSCREEN_TOP_BUTTONS, groupLayout(layout, 'fullscreenTop'));
}

/** Which of the full-screen buttons on the video are drawn. Nothing saved → all of them. */
export function fullscreenVideoButtons(layout: ControlsLayout): Record<FullscreenVideoButton, boolean> {
  const shown = shownControls(FULLSCREEN_VIDEO_BUTTONS, groupLayout(layout, 'fullscreenVideo'));
  return {
    skipButtons: shown.includes('skipButtons'),
    previousNext: shown.includes('previousNext'),
    lock: shown.includes('lock'),
  };
}

/** The full-screen bottom bar's buttons, in the user's order. Nothing saved → mute, then the speed chip. */
export function fullscreenDockButtons(layout: ControlsLayout): FullscreenDockButton[] {
  return shownControls(FULLSCREEN_DOCK_BUTTONS, groupLayout(layout, 'fullscreenDock'));
}

/** The group's controls in the user's order (for the sheet's position announcements). */
export function arrangedGroup(layout: ControlsLayout, group: ControlGroupId): string[] {
  return arrangeControls(availableControls(group), groupLayout(layout, group));
}
