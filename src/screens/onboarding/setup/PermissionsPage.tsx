import { memo, useEffect, useState, type ReactNode } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';

import { showAppDialog } from '@/components/modals/app-dialog';
import { ensureDownloadNotificationPermission } from '@/downloads/v2/notification-permission';
import type { GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { ensureDeviceVideoPermission } from '@/player/device-media-permission';
import { selectClipboardMonitor, useSettingsStore } from '@/store/settings';
import { openPhoneSettings } from '@/utils/phone-settings';

import { SetupPage } from './SetupPage';

type Granted = { storage: boolean; notifications: boolean };

async function readGranted(): Promise<Granted> {
  const { PERMISSIONS, check } = { PERMISSIONS: PermissionsAndroid.PERMISSIONS, check: PermissionsAndroid.check.bind(PermissionsAndroid) };
  const has = (name: Parameters<typeof PermissionsAndroid.check>[0] | undefined) => (name ? check(name).catch(() => false) : Promise.resolve(true));
  const api = Number(Platform.Version);
  const [storage, notifications] = await Promise.all([has(api >= 33 ? PERMISSIONS.READ_MEDIA_VIDEO : PERMISSIONS.READ_EXTERNAL_STORAGE), has(api >= 33 ? PERMISSIONS.POST_NOTIFICATIONS : undefined)]);
  return { storage, notifications };
}

/** Guide screen 32 "Permissions": each is asked only when its row is tapped, and VidoraX works without any of them. */
export const PermissionsPage = memo(function PermissionsPage({ footer }: { footer?: ReactNode }) {
  const { t } = useTranslation();
  const clipboard = useSettingsStore(selectClipboardMonitor);
  const [granted, setGranted] = useState<Granted>({ storage: false, notifications: false });
  useEffect(() => {
    let live = true;
    const read = () => void readGranted().then((next) => live && setGranted(next));
    read();
    // Android's own pages answer when the user comes back.
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && read());
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  const ask = (work: () => Promise<unknown>) => () => void work().finally(() => void readGranted().then(setGranted));
  const explain = (title: TranslationKey, message: TranslationKey, confirm: TranslationKey) =>
    showAppDialog({ title: t(title), message: t(message), confirmLabel: t(confirm), cancelLabel: t('common.close') });

  const bindings: GuideBindings<32> = {
    xStorageAccess: { onPress: ask(() => ensureDeviceVideoPermission({ force: true })), selected: granted.storage, note: t('settingsGuide.askStorage') },
    xNotifications: { onPress: ask(ensureDownloadNotificationPermission), selected: granted.notifications, note: t('settingsGuide.askNotifications') },
    xBatteryExemption: {
      onPress: () =>
        void explain('guide.xBatteryExemption', 'settingsGuide.batteryText', 'common.open').then((yes) => {
          if (yes) void openPhoneSettings('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
        }),
      note: t('settingsGuide.askBattery'),
    },
    xClipboardMonitor: { onPress: () => useSettingsStore.getState().updateSetting('clipboardMonitor', !clipboard), selected: clipboard, note: t('settingsGuide.askClipboard') },
    xCamera: {
      onPress: () => void explain('guide.xCamera', 'settingsGuide.cameraText', 'common.ok'),
      note: t('settingsGuide.askCamera'),
    },
  };
  return <SetupPage screen={32} subtitle={t('settingsGuide.permissionsText')} bindings={bindings} footer={footer} testID="onboarding-permissions" />;
});
