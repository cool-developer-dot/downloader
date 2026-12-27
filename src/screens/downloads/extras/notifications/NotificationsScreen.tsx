import { memo, useCallback } from 'react';
import { View } from 'react-native';

import { DsCard, DsIcon, DsProgressBar, DsText } from '@/design';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { formatTransferSpeed } from '@/screens/downloads/utils/download-format';
import { useDownloadsStore, type DownloadsStore } from '@/store/downloads';
import {
  selectNotificationSilent,
  selectNotificationSound,
  selectNotificationVibrate,
  useSettingsStore,
} from '@/store/settings';

import { getVidoraPlayer } from '@modules/vidorax-media';

import { fraction, joinDots } from '../shared/format';
import { toast } from '../shared/toast';
import { explainFloatingWidget } from '../shared/floating-widget';

/** The download the progress notification shows: the first one downloading now. */
function activeDownloadId(state: Pick<DownloadsStore, 'orderedIds' | 'itemsById'>): string | null {
  return state.orderedIds.find((id) => state.itemsById[id]?.status === 'DOWNLOADING') ?? null;
}

/**
 * Guide screen 47 "Notifications & widgets": a preview of the live progress notification, the H16 alert options
 * (sound, vibrate, silent mode) and the home widget (H22: Android places it from the launcher).
 */
export const NotificationsScreen = memo(function NotificationsScreen() {
  const { t, rtl } = useTranslation();
  const activeId = useDownloadsStore(activeDownloadId);
  const active = useDownloadsStore((s) => (activeId ? (s.itemsById[activeId] ?? null) : null));
  const transfer = useDownloadsStore((s) => (activeId ? (s.transferById[activeId] ?? null) : null));
  const sound = useSettingsStore(selectNotificationSound);
  const vibrate = useSettingsStore(selectNotificationVibrate);
  const silent = useSettingsStore(selectNotificationSilent);

  const addWidget = useCallback(() => {
    toast(t('lightNotifications.addWidgetFromLauncher'));
  }, [t]);

  /** Android asks where to put it; a launcher without that question gets the words instead. */
  const addMusicWidget = async () => {
    const asked = await Promise.resolve(getVidoraPlayer()?.addMusicWidget?.()).catch(() => false);
    if (!asked) toast(t('lightNotifications.musicWidgetFromLauncher'));
  };

  const update = useSettingsStore.getState().updateSetting;
  const percent = active ? Math.round(fraction(active.progress) * 100) : null;
  const title = active ? joinDots([t('common.brand'), `${percent}%`]) : t('common.brand');
  const line = active
    ? joinDots([active.title?.trim() || active.fileName?.trim(), formatTransferSpeed(transfer?.bytesPerSecond ?? null)])
    : t('lightNotifications.noActiveDownload');

  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f452: {
      value: sound && !silent,
      onChange: (value) => update('notificationSound', value),
      text: silent ? t('guideNotes.silentIsOn') : t('downloadNotifyOptions.soundHint'),
      disabled: silent,
    },
  });
  const bindings: GuideBindings<47> = {
    f452: { ...switches.row('f452'), testID: 'notifications-sound' },
    f453: {
      value: vibrate && !silent,
      onChange: (value) => update('notificationVibrate', value),
      disabled: silent,
      note: silent ? t('guideNotes.silentIsOn') : undefined,
      testID: 'notifications-vibrate',
    },
    f457: { value: silent, onChange: (value) => update('notificationSilent', value), testID: 'notifications-silent' },
    f456: { onPress: info('f456', 'lightNotifications.addWidgetFromLauncher'), testID: 'notifications-widget' },
    f660: { onPress: () => void addMusicWidget(), testID: 'notifications-music-widget' },
    xFloatingWidget: { onPress: () => explainFloatingWidget(addWidget), testID: 'notifications-floating' },
  };

  return (
    <GuideScreen
      screen={47}
      bindings={bindings}
      testID="notifications-screen"
      before={
        <DsCard testID="notifications-preview">
          <View accessible accessibilityLabel={`${t('lightNotifications.previewA11y')}: ${title}, ${line}`}>
            <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 8 }}>
              <DsIcon name="download" size={18} color="textPrimary" strokeWidth={1.8} />
              <DsText variant="cardTitle" numberOfLines={1} style={{ flex: 1 }}>
                {title}
              </DsText>
            </View>
            <DsText variant="body" numberOfLines={1} style={{ marginTop: 4 }} testID="notifications-preview-line">
              {line}
            </DsText>
            {active ? (
              <>
                <DsProgressBar progress={fraction(active.progress)} style={{ marginTop: 12 }} />
                <View style={{ flexDirection: rtl.rowDirection, justifyContent: 'space-between', marginTop: 8 }}>
                  <DsText variant="rowValue">{t('common.pause')}</DsText>
                  <DsText variant="rowValue">{t('common.cancel')}</DsText>
                </View>
              </>
            ) : null}
          </View>
        </DsCard>
      }>
      {switches.sheet}
      {infoSheet}
    </GuideScreen>
  );
});
