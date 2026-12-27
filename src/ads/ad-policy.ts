/**
 * When VidoraX may show a full-screen ad, and what a watched video gives. Pure and local, like the review policy.
 *
 * The rules keep to Google's (AdMob "Disallowed interstitial implementations", Play "Better Ads Experiences"): never at
 * app start or exit, never while the user does something, at most one for every two natural breaks, and never two in a
 * row. The limits on top of that are VidoraX's own, so that ads stay rare enough not to disturb.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Someone who has just installed VidoraX (or just got the version with ads) sees no full-screen ad for a day. */
export const NEW_USER_GRACE_MS = 24 * HOUR;
export const FULL_SCREEN_GAP_MS = 15 * MINUTE;
/** Both kinds together: after the player, and on coming back to VidoraX. */
export const FULL_SCREEN_PER_DAY = 3;
/** Google's own limit: no more than one interstitial for every two user actions. */
export const BREAKS_PER_AD = 2;
/** A video that was open for less than this was only looked into: leaving it is no natural break. */
export const MIN_PLAYER_MS = MINUTE;

/** An ad on coming back to VidoraX: only after a real absence, and once a day at most. */
export const OPEN_AD_MIN_AWAY_MS = 30 * MINUTE;

/** What one watched video gives, and the most that can be collected. */
export const AD_FREE_MS = 4 * HOUR;
export const AD_FREE_MAX_MS = 24 * HOUR;

export type AdsState = {
  /** When this install first ran a version with ads. */
  firstSeenAt: number | null;
  lastFullScreenAt: number | null;
  /** The local day `shownToday` belongs to. */
  day: string;
  shownToday: number;
  /** Natural breaks since the last full-screen ad. */
  breaks: number;
  adFreeUntil: number | null;
  /** The local day an ad last showed on coming back to VidoraX. */
  openAdDay: string;
};

export const INITIAL_ADS_STATE: AdsState = {
  firstSeenAt: null,
  lastFullScreenAt: null,
  day: '',
  shownToday: 0,
  breaks: 0,
  adFreeUntil: null,
  openAdDay: '',
};

const time = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
const count = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0);

export function normalizeAdsState(value: unknown): AdsState {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<AdsState>;
  return {
    firstSeenAt: time(raw.firstSeenAt),
    lastFullScreenAt: time(raw.lastFullScreenAt),
    day: typeof raw.day === 'string' ? raw.day : '',
    shownToday: count(raw.shownToday),
    breaks: count(raw.breaks),
    adFreeUntil: time(raw.adFreeUntil),
    openAdDay: typeof raw.openAdDay === 'string' ? raw.openAdDay : '',
  };
}

export function localDay(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** Ad-free time left. A phone clock set back can't stretch it past the most that can be collected. */
export function adFreeLeft(state: AdsState, now: number): number {
  return Math.min(AD_FREE_MAX_MS, Math.max(0, (state.adFreeUntil ?? 0) - now));
}

export type FullScreenBlocker = 'ad_free' | 'new_user' | 'too_soon' | 'daily_limit' | 'few_breaks' | 'short_absence' | 'opened_today';

/** What holds for every full-screen ad. */
function sharedBlocker(state: AdsState, now: number): FullScreenBlocker | null {
  if (adFreeLeft(state, now) > 0) return 'ad_free';
  if (state.firstSeenAt == null || now - state.firstSeenAt < NEW_USER_GRACE_MS) return 'new_user';
  // A clock set back counts as "too soon", never as permission.
  if (state.lastFullScreenAt != null && now - state.lastFullScreenAt < FULL_SCREEN_GAP_MS) return 'too_soon';
  if (state.day === localDay(now) && state.shownToday >= FULL_SCREEN_PER_DAY) return 'daily_limit';
  return null;
}

/** Why no full-screen ad may show after the player now, or null when one may. */
export function fullScreenBlocker(state: AdsState, now: number): FullScreenBlocker | null {
  return sharedBlocker(state, now) ?? (state.breaks < BREAKS_PER_AD ? 'few_breaks' : null);
}

/** The same for the ad on coming back to VidoraX after `awayMs`. */
export function openAdBlocker(state: AdsState, now: number, awayMs: number): FullScreenBlocker | null {
  if (awayMs < OPEN_AD_MIN_AWAY_MS) return 'short_absence';
  if (state.openAdDay === localDay(now)) return 'opened_today';
  return sharedBlocker(state, now);
}

/** Worth loading an ad for the break ahead: every rule holds, counting that break too. */
export function worthLoading(state: AdsState, now: number): boolean {
  return fullScreenBlocker(recordBreak(state), now) === null;
}

export const recordBreak = (state: AdsState): AdsState => ({ ...state, breaks: state.breaks + 1 });

export function recordFullScreenAd(state: AdsState, now: number): AdsState {
  const day = localDay(now);
  return { ...state, lastFullScreenAt: now, day, shownToday: state.day === day ? state.shownToday + 1 : 1, breaks: 0 };
}

export const recordOpenAd = (state: AdsState, now: number): AdsState => ({ ...recordFullScreenAd(state, now), openAdDay: localDay(now) });

/** A video is offered only while its whole reward still fits. */
export const canEarnAdFree = (state: AdsState, now: number): boolean => adFreeLeft(state, now) + AD_FREE_MS <= AD_FREE_MAX_MS;

export const recordAdFree = (state: AdsState, now: number): AdsState => ({
  ...state,
  adFreeUntil: now + Math.min(AD_FREE_MAX_MS, adFreeLeft(state, now) + AD_FREE_MS),
});

export type PlayerExit = {
  /** False in Kids mode and after a private video: no ads there at all. */
  adsAllowed: boolean;
  /** Playing on in the mini player, in the background, in a small window or on the TV: an ad would talk over it. */
  stillPlaying: boolean;
  failed: boolean;
  /** Opened from another app: the user goes back there, and an ad on the way out of VidoraX is not allowed. */
  fromOtherApp: boolean;
  openMs: number;
};

/** Leaving the Player is the app's one natural break: the video is over, or was stopped, and the list comes next. */
export const isNaturalBreak = (exit: PlayerExit): boolean =>
  exit.adsAllowed && !exit.stillPlaying && !exit.failed && !exit.fromOtherApp && exit.openMs >= MIN_PLAYER_MS;
