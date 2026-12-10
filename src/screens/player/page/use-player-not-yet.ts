import { useCallback } from 'react';
import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { useTranslation } from '@/localization';

/** A control whose native part is missing on this phone: "Not supported on this phone", shown and spoken. */
export function usePlayerNotYet(): () => void {
  const { t } = useTranslation();
  return useCallback(() => {
    const message = t('common.notSupportedHere');
    if (Platform.OS === 'android') {
      ToastAndroid.show(message, ToastAndroid.SHORT);
    }
    AccessibilityInfo.announceForAccessibility(message);
  }, [t]);
}

/** A short confirmation (Stopped, Jumped to 1:24): a toast, and spoken for TalkBack. */
export function announcePlayer(message: string): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  }
  AccessibilityInfo.announceForAccessibility(message);
}
