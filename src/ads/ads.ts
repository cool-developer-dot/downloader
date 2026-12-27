/**
 * Google AdMob in VidoraX: consent, the full-screen ads (after the player, and on coming back to the app), and the video
 * a user may choose to watch.
 * `ad-policy.ts` decides when; this file only does it. Whatever goes wrong here ends in "no ad", never in the user's way.
 */
import { AppState, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import mobileAds, {
  AdEventType,
  AdsConsent,
  AdsConsentPrivacyOptionsRequirementStatus,
  AppOpenAd,
  InterstitialAd,
  MaxAdContentRating,
  RewardedAd,
  RewardedAdEventType,
  type AdsConsentInfo,
} from 'react-native-google-mobile-ads';

import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';
import { useAppLockStore } from '@/security/app-lock/app-lock.store';
import { withExpectedSystemScreen } from '@/security/app-lock/expected-system-screen';

import {
  canEarnAdFree,
  fullScreenBlocker,
  isNaturalBreak,
  openAdBlocker,
  recordAdFree,
  recordBreak,
  recordFullScreenAd,
  recordOpenAd,
  worthLoading,
  type PlayerExit,
} from './ad-policy';
import { adUnitId, PLAY_APPLICATION_ID, type AdUnit } from './ad-units';
import { updateAdsState, useAdsRuntime, useAdsStore } from './ads-store';

export const adsSupported = Platform.OS === 'android';

/** Google counts a loaded ad for an hour, and one for coming back to the app for four. */
const MAX_AGE_MS = { interstitial: 55 * 60_000, appOpen: 230 * 60_000 } as const;
const LOAD_GIVE_UP_MS = 120_000;
/** An ad that is not on screen by then is given up: the user goes on. */
const OPEN_TIMEOUT_MS = 3_000;
const VIDEO_LOAD_TIMEOUT_MS = 15_000;
/** App Lock waits this long for an ad VidoraX showed; after that, or once the ad was tapped, it asks for the PIN. */
const AD_LOCK_GRACE_MS = 90_000;

/** Any app but the one from Google Play shows test ads (`ad-units.ts` says why). */
function testAds(): boolean {
  if (__DEV__) return true;
  const id = requireOptionalNativeModule<{ applicationId?: string | null }>('ExpoApplication')?.applicationId;
  return id != null && id !== PLAY_APPLICATION_ID;
}
const unitFor = (unit: AdUnit): string | null => adUnitId(unit, testAds());

let starting = false;

/**
 * Asks for consent where the law wants it (Google's own form, only in those countries), then starts the SDK. Offline,
 * or without consent, there are no ads; it is tried again the next time VidoraX comes to the front.
 */
export async function startAds(): Promise<void> {
  if (!adsSupported || starting || useAdsRuntime.getState().ready) return;
  starting = true;
  try {
    // A failed update is no failure here: what the user chose before still counts.
    await AdsConsent.gatherConsent().catch(() => undefined);
    const info = await AdsConsent.getConsentInfo();
    keepPrivacyOptions(info);
    if (!info.canRequestAds) return;
    await mobileAds().setRequestConfiguration({ maxAdContentRating: MaxAdContentRating.PG });
    await mobileAds().initialize();
    useAdsRuntime.setState({ ready: true });
  } catch {
    // No ads this time.
  } finally {
    starting = false;
  }
}

/** The banner's unit, or null when VidoraX has none. */
export const bannerUnit = (): string | null => (adsSupported ? unitFor('banner') : null);
/** Whether there is a video to offer at all. */
export const videoOffered = adUnitId('rewarded', true) !== null;

function keepPrivacyOptions(info: AdsConsentInfo): void {
  useAdsRuntime.setState({
    privacyOptions: info.privacyOptionsRequirementStatus === AdsConsentPrivacyOptionsRequirementStatus.REQUIRED,
  });
}

/** Google's form to change the ad choices made before. False when it could not be shown. */
export async function openAdPrivacyChoices(): Promise<boolean> {
  try {
    const info = await AdsConsent.showPrivacyOptionsForm();
    keepPrivacyOptions(info);
    if (!info.canRequestAds) {
      useAdsRuntime.setState({ ready: false });
      dropWaiting();
    }
    return true;
  } catch {
    return false;
  }
}

type FullScreenAd = InterstitialAd | AppOpenAd | RewardedAd;

function listen(ad: FullScreenAd, onEvent: (type: string) => void): void {
  if (ad instanceof RewardedAd) {
    ad.addAdEventsListener(({ type }) => onEvent(type));
  } else {
    ad.addAdEventsListener(({ type }) => onEvent(type));
  }
}

let presenting = false;

/** Shows a loaded ad and waits until it is gone. The ad is used up either way. */
async function present(ad: FullScreenAd): Promise<{ shown: boolean; earned: boolean }> {
  presenting = true;
  try {
    return await withExpectedSystemScreen(
      () =>
        new Promise<{ shown: boolean; earned: boolean }>((resolve) => {
          let shown = true;
          let opened = false;
          let earned = false;
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            subscription.remove();
            ad.destroy();
            resolve({ shown, earned });
          };
          const fail = () => {
            if (!opened) shown = false;
            finish();
          };
          const timer = setTimeout(() => {
            if (!opened) finish();
          }, OPEN_TIMEOUT_MS);
          // Back in front with the ad's own "closed" missing: the user must not be held up by that.
          const subscription = AppState.addEventListener('change', (state) => {
            if (opened && state === 'active') setTimeout(finish, 1_000);
          });
          listen(ad, (type) => {
            if (type === AdEventType.OPENED) {
              opened = true;
            } else if (type === RewardedAdEventType.EARNED_REWARD) {
              earned = true;
            } else if (type === AdEventType.CLICKED) {
              // The ad led out of VidoraX: that is leaving the app, and App Lock treats it so.
              const lock = useAppLockStore.getState();
              if (lock.isEnabled) lock.lock();
            } else if (type === AdEventType.CLOSED) {
              finish();
            } else if (type === AdEventType.ERROR) {
              fail();
            }
          });
          ad.show({ immersiveModeEnabled: false }).catch(fail);
        }),
      AD_LOCK_GRACE_MS,
    );
  } finally {
    presenting = false;
  }
}

