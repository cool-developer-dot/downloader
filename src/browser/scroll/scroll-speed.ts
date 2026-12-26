/**
 * B6 #53 Scroll speed: how far a page moves for the finger (natively, `VidoraWeb.setTouchScrollFactor`), the starting
 * speed of Auto scroll and how far one Volume-key step goes. Pure.
 */

export type ScrollSpeed = 'slow' | 'normal' | 'fast';

export const SCROLL_SPEEDS: readonly ScrollSpeed[] = ['slow', 'normal', 'fast'];
export const DEFAULT_SCROLL_SPEED: ScrollSpeed = 'normal';

export function normalizeScrollSpeed(value: unknown): ScrollSpeed {
  return value === 'slow' || value === 'fast' ? value : DEFAULT_SCROLL_SPEED;
}

/**
 * One step (a Volume key press) as a share of the page's visible height: a screen with some overlap, so the line at
 * the bottom is still on screen after the step. Slow moves half a screen.
 */
export function scrollStepFraction(speed: ScrollSpeed): number {
  switch (speed) {
    case 'slow':
      return 0.5;
    case 'fast':
      return 0.95;
    default:
      return 0.85;
  }
}

/** How far the page moves for a finger's drag: 1 is Android's own speed, and what Normal leaves untouched. */
export function touchScrollFactor(speed: ScrollSpeed): number {
  switch (speed) {
    case 'slow':
      return 0.6;
    case 'fast':
      return 1.7;
    default:
      return 1;
  }
}
