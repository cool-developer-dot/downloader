import { useCallback } from 'react';
import { ToastAndroid } from 'react-native';

import { useTranslation } from '@/localization';

/** The fallback for a control whose native part is missing on this phone: says so instead of doing nothing. */
export function useNotYet(): () => void {
  const { t } = useTranslation();
  return useCallback(() => {
    ToastAndroid.show(t('common.notSupportedHere'), ToastAndroid.SHORT);
  }, [t]);
}
