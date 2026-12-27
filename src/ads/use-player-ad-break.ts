import { useCallback, useEffect, useRef } from 'react';

import type { PlayerExit } from './ad-policy';
import { prepareFullScreenAd, showAdAfterPlayer } from './ads';

/** The Player's side of ads: one is loaded while the video plays, and may show as the user leaves. */
export function usePlayerAdBreak(adsAllowed: boolean): (exit: Omit<PlayerExit, 'openMs'>) => Promise<void> {
  const openedAt = useRef<number | null>(null);
  useEffect(() => {
    openedAt.current ??= Date.now();
    if (adsAllowed) prepareFullScreenAd();
  }, [adsAllowed]);
  return useCallback(
    (exit) => showAdAfterPlayer({ ...exit, openMs: openedAt.current == null ? 0 : Date.now() - openedAt.current }),
    [],
  );
}
