/** The ad flow against a fake ads library: what is asked for, when it shows, and that nothing ever holds the user up. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, describe, mock, test } from 'node:test';

import { AD_FREE_MS, INITIAL_ADS_STATE } from './ad-policy.ts';
import { PLAY_APPLICATION_ID, REAL_AD_UNITS, TEST_AD_UNITS } from './ad-units.ts';

type Listener = (event: { type: string }) => void;
type FakeAd = { kind: string; unit: string; listeners: Listener[]; loads: number; shows: number; destroyed: boolean; emit: (type: string) => void };
type Fake = {
  ads: FakeAd[];
  canRequestAds: boolean;
  offline: boolean;
  initialized: number;
  showFails: boolean;
  appState: string;
  appListeners: ((state: string) => void)[];
  locks: number;
  lockEnabled: boolean;
  playing: boolean;
  paused: number;
  applicationId: string;
};
const fake: Fake = { ads: [], canRequestAds: true, offline: false, initialized: 0, showFails: false, appState: 'active', appListeners: [], locks: 0, lockEnabled: true, playing: false, paused: 0, applicationId: PLAY_APPLICATION_ID };
(globalThis as unknown as { __fakeAds: Fake }).__fakeAds = fake;

// The video's ID is still to come; its flow is tested as if it were there.
(REAL_AD_UNITS as { rewarded: string }).rewarded ||= 'ca-app-pub-0000000000000000/0000000000';

const SOURCES: Record<string, string> = {
  expo: `export const requireOptionalNativeModule = () => ({ applicationId: globalThis.__fakeAds.applicationId });`,
  'react-native': `const f = globalThis.__fakeAds;
export const Platform = { OS: 'android' };
export const AppState = {
  get currentState() { return f.appState; },
  addEventListener: (_, listener) => { f.appListeners.push(listener); return { remove: () => { f.appListeners = f.appListeners.filter((l) => l !== listener); } }; },
};`,
  'react-native-google-mobile-ads': `const f = globalThis.__fakeAds;
export const AdEventType = { LOADED: 'loaded', ERROR: 'error', OPENED: 'opened', CLICKED: 'clicked', CLOSED: 'closed' };
export const RewardedAdEventType = { LOADED: 'rewarded_loaded', EARNED_REWARD: 'rewarded_earned_reward' };
export const MaxAdContentRating = { PG: 'PG' };
export const AdsConsentPrivacyOptionsRequirementStatus = { REQUIRED: 'REQUIRED' };
const info = () => ({ canRequestAds: f.canRequestAds, privacyOptionsRequirementStatus: 'NOT_REQUIRED' });
export const AdsConsent = {
  gatherConsent: async () => { if (f.offline) throw new Error('offline'); return info(); },
  getConsentInfo: async () => info(),
  showPrivacyOptionsForm: async () => info(),
};
class Ad {
  constructor(kind, unit) {
    this.record = { kind, unit, listeners: [], loads: 0, shows: 0, destroyed: false, emit(type) { if (!this.destroyed) for (const l of [...this.listeners]) l({ type }); } };
    f.ads.push(this.record);
  }
  addAdEventsListener(listener) { this.record.listeners.push(listener); }
  load() { this.record.loads += 1; }
  show() { this.record.shows += 1; return f.showFails ? Promise.reject(new Error('no')) : Promise.resolve(); }
  destroy() { this.record.destroyed = true; }
}
export class InterstitialAd extends Ad { static createForAdRequest(unit) { return new InterstitialAd('interstitial', unit); } }
export class AppOpenAd extends Ad { static createForAdRequest(unit) { return new AppOpenAd('appOpen', unit); } }
export class RewardedAd extends Ad { static createForAdRequest(unit) { return new RewardedAd('rewarded', unit); } }
export default () => ({ setRequestConfiguration: async () => {}, initialize: async () => { f.initialized += 1; } });`,
  '@/security/app-lock/app-lock.store': `const f = globalThis.__fakeAds;
export const useAppLockStore = { getState: () => ({ isEnabled: f.lockEnabled, lock: () => { f.locks += 1; } }) };`,
  '@/player/session-host/player-session-store': `const f = globalThis.__fakeAds;
export const usePlayerSessionHostStore = { getState: () => ({ live: { session: { isPlaying: f.playing }, controller: { pause: () => { f.paused += 1; } } } }) };`,
  '@/storage/mmkv': `export const mmkvGetObject = () => null; export const mmkvSetObject = () => {};`,
};
registerHooks({
  resolve: (specifier, context, next) => (specifier in SOURCES ? { url: `fake-ads:${specifier}`, shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url.startsWith('fake-ads:') ? { format: 'module', source: SOURCES[url.slice('fake-ads:'.length)]!, shortCircuit: true } : next(url, context),
});

const ads = await import('./ads.ts');
const { useAdsRuntime, useAdsStore } = await import('./ads-store.ts');
const { expectedSystemScreenGraceMs, isExpectingSystemScreen } = await import('@/security/app-lock/expected-system-screen');

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const last = () => fake.ads[fake.ads.length - 1]!;
const leaving = { adsAllowed: true, stillPlaying: false, failed: false, fromOtherApp: false, openMs: 120_000 };
const DAY = 86_400_000;

/** An ad is loaded and the rules allow it: the next exit shows it. */
async function readyToShow() {
  await ads.startAds();
  ads.prepareFullScreenAd();
  last().emit('loaded');
}

