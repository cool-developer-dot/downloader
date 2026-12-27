import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  AD_FREE_MAX_MS,
  AD_FREE_MS,
  adFreeLeft,
  canEarnAdFree,
  FULL_SCREEN_GAP_MS,
  FULL_SCREEN_PER_DAY,
  fullScreenBlocker,
  INITIAL_ADS_STATE,
  isNaturalBreak,
  MIN_PLAYER_MS,
  NEW_USER_GRACE_MS,
  normalizeAdsState,
  OPEN_AD_MIN_AWAY_MS,
  openAdBlocker,
  recordAdFree,
  recordBreak,
  recordFullScreenAd,
  recordOpenAd,
  worthLoading,
  type AdsState,
} from './ad-policy.ts';
import { adUnitId, REAL_AD_UNITS, TEST_AD_UNITS } from './ad-units.ts';

/** Midday, so that a few hours either way stay on the same local day. */
const NOW = new Date(2026, 11, 27, 12, 0, 0).getTime();
const HOUR = 3_600_000;
const settled: AdsState = { ...INITIAL_ADS_STATE, firstSeenAt: NOW - 30 * 24 * HOUR, breaks: 2 };

describe('full-screen ads', () => {
  test('may show for a settled user at the second natural break', () => {
    assert.equal(fullScreenBlocker(settled, NOW), null);
    assert.equal(fullScreenBlocker({ ...settled, breaks: 1 }, NOW), 'few_breaks');
  });

  test('never on the first day, nor before the first run was noted', () => {
    assert.equal(fullScreenBlocker({ ...settled, firstSeenAt: NOW - NEW_USER_GRACE_MS + 1 }, NOW), 'new_user');
    assert.equal(fullScreenBlocker({ ...settled, firstSeenAt: null }, NOW), 'new_user');
  });

  test('keep their distance, and a clock set back is no permission', () => {
    const shown = { ...recordFullScreenAd(settled, NOW), breaks: 5 };
    assert.equal(fullScreenBlocker(shown, NOW + FULL_SCREEN_GAP_MS - 1), 'too_soon');
    assert.equal(fullScreenBlocker(shown, NOW - 2 * HOUR), 'too_soon');
    assert.equal(fullScreenBlocker(shown, NOW + FULL_SCREEN_GAP_MS), null);
  });

  test('need two new breaks after each ad', () => {
    let state = recordFullScreenAd(settled, NOW);
    const later = NOW + FULL_SCREEN_GAP_MS;
    assert.equal(fullScreenBlocker(state, later), 'few_breaks');
    state = recordBreak(state);
    assert.equal(fullScreenBlocker(state, later), 'few_breaks');
    assert.equal(worthLoading(state, later), true, 'the next break is the second: load now');
    assert.equal(fullScreenBlocker(recordBreak(state), later), null);
  });

  test('stop at the daily limit and start again the next day', () => {
    let state = settled;
    for (let i = 0; i < FULL_SCREEN_PER_DAY; i += 1) {
      state = recordFullScreenAd(state, NOW + i * FULL_SCREEN_GAP_MS);
    }
    state = { ...state, breaks: 2 };
    assert.equal(fullScreenBlocker(state, NOW + HOUR), 'daily_limit');
    assert.equal(worthLoading(state, NOW + HOUR), false);
    assert.equal(fullScreenBlocker(state, NOW + 24 * HOUR), null);
    assert.equal(recordFullScreenAd(state, NOW + 24 * HOUR).shownToday, 1);
  });
});

