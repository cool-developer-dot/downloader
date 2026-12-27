import type { GUIDE_SCREENS } from './placement';

/**
 * Guide features the app does not have (yet). They are left off their screen: a control that does nothing would be
 * worse than none. Taking an id out of this list makes TypeScript ask its screen for the control, and the guide's
 * place and wording are already there.
 */
export const NOT_BUILT = {
  // Reading text out of a picture needs an on-device text recogniser, which is not in the app.
  3: ['xCopyFromImage'],
  38: ['xCopyTextFromImage'],
  // RAR is a closed format: reading it needs its own native library.
  57: ['f838'],
} as const satisfies { [N in keyof typeof GUIDE_SCREENS]?: readonly string[] };

/**
 * The guide names one control twice on the same screen (same name, same action), because two of its lists did. It is
 * drawn once: the entry left out here is the other one's twin.
 */
export const DRAWN_ONCE = {
  // Private Folder is f686 in the same card.
  28: ['f459'],
  // PDF Viewer is f264, under the PDF heading.
  60: ['f867'],
} as const satisfies { [N in keyof typeof GUIDE_SCREENS]?: readonly string[] };
