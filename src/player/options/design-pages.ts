/**
 * The ⋮ sheet's ways to two of the guide's Player screens: 24 "Video tools" (first in Tools) and 51 "Sleep & alarm"
 * (after Kid lock). They only open them.
 */

import { playerOptions, type PlayerOptionDefinition } from './player-options';

export const DESIGN_PAGES_OWNER = 'design-pages';

export const DESIGN_PAGE_OPTIONS: readonly PlayerOptionDefinition[] = [
  {
    id: 'design.videoTools',
    section: 'tools',
    order: 1,
    label: 'playerDesign.optionVideoTools',
    subtitle: 'playerDesign.optionVideoToolsSub',
    icon: 'scissors',
    visible: (ctx) => ctx.designPages != null,
    onPress: (ctx) => ctx.designPages?.openVideoTools(),
  },
  {
    id: 'design.timers',
    section: 'playback',
    order: 165,
    label: 'playerDesign.optionTimers',
    subtitle: 'playerDesign.optionTimersSub',
    icon: 'clock',
    visible: (ctx) => ctx.designPages != null,
    onPress: (ctx) => ctx.designPages?.openTimers(),
  },
];

playerOptions.register(DESIGN_PAGES_OWNER, DESIGN_PAGE_OPTIONS);