type Kind = 'interstitial' | 'appOpen';
type Slot = { ad: InterstitialAd | AppOpenAd; askedAt: number; loadedAt: number | null };
/** At most one ad of each kind waits, loaded ahead. */
const waiting = new Map<Kind, Slot>();

function drop(kind: Kind): void {
  waiting.get(kind)?.ad.destroy();
  waiting.delete(kind);
}
function dropWaiting(): void {
  drop('interstitial');
  drop('appOpen');
}

function loadAhead(kind: Kind, allowed: (now: number) => boolean): void {
  try {
    const now = Date.now();
    const old = waiting.get(kind);
    // Too old, or asked for so long ago that no answer will come.
    if (old && now - (old.loadedAt ?? old.askedAt) > (old.loadedAt ? MAX_AGE_MS[kind] : LOAD_GIVE_UP_MS)) drop(kind);
    const unit = unitFor(kind);
    if (!unit || waiting.has(kind) || !useAdsRuntime.getState().ready || !allowed(now)) return;
    const ad = kind === 'appOpen' ? AppOpenAd.createForAdRequest(unit) : InterstitialAd.createForAdRequest(unit);
    const slot: Slot = { ad, askedAt: now, loadedAt: null };
    waiting.set(kind, slot);
    listen(ad, (type) => {
      if (type === AdEventType.LOADED) slot.loadedAt = Date.now();
      // Nothing to show: it is asked for again the next time one could be used.
      if (type === AdEventType.ERROR && waiting.get(kind) === slot) drop(kind);
    });
    ad.load();
  } catch {
    waiting.delete(kind);
  }
}