beforeEach(async () => {
  mock.timers.reset();
  Object.assign(fake, { canRequestAds: true, offline: false, initialized: 0, showFails: false, appState: 'active', locks: 0, lockEnabled: true, playing: false, paused: 0, applicationId: PLAY_APPLICATION_ID });
  // Withdrawn consent drops an ad left over from the test before.
  fake.canRequestAds = false;
  await ads.openAdPrivacyChoices();
  fake.canRequestAds = true;
  fake.ads = [];
  useAdsRuntime.setState({ ready: false, privacyOptions: false });
  useAdsStore.setState({ ...INITIAL_ADS_STATE, firstSeenAt: Date.now() - 10 * DAY, breaks: 1 });
});

describe('starting', () => {
  test('nothing is started without consent', async () => {
    fake.canRequestAds = false;
    await ads.startAds();
    assert.equal(fake.initialized, 0);
    ads.prepareFullScreenAd();
    assert.equal(fake.ads.length, 0);
  });

  test('offline, the earlier consent still counts; started once only', async () => {
    fake.offline = true;
    await Promise.all([ads.startAds(), ads.startAds()]);
    await ads.startAds();
    assert.equal(fake.initialized, 1);
  });
});

describe('the full-screen ad after the player', () => {
  test('shows, holds the way back until it is closed, and is counted', async () => {
    await readyToShow();
    let left = false;
    const exit = ads.showAdAfterPlayer(leaving).then(() => (left = true));
    await flush();
    assert.equal(last().shows, 1);
    assert.equal(isExpectingSystemScreen(), true, 'App Lock knows the ad is ours');
    assert.equal(expectedSystemScreenGraceMs(), 90_000);
    last().emit('opened');
    await flush();
    assert.equal(left, false);
    last().emit('closed');
    await exit;
    assert.equal(useAdsStore.getState().shownToday, 1);
    assert.equal(useAdsStore.getState().breaks, 0);
    assert.equal(isExpectingSystemScreen(), false);
    assert.equal(ads.fullScreenAdJustShown(Date.now()), true);

    ads.prepareFullScreenAd();
    assert.equal(fake.ads.length, 1, 'none is loaded that the rules would not let show');
  });

  test('an ad that has not loaded is never waited for', async () => {
    await ads.startAds();
    ads.prepareFullScreenAd();
    await ads.showAdAfterPlayer(leaving);
    assert.equal(last().shows, 0);
    assert.equal(useAdsStore.getState().breaks, 2);
  });

  test('not while something plays on', async () => {
    await readyToShow();
    await ads.showAdAfterPlayer({ ...leaving, stillPlaying: true });
    assert.equal(last().shows, 0);
    assert.equal(useAdsStore.getState().breaks, 1);
  });

  test('an ad that fails to show lets the user go on and is not counted', async () => {
    await readyToShow();
    fake.showFails = true;
    await ads.showAdAfterPlayer(leaving);
    assert.equal(useAdsStore.getState().shownToday, 0);
  });

  test('an ad that never opens is given up after three seconds', async () => {
    await readyToShow();
    mock.timers.enable({ apis: ['setTimeout'] });
    const exit = ads.showAdAfterPlayer(leaving);
    await flush();
    mock.timers.tick(3_000);
    await exit;
    assert.equal(last().destroyed, true);
  });

  test('back in VidoraX without the ad having said it closed: the user goes on', async () => {
    await readyToShow();
    mock.timers.enable({ apis: ['setTimeout'] });
    const exit = ads.showAdAfterPlayer(leaving);
    await flush();
    last().emit('opened');
    for (const listener of fake.appListeners) listener('active');
    mock.timers.tick(1_000);
    await exit;
    assert.equal(useAdsStore.getState().shownToday, 1);
  });

  test('a tapped ad leads out of the app: App Lock locks', async () => {
    await readyToShow();
    const exit = ads.showAdAfterPlayer(leaving);
    await flush();
    last().emit('opened');
    last().emit('clicked');
    assert.equal(fake.locks, 1);
    last().emit('closed');
    await exit;
  });
});

