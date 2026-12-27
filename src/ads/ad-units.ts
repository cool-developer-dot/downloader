/**
 * The ad units of VidoraX, from the AdMob console (Apps → VidoraX → Ad units). An empty one is simply off: that kind of
 * ad, and whatever offers it, does not appear. The app ID is in `app.json` → `react-native-google-mobile-ads`.
 *
 * Never tap real ads in your own app: Google closes AdMob accounts for that. So only the app from Google Play shows real
 * ads; a development build, or a test build with an app ID of its own, shows Google's test ads in the same places.
 */

export type AdUnit = 'banner' | 'interstitial' | 'appOpen' | 'rewarded';

export const REAL_AD_UNITS: Readonly<Record<AdUnit, string>> = {
  banner: 'ca-app-pub-2502329697902383/1466947689',
  interstitial: 'ca-app-pub-2502329697902383/8296929319',
  appOpen: 'ca-app-pub-2502329697902383/2351990574',
  rewarded: '',
};

/** Google's public test units for Android: https://developers.google.com/admob/android/test-ads */
export const TEST_AD_UNITS: Readonly<Record<AdUnit, string>> = {
  banner: 'ca-app-pub-3940256099942544/9214589741',
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  appOpen: 'ca-app-pub-3940256099942544/9257395921',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
};

export const PLAY_APPLICATION_ID = 'com.vidorax.fast.videodownloader';

/** The unit to ask for, or null when VidoraX has none of this kind. */
export function adUnitId(unit: AdUnit, test: boolean): string | null {
  if (!REAL_AD_UNITS[unit]) return null;
  return test ? TEST_AD_UNITS[unit] : REAL_AD_UNITS[unit];
}