/** Shows the ad that waits, if there is one: nobody ever waits for an ad. True when it was shown. */
async function showWaiting(kind: Kind): Promise<boolean> {
  const slot = waiting.get(kind);
  if (slot?.loadedAt == null || Date.now() - slot.loadedAt > MAX_AGE_MS[kind]) return false;
  waiting.delete(kind);
  return (await present(slot.ad)).shown;
}

/** Loads the full-screen ad ahead, but only when the rules would let the next break show it. */
export function prepareFullScreenAd(): void {
  loadAhead('interstitial', (now) => worthLoading(useAdsStore.getState(), now));
}

/** The same for the ad on coming back to VidoraX. */
export function prepareOpenAd(): void {
  loadAhead('appOpen', (now) => openAdBlocker(useAdsStore.getState(), now, Infinity) === null);
}

const mayShow = (): boolean => useAdsRuntime.getState().ready && AppState.currentState === 'active' && !presenting;

/**
 * Called as the user leaves the Player, before the list comes back. Shows the full-screen ad when the rules allow one
 * and it is already loaded, and returns once the way is free.
 */
export async function showAdAfterPlayer(exit: PlayerExit): Promise<void> {
  try {
    if (!adsSupported || presenting || !isNaturalBreak(exit)) return;
    updateAdsState(recordBreak);
    if (!mayShow() || fullScreenBlocker(useAdsStore.getState(), Date.now()) !== null) return;
    if (await showWaiting('interstitial')) updateAdsState((state) => recordFullScreenAd(state, Date.now()));
  } catch {
    // The user goes on either way.
  }
}

/** Called when VidoraX is in front again after `awayMs`; `AdsHost` has made sure that nothing else is going on. */
export async function showOpenAd(awayMs: number): Promise<void> {
  try {
    if (!adsSupported || !mayShow() || openAdBlocker(useAdsStore.getState(), Date.now(), awayMs) !== null) return;
    if (await showWaiting('appOpen')) updateAdsState((state) => recordOpenAd(state, Date.now()));
  } catch {
    // The user goes on either way.
  }
}

/** A full-screen ad closed a moment ago: no time to ask the user for anything else. */
export function fullScreenAdJustShown(now: number, withinMs = 5 * 60_000): boolean {
  const last = useAdsStore.getState().lastFullScreenAt;
  return last != null && now - last < withinMs;
}

function loadVideo(ad: RewardedAd): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), VIDEO_LOAD_TIMEOUT_MS);
    listen(ad, (type) => {
      if (type !== RewardedAdEventType.LOADED && type !== AdEventType.ERROR) return;
      clearTimeout(timer);
      resolve(type === RewardedAdEventType.LOADED);
    });
    ad.load();
  });
}

export type WatchedVideo = 'earned' | 'closed_early' | 'unavailable' | 'left';

/**
 * The video ad the user chose to watch; watched to the end, it turns every other ad off for a while. `stillWanted` is
 * asked again once the video has loaded: it must not start over a screen the user has gone to since.
 */
export async function watchVideoForAdFreeTime(stillWanted: () => boolean): Promise<WatchedVideo> {
  if (!canEarnAdFree(useAdsStore.getState(), Date.now()) || presenting) return 'unavailable';
  await startAds();
  if (!useAdsRuntime.getState().ready) return 'unavailable';
  const unit = unitFor('rewarded');
  if (!unit) return 'unavailable';
  let ad: RewardedAd | null = null;
  try {
    ad = RewardedAd.createForAdRequest(unit);
    if (!(await loadVideo(ad))) return 'unavailable';
    if (!stillWanted()) return 'left';
    // The user's own music or video in the mini player waits; two sounds at once help nobody.
    const { live } = usePlayerSessionHostStore.getState();
    if (live?.session.isPlaying) live.controller.pause();
    const { shown, earned } = await present(ad);
    if (!earned) return shown ? 'closed_early' : 'unavailable';
    updateAdsState((state) => recordAdFree(state, Date.now()));
    dropWaiting();
    return 'earned';
  } catch {
    return 'unavailable';
  } finally {
    ad?.destroy();
  }
}
