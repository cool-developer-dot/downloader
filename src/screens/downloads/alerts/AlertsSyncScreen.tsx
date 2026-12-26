import { memo, useCallback, useMemo, useState } from 'react';
import { Linking } from 'react-native';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';

import { GuideScreen, type GuideBindings, type GuideExtra } from '@/guide';
import { useTranslation } from '@/localization';
import { isRemoteControlAvailable } from '@/remote/remote-control';
import { useQueueBackup } from '@/screens/download-history/useQueueBackup';
import { CloudSettingsSection } from '@/screens/settings/download-settings/CloudSettingsSection';
import { LightSheet } from '@/screens/settings/download-settings/light/LightSheet';
import { useNotAvailableYet } from '@/screens/settings/download-settings/light/useNotAvailableYet';
import { openRemoteControl } from '@/screens/settings/feature-enable/open-remote-control';
import { useDownloadSettingsScreen } from '@/screens/settings/download-settings/useDownloadSettingsScreen';
import { selectSettingsView, useSettingsStore } from '@/store/settings';

/**
 * Guide screen 17 "Alerts & sync": the queue to another phone (#510), send to the computer (#511), the user's cloud
 * app (#512/#513/#507) and Android's battery exemption list; then the progress notification with its OS permission and
 * the Simple / Advanced settings view (#516/#517). Sound, vibrate and the widgets are on Notifications & widgets.
 */
export const AlertsSyncScreen = memo(function AlertsSyncScreen() {
  const { t } = useTranslation();
  const notYet = useNotAvailableYet();
  const { settings, notificationEffective, setNotifications, openNotificationSettings } = useDownloadSettingsScreen();
  const settingsView = useSettingsStore(selectSettingsView);
  const backup = useQueueBackup();
  const [syncSheet, setSyncSheet] = useState(false);
  const [cloudSheet, setCloudSheet] = useState(false);

  const showPermissionRequired =
    settings.notificationsEnabled && notificationEffective != null && !notificationEffective.permissionGranted;

  // Android's own "Battery optimization" list: VidoraX never asks for the restricted exemption permission.
  const openBatterySettings = useCallback(() => {
    void Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS').catch(() => {
      void Linking.openSettings().catch(() => notYet());
    });
  }, [notYet]);

  const openSendToDevice = useCallback(() => (isRemoteControlAvailable() ? openRemoteControl() : notYet()), [notYet]);

  const syncActions = useMemo<ActionSheetItem[]>(() => {
    const items: ActionSheetItem[] = [];
    if (backup.canSendQueue) {
      items.push({
        id: 'send',
        label: t('queueBackup.send'),
        icon: 'cellphone-arrow-down',
        onPress: () => {
          setSyncSheet(false);
          if (backup.exportCount > 0 && !backup.busy) backup.sendQueue();
        },
      });
    }
    items.push({
      id: 'import',
      label: t('queueBackup.import'),
      icon: 'import',
      onPress: () => {
        setSyncSheet(false);
        if (!backup.busy) backup.importQueue();
      },
    });
    return items;
  }, [backup, t]);

  const bindings: GuideBindings<17> = {
    xCrossDeviceSync: {
      onPress: () => setSyncSheet(true),
      note: backup.exportCount > 0 ? t('queueBackup.exportHint', { count: backup.exportCount }) : t('lightAlerts.crossDeviceSyncSub'),
      testID: 'downloads-alerts-sync',
    },
    xSendToDevice: { onPress: openSendToDevice, note: t('lightAlerts.sendToDeviceSub'), testID: 'downloads-alerts-send' },
    xSaveAutoUploadToCloud: { onPress: () => setCloudSheet(true), note: t('lightDownloadSettings.cloudSub'), testID: 'downloads-alerts-cloud-save' },
    xBatteryExemption: { onPress: openBatterySettings, note: t('lightAlerts.batteryExemptionSub'), testID: 'downloads-alerts-battery' },
  };
  const other: GuideExtra[] = [
    {
      id: 'downloads-alerts-notifications',
      label: t('lightAlerts.progressNotifications'),
      value: settings.notificationsEnabled,
      onChange: (value) => void setNotifications(value),
    },
  ];
  if (showPermissionRequired) {
    other.push({
      id: 'downloads-alerts-permission',
      label: t('settings.notificationsPermissionRequired'),
      note: t('settings.notificationsPermissionHint'),
      onPress: () => void openNotificationSettings(),
      hint: t('settings.openSystemSettings'),
    });
  }
  other.push({
    id: 'downloads-alerts-mode-beginner',
    label: t('guideNotes.beginnerMode'),
    note: t('lightDownloadSettings.simpleHint'),
    value: settingsView === 'simple',
    onChange: (value) => useSettingsStore.getState().updateSetting('settingsView', value ? 'simple' : 'advanced'),
  });

  return (
    <GuideScreen screen={17} bindings={bindings} other={other} testID="downloads-alerts-screen">
      <ActionSheetModal
        visible={syncSheet}
        onClose={() => setSyncSheet(false)}
        title={t('lightAlerts.crossDeviceSync')}
        subtitle={backup.exportCount > 0 ? t('queueBackup.exportHint', { count: backup.exportCount }) : t('queueBackup.exportNothing')}
        actions={syncActions}
        testID="downloads-alerts-sync-sheet"
      />
      <LightSheet visible={cloudSheet} title={t('cloud.section')} onClose={() => setCloudSheet(false)} testID="downloads-alerts-cloud-sheet">
        <CloudSettingsSection index={0} />
      </LightSheet>
    </GuideScreen>
  );
});
