import { useCallback } from 'react';
import { ToastAndroid } from 'react-native';

import { useTranslation } from '@/localization';

/**
 * The fallback for a control whose native part this phone's build lacks (never on the Android app, where every
 * port exists): says so instead of doing nothing. A feature that is only off opens its switch (feature-enable).
 */
export function useNotAvailableYet(): () => void {
  const { t } = useTranslation();
  return useCallback(() => {
    ToastAndroid.show(t('common.notSupportedHere'), ToastAndroid.SHORT);
  }, [t]);
}
