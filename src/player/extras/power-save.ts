/** #699 Battery saver: whether the player saves power now (its switch is on and so is the phone's Battery Saver). */

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { usePlaybackExtras } from './playback-extras';

const POLL_MS = 60_000;

function phoneSavesPower(): boolean {
  try {
    return isVidoraWebAvailable() && getVidoraWeb().isPowerSaveMode?.() === true;
  } catch {
    return false;
  }
}

/** Read when the switch goes on, when the app comes back to the front, and every minute. */
export function usePlayerSavesPower(): boolean {
  const { batterySaver } = usePlaybackExtras();
  const [phoneSaves, setPhoneSaves] = useState(false);
  useEffect(() => {
    if (!batterySaver) return undefined;
    const read = () => setPhoneSaves(phoneSavesPower());
    const first = setTimeout(read, 0);
    const timer = setInterval(read, POLL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      subscription.remove();
    };
  }, [batterySaver]);
  return batterySaver && phoneSaves;
}