describe('the ad on coming back to VidoraX', () => {
  const HOUR = 3_600_000;
  test('shows once, already loaded, and then not again that day', async () => {
    await ads.startAds();
    ads.prepareOpenAd();
    assert.equal(last().kind, 'appOpen');
    assert.equal(last().unit, REAL_AD_UNITS.appOpen);
    last().emit('loaded');
    await ads.showOpenAd(60_000);
    assert.equal(last().shows, 0, 'away for a minute only');
    const shown = ads.showOpenAd(HOUR);
    await flush();
    last().emit('opened');
    last().emit('closed');
    await shown;
    assert.equal(last().shows, 1);
    assert.equal(useAdsStore.getState().shownToday, 1);
    ads.prepareOpenAd();
    assert.equal(fake.ads.length, 1);
  });

  test('none loaded: nothing happens', async () => {
    await ads.startAds();
    ads.prepareOpenAd();
    await ads.showOpenAd(HOUR);
    assert.equal(last().shows, 0);
    assert.equal(useAdsStore.getState().shownToday, 0);
  });
});

test('a test build with an app ID of its own never asks for a real ad', async () => {
  fake.applicationId = 'com.vidorax.fast.adstest';
  await ads.startAds();
  ads.prepareFullScreenAd();
  assert.equal(last().unit, TEST_AD_UNITS.interstitial);
});

describe('the video for ad-free time', () => {
  const start = async (stillWanted = () => true) => {
    const result = ads.watchVideoForAdFreeTime(stillWanted);
    await flush();
    return { result };
  };

  test('watched to the end: no ads for four hours, and playing music waited', async () => {
    fake.playing = true;
    const { result } = await start();
    last().emit('rewarded_loaded');
    await flush();
    assert.equal(fake.paused, 1);
    last().emit('opened');
    last().emit('rewarded_earned_reward');
    last().emit('closed');
    assert.equal(await result, 'earned');
    const left = (useAdsStore.getState().adFreeUntil ?? 0) - Date.now();
    assert.ok(left > AD_FREE_MS - 5_000 && left <= AD_FREE_MS);
    ads.prepareFullScreenAd();
    assert.equal(fake.ads.length, 1, 'nothing more is loaded');
  });

  test('closed early: nothing changes', async () => {
    const { result } = await start();
    last().emit('rewarded_loaded');
    await flush();
    last().emit('opened');
    last().emit('closed');
    assert.equal(await result, 'closed_early');
    assert.equal(useAdsStore.getState().adFreeUntil, null);
  });

  test('no video to be had is said, not waited for', async () => {
    const { result } = await start();
    last().emit('error');
    assert.equal(await result, 'unavailable');
  });

  test('it does not start over a screen the user went to while it loaded', async () => {
    const { result } = await start(() => false);
    last().emit('rewarded_loaded');
    assert.equal(await result, 'left');
    assert.equal(last().shows, 0);
  });
});
