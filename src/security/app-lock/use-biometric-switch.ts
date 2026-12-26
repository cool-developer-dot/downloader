import { useCallback } from 'react';

import { useTranslation } from '@/localization';

import { useAppLockStore } from './app-lock.store';
import { useBiometricUnlockPrefs } from './biometric-prefs-store';
import { showsBiometricSetting } from './biometric-unlock';
import { promptBiometrics, useBiometricAvailability } from './use-biometric-unlock';

/** "Unlock with fingerprint or face" as a switch. Turning it on asks for the biometric once, so it is known to work. */
export function useBiometricSwitch(): { offered: boolean; on: boolean; change: (next: boolean) => void } {
  const { t } = useTranslation();
  const appLockEnabled = useAppLockStore((state) => state.isEnabled);
  const isBusy = useAppLockStore((state) => state.isBusy);
  const on = useBiometricUnlockPrefs((state) => state.enabled);
  const available = useBiometricAvailability();
  const change = useCallback(
    (next: boolean) => {
      if (isBusy) return;
      if (!next) {
        useBiometricUnlockPrefs.getState().setEnabled(false);
        return;
      }
      void promptBiometrics({ promptMessage: t('appLock.biometricConfirmPrompt'), cancelLabel: t('common.cancel') }).then((outcome) => {
        if (outcome === 'success') useBiometricUnlockPrefs.getState().setEnabled(true);
      });
    },
    [isBusy, t],
  );
  return { offered: showsBiometricSetting({ appLockEnabled, available }), on, change };
}
