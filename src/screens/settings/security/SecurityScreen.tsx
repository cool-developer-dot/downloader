import { memo, useState } from 'react';

import { showAppDialog } from '@/components/modals/app-dialog';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings, type GuideExtra } from '@/guide';
import { removeParentalPin, startKidsMode, useKidsMode, type KidsFolder } from '@/kids/kids-mode';
import { useParentalPin } from '@/kids/use-parental-pin';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { formatDuration, setKidLock, useKidLock, useLimitState } from '@/player/engine/sleep-limits';
import { setBlockScreenCapture, useBlockScreenCapture } from '@/privacy/screen-capture-preference';
import { announce } from '@/screens/files/announce';
import { askChoice, folderChoices } from '@/screens/files/ask';
import { DailyLimitSheet } from '@/screens/player/engine/SleepLimitSheets';
import { protections } from '@/screens/private/protections';
import { AppLockDataLossWarning } from '@/screens/security/AppLockDataLossWarning';
import { useAppLockStore } from '@/security/app-lock';
import { useBiometricSwitch } from '@/security/app-lock/use-biometric-switch';

import { setBlockScreenshots, useSecuritySettings } from './security-settings';

const EVERY_FOLDER = 'all';

/**
 * Guide screen 64 "Security": App lock with its PIN, screenshots, and what a parent sets for a child. The app's other
 * protections (fingerprint, recovery code, always-on encryption…) follow under Other options.
 */
export const SecurityScreen = memo(function SecurityScreen() {
  const { t } = useTranslation();
  const locked = useAppLockStore((s) => s.isEnabled);
  const busy = useAppLockStore((s) => s.isBusy);
  const biometric = useBiometricSwitch();
  const { blockScreenshots } = useSecuritySettings();
  const blockCapture = useBlockScreenCapture();
  const kidLock = useKidLock();
  const limit = useLimitState();
  const parentalPin = useKidsMode((state) => state.pin !== null);
  const parent = useParentalPin();
  const [limitOpen, setLimitOpen] = useState(false);
  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f712: { value: kidLock, onChange: setKidLock, text: t('playerEngine.kidLockSub') },
  });
  const onOff = (on: boolean) => t(on ? 'common.on' : 'common.off');

  // Off runs the setup, on runs the disable flow (which asks for the PIN).
  const appLock = () => navigation.push(locked ? routePaths.appLockDisable : routePaths.appLockSetup);

  const startKids = async () => {
    const sure = await showAppDialog({
      title: t('guide.f688'),
      message: t('settingsGuide.kidsText'),
      confirmLabel: t('settingsGuide.kidsChoose'),
      cancelLabel: t('common.cancel'),
      variant: 'warning',
    });
    if (!sure) return;
    if (!parentalPin && !(await parent.create())) return;
    const folders = await folderChoices();
    const picked = await askChoice({
      title: t('settingsGuide.kidsWhat'),
      options: [{ value: EVERY_FOLDER, label: t('settingsGuide.kidsAll') }, ...folders],
    });
    if (!picked) return;
    const folder: KidsFolder | null = picked === EVERY_FOLDER ? null : { id: picked, name: folders.find((entry) => entry.value === picked)?.label ?? '' };
    startKidsMode(folder);
  };

  const changeParentalPin = async () => {
    if (!parentalPin) {
      if (await parent.create()) announce(t('settingsGuide.pinSaved'));
      return;
    }
    if (!(await parent.check())) return;
    const next = await askChoice({
      title: t('guide.f690'),
      options: [
        { value: 'change', label: t('settingsGuide.pinChange') },
        { value: 'remove', label: t('settingsGuide.pinRemove') },
      ],
    });
    if (next === 'change' && (await parent.create())) announce(t('settingsGuide.pinSaved'));
    if (next === 'remove') {
      removeParentalPin();
      announce(t('settingsGuide.pinRemoved'));
    }
  };

  const bindings: GuideBindings<64> = {
    xAppLock: { onPress: appLock, value: onOff(locked), note: t('fileManager.appLockSub'), disabled: busy },
    xLockAfter: {
      onPress: info('xLockAfter', 'settingsGuide.lockAfterText'),
      value: locked ? t('fileManager.lockAfterImmediately') : t('common.off'),
    },
    xChangePin: {
      onPress: () => navigation.push(locked ? routePaths.appLockChangePin : routePaths.appLockSetup),
      note: locked ? t('settings.changePinHint') : t('privateVault.setUpAppLock'),
      disabled: busy,
    },
    f916: { value: blockScreenshots, onChange: setBlockScreenshots, note: t('fileManager.blockScreenshotsHint') },
    f689: { value: blockCapture, onChange: setBlockScreenCapture, note: t('privacyBackup.blockCaptureHint') },
    f688: { onPress: () => void startKids(), note: t('settingsGuide.kidsNote') },
    f690: {
      onPress: () => void changeParentalPin(),
      value: onOff(parentalPin),
      note: t('settingsGuide.pinNote'),
    },
    f712: switches.row('f712'),
    f730: {
      onPress: () => setLimitOpen(true),
      value: limit.dailyMinutes > 0 ? t('playerEngine.limitValue', { time: formatDuration(t, limit.dailyMinutes) }) : t('playerEngine.limitOff'),
    },
  };
  const other: GuideExtra[] = [
    ...(locked && biometric.offered
      ? [{ id: 'security-biometric', icon: 'fingerprint' as const, label: t('appLock.biometricSetting'), note: t('appLock.biometricSettingHint'), value: biometric.on, onChange: biometric.change, disabled: busy }]
      : []),
    ...(locked
      ? [{ id: 'security-recovery', icon: 'key' as const, label: t('settings.generateRecoveryCode'), note: t('settings.generateRecoveryCodeHint'), onPress: () => navigation.push(routePaths.appLockRotateRecovery) }]
      : []),
    ...protections(t).map(({ key, icon, title, hint }) => ({ id: `security-${key}`, icon, label: title, note: hint, value: true, onChange: () => undefined, disabled: true })),
  ];

  return (
    <GuideScreen screen={64} bindings={bindings} other={other} testID="security-screen">
      <AppLockDataLossWarning compact testID="security-data-loss-warning" />
      {switches.sheet}
      {infoSheet}
      {parent.sheet}
      <DailyLimitSheet visible={limitOpen} onClose={() => setLimitOpen(false)} />
    </GuideScreen>
  );
});
