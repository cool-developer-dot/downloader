import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { translate } from '@/localization';

/** A short toast, also spoken by TalkBack. */
export function notify(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

/** A control whose native part is missing on this phone: says so instead of doing nothing. */
export function notifyNotAvailableYet(): void {
  notify(translate('common.notSupportedHere'));
}
