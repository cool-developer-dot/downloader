/** #717 Headphone Profile: a sound for what the user listens with. Each sets the equalizer, bass and surround at once. */

import type { AudioEffectsSettings } from '../engine/audio-effects';

export const HEADPHONE_PROFILES = ['off', 'earbuds', 'overEar', 'speaker'] as const;
export type HeadphoneProfile = (typeof HEADPHONE_PROFILES)[number];

type Sound = Pick<AudioEffectsSettings, 'eqEnabled' | 'preset' | 'gains' | 'bassBoost' | 'virtualizer'>;

/** Gains for 60, 230, 910, 3600 and 14000 Hz: earbuds lose bass, small speakers lose bass and speech. */
export const HEADPHONE_SOUNDS: Readonly<Record<HeadphoneProfile, Sound>> = {
  off: { eqEnabled: false, preset: 'flat', gains: [0, 0, 0, 0, 0], bassBoost: 0, virtualizer: 0 },
  earbuds: { eqEnabled: true, preset: 'custom', gains: [4, 2, 0, 1, 2], bassBoost: 30, virtualizer: 20 },
  overEar: { eqEnabled: true, preset: 'custom', gains: [1, 0, 0, 1, 2], bassBoost: 10, virtualizer: 35 },
  speaker: { eqEnabled: true, preset: 'custom', gains: [3, 2, 1, 3, 1], bassBoost: 40, virtualizer: 0 },
};

/** The profile the sound settings match now; null when they were changed by hand. */
export function headphoneProfileOf(fx: Sound): HeadphoneProfile | null {
  return (
    HEADPHONE_PROFILES.find((id) => {
      const sound = HEADPHONE_SOUNDS[id];
      return (
        sound.eqEnabled === fx.eqEnabled &&
        sound.bassBoost === fx.bassBoost &&
        sound.virtualizer === fx.virtualizer &&
        (!sound.eqEnabled || sound.gains.every((gain, i) => gain === fx.gains[i]))
      );
    }) ?? null
  );
}
