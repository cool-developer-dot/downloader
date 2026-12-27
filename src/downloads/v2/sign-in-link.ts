/** The app's own parts of `signInToLink`: the engine, the sign-in dialog, the Downloads list and the short messages. */

import * as ReactNative from 'react-native';

import { translate } from '@/localization/translate';
import { useDownloadsStore } from '@/store/downloads';

import { getV2Engine } from './engine-port';
import { signInToLink, type SignedInLink, type SignInDownloadOutcome } from './sign-in-download';

const MESSAGES = {
  started: 'downloadSignIn.started',
  insecure: 'downloadSignIn.notSecure',
  failed: 'downloadSignIn.failed',
  already_downloading: 'downloads.alreadyDownloadingToast',
  already_downloaded: 'downloads.alreadyDownloadedToast',
} as const;

function announceOutcome(outcome: SignInDownloadOutcome): void {
  if (outcome === 'cancelled' || outcome === 'not_needed') return;
  const message = translate(MESSAGES[outcome]);
  if (ReactNative.Platform.OS === 'android') {
    ReactNative.ToastAndroid.show(message, ReactNative.ToastAndroid.SHORT);
  }
  ReactNative.AccessibilityInfo.announceForAccessibility(message);
}

/** `silent`: only a saved login, no dialog and no message (Batch Add). */
export function downloadWithSignIn(url: string, options: { userAgent?: string | null; silent?: boolean } = {}): Promise<SignedInLink> {
  return signInToLink(url, {
    engine: getV2Engine(),
    applyEntries: (entries) => useDownloadsStore.getState().applyEngineEntries(entries),
    notify: announceOutcome,
    ...options,
  });
}
