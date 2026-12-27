import { usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import { selectIsHome, useBrowserStore } from '@/browser/stores';
import { useKidsMode } from '@/kids/kids-mode';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';
import { useAppLockStore } from '@/security/app-lock';
import { useTourStore } from '@/tour/tour-store';

import { adsSupported, prepareOpenAd, showOpenAd, startAds } from './ads';
import { updateAdsState, useAdsRuntime, useAdsStore } from './ads-store';
import { arrivedSince } from './arrival';

/** The app comes first: it is on screen and settled before anything about ads begins. */
const START_DELAY_MS = 4_000;
/** Long enough for a link or file that brought the user here to be known. */
const RETURN_SETTLE_MS = 300;
/** The user is in the middle of something here, or it is nobody else's business. */
const NO_OPEN_AD = /^\/(player|private|kids|app-lock|edit-trim|remote-control|archive-import|paste-link)/;

/**
 * Shows the one ad a day on coming back to VidoraX, and starts ads once per run, at a quiet moment: VidoraX open and
 * unlocked, no tour, no Kids mode, no player. In the countries that need it this is where Google's consent form appears.
 * Renders nothing.
 */
export function AdsHost(): null {
  const pathname = usePathname();
  const kids = useKidsMode((state) => state.on);
  const locked = useAppLockStore((state) => state.isEnabled && state.status !== 'UNLOCKED');
  const touring = useTourStore((state) => state.presented || state.openOverlays > 0);
  const ready = useAdsRuntime((state) => state.ready);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const calm = adsSupported && appActive && !kids && !locked && !touring;
  /** Back in VidoraX: an ad may show, unless the user came for something or something is going on. */
  const cameBack = useEffectEvent((leftAt: number) => {
    const playing = usePlayerSessionHostStore.getState().live?.session.isPlaying === true;
    // An open web page is somebody else's content, and what the user came back to.
    const onPage = (pathname === '/' || pathname.startsWith('/browser')) && !selectIsHome(useBrowserStore.getState());
    if (!calm || playing || onPage || NO_OPEN_AD.test(pathname) || arrivedSince(leftAt)) return;
    void showOpenAd(Date.now() - leftAt);
  });

  useEffect(() => {
    if (useAdsStore.getState().firstSeenAt == null) {
      updateAdsState((state) => ({ ...state, firstSeenAt: Date.now() }));
    }
    let leftAt: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const subscription = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
      if (timer) clearTimeout(timer);
      timer = null;
      if (state !== 'active') {
        leftAt ??= Date.now();
        return;
      }
      const since = leftAt;
      leftAt = null;
      if (since != null) timer = setTimeout(() => cameBack(since), RETURN_SETTLE_MS);
    });
    return () => {
      subscription.remove();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // One is loaded ahead while VidoraX is open, for the next time.
  useEffect(() => {
    if (ready && calm) prepareOpenAd();
  }, [calm, ready]);

  const quiet = calm && !ready && !pathname.startsWith('/player');
  useEffect(() => {
    if (!quiet) return undefined;
    const timer = setTimeout(() => void startAds(), START_DELAY_MS);
    return () => clearTimeout(timer);
  }, [quiet]);

  return null;
}
