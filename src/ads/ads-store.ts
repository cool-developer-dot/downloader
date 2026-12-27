import { useEffect, useState } from 'react';

import { mmkvKeys } from '@/storage/constants';
import { mmkvGetObject, mmkvSetObject } from '@/storage/mmkv';
import { createStore } from '@/store/shared/create-store';

import { adFreeLeft, INITIAL_ADS_STATE, normalizeAdsState, type AdsState } from './ad-policy';

function read(): AdsState {
  try {
    return normalizeAdsState(mmkvGetObject(mmkvKeys.ads));
  } catch {
    return INITIAL_ADS_STATE;
  }
}

/** What the ad rules need to remember; kept on the phone only. */
export const useAdsStore = createStore<AdsState>()(() => read());

export function updateAdsState(change: (state: AdsState) => AdsState): void {
  const next = change(useAdsStore.getState());
  mmkvSetObject(mmkvKeys.ads, next);
  useAdsStore.setState(next);
}

type AdsRuntime = {
  /** Consent is settled and Google's SDK runs: ads may be asked for. */
  ready: boolean;
  /** The user's country gives them a say in how ads use their data: Settings shows the way back to that form. */
  privacyOptions: boolean;
};
export const useAdsRuntime = createStore<AdsRuntime>()(() => ({ ready: false, privacyOptions: false }));

/** Ad-free time left in ms, counted down each half minute while something shows it. */
export function useAdFreeLeft(): number {
  const adFreeUntil = useAdsStore((state) => state.adFreeUntil);
  const [left, setLeft] = useState(() => adFreeLeft(useAdsStore.getState(), Date.now()));
  useEffect(() => {
    const update = () => setLeft(adFreeLeft(useAdsStore.getState(), Date.now()));
    update();
    if (adFreeUntil == null) return undefined;
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, [adFreeUntil]);
  return left;
}