describe('the ad on coming back to VidoraX', () => {
  const fresh = { ...settled, breaks: 0 };
  test('only after a real absence, and never on the first day', () => {
    assert.equal(openAdBlocker(fresh, NOW, OPEN_AD_MIN_AWAY_MS), null);
    assert.equal(openAdBlocker(fresh, NOW, OPEN_AD_MIN_AWAY_MS - 1), 'short_absence');
    assert.equal(openAdBlocker({ ...fresh, firstSeenAt: NOW - HOUR }, NOW, HOUR), 'new_user');
  });

  test('once a day', () => {
    const shown = recordOpenAd(fresh, NOW);
    assert.equal(openAdBlocker(shown, NOW + 5 * HOUR, HOUR), 'opened_today');
    assert.equal(openAdBlocker(shown, NOW + 24 * HOUR, HOUR), null);
  });

  test('shares the distance and the daily limit with the ad after the player', () => {
    const shown = { ...recordOpenAd(fresh, NOW), breaks: 2 };
    assert.equal(shown.shownToday, 1);
    assert.equal(fullScreenBlocker(shown, NOW + FULL_SCREEN_GAP_MS - 1), 'too_soon');
    let state = fresh;
    for (let i = 0; i < FULL_SCREEN_PER_DAY; i += 1) state = recordFullScreenAd(state, NOW + i * FULL_SCREEN_GAP_MS);
    assert.equal(openAdBlocker(state, NOW + 5 * HOUR, HOUR), 'daily_limit');
    assert.equal(openAdBlocker(recordAdFree(fresh, NOW), NOW, HOUR), 'ad_free');
  });
});

describe('a watched video', () => {
  test('stops all ads for its time, then they come back', () => {
    const state = recordAdFree(settled, NOW);
    assert.equal(fullScreenBlocker(state, NOW + AD_FREE_MS - 1), 'ad_free');
    assert.equal(fullScreenBlocker(state, NOW + AD_FREE_MS), null);
  });

  test('adds up to the most that can be collected; no video is offered when its reward would be cut', () => {
    let state = settled;
    let videos = 0;
    while (canEarnAdFree(state, NOW)) {
      const before = adFreeLeft(state, NOW);
      state = recordAdFree(state, NOW);
      assert.equal(adFreeLeft(state, NOW) - before, AD_FREE_MS);
      videos += 1;
    }
    assert.equal(videos, AD_FREE_MAX_MS / AD_FREE_MS);
  });

  test('a clock set back does not stretch it', () => {
    const state = recordAdFree(settled, NOW);
    assert.equal(adFreeLeft(state, NOW - 400 * 24 * HOUR), AD_FREE_MAX_MS);
  });
});

describe('leaving the player', () => {
  const exit = { adsAllowed: true, stillPlaying: false, failed: false, fromOtherApp: false, openMs: MIN_PLAYER_MS };
  test('is a natural break only when nothing plays on and the video was really watched', () => {
    assert.equal(isNaturalBreak(exit), true);
    assert.equal(isNaturalBreak({ ...exit, adsAllowed: false }), false);
    assert.equal(isNaturalBreak({ ...exit, stillPlaying: true }), false);
    assert.equal(isNaturalBreak({ ...exit, failed: true }), false);
    assert.equal(isNaturalBreak({ ...exit, fromOtherApp: true }), false);
    assert.equal(isNaturalBreak({ ...exit, openMs: MIN_PLAYER_MS - 1 }), false);
  });
});

describe('stored state and ad units', () => {
  test('damaged values fall back to "nothing yet"', () => {
    assert.deepEqual(normalizeAdsState(null), INITIAL_ADS_STATE);
    assert.deepEqual(normalizeAdsState({ firstSeenAt: 'x', shownToday: -3, breaks: 1.5, day: 7, adFreeUntil: Infinity }), INITIAL_ADS_STATE);
    assert.deepEqual(normalizeAdsState(settled), settled);
  });

  test('test builds get Google’s test ads in the places the real app has ads; a kind without an ID is off', () => {
    for (const unit of ['banner', 'interstitial', 'appOpen', 'rewarded'] as const) {
      const real = REAL_AD_UNITS[unit];
      if (real) {
        assert.match(real, /^ca-app-pub-\d{16}\/\d{10}$/);
        assert.ok(!real.includes('3940256099942544'));
        assert.equal(adUnitId(unit, false), real);
        assert.equal(adUnitId(unit, true), TEST_AD_UNITS[unit]);
      } else {
        assert.equal(adUnitId(unit, false), null);
        assert.equal(adUnitId(unit, true), null);
      }
    }
  });
});
