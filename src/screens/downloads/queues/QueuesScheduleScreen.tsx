import { memo, useCallback, useMemo, useState } from 'react';

import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { AFTER_DOWNLOAD_ACTIONS } from '@/downloads/v2/after-download';
import { formatMinuteOfDay, normalizeDownloadHours } from '@/downloads/v2/conditions';
import { GuideScreen, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { CONCURRENT_SEGMENT_OPTIONS } from '@/screens/settings/download-settings/constants';
import { DownloadHoursSheet } from '@/screens/settings/download-settings/light/DownloadHoursSheet';
import { useDownloadSettingsScreen } from '@/screens/settings/download-settings/useDownloadSettingsScreen';
import {
  selectAfterDownloadAction,
  selectDownloadHours,
  selectNotOnRoaming,
  selectOnlyWhileCharging,
  selectPauseOnLowBattery,
  useSettingsStore,
} from '@/store/settings';

import { AFTER_DOWNLOAD_HINTS, AFTER_DOWNLOAD_LABELS } from '../extras/shared/after-download-labels';

import { BandwidthPrioritySheet } from './BandwidthPrioritySheet';

type Sheet = 'queues' | 'hours' | 'after' | 'priority' | 'concurrent' | null;

/**
 * Guide screen 13 "Queues & schedule": the queues (the main one and the night one, #343), the download hours (F3) and
 * the smart rules the engine checks before a download runs.
 */
export const QueuesScheduleScreen = memo(function QueuesScheduleScreen() {
  const { t } = useTranslation();
  const { settings, hydrated, setWifiOnly, setMaxConcurrent } = useDownloadSettingsScreen();
  const hours = normalizeDownloadHours(useSettingsStore(selectDownloadHours));
  const notOnRoaming = useSettingsStore(selectNotOnRoaming);
  const pauseOnLowBattery = useSettingsStore(selectPauseOnLowBattery);
  const onlyWhileCharging = useSettingsStore(selectOnlyWhileCharging);
  const afterDownload = useSettingsStore(selectAfterDownloadAction);
  const exitWhenDone = useSettingsStore((s) => s.exitWhenDone);
  const update = useSettingsStore.getState().updateSetting;
  const [sheet, setSheet] = useState<Sheet>(null);
  const close = useCallback(() => setSheet(null), []);
  const openHours = useCallback(() => setSheet('hours'), []);

  const switches = useGuideSwitches({
    f358: { value: exitWhenDone, onChange: (value) => update('exitWhenDone', value), text: t('downloadTuning.exitWhenDoneHint') },
  });

  const bindings: GuideBindings<13> = {
    f343: { onPress: () => setSheet('queues'), testID: 'downloads-queues-main' },
    f351: {
      value: hours.enabled,
      onChange: (enabled) => update('downloadHours', normalizeDownloadHours({ ...hours, enabled })),
      note: t('settings.downloadHoursHint'),
      testID: 'downloads-queues-scheduled',
    },
    f352: {
      onPress: openHours,
      value:
        hours.startMinute === hours.endMinute
          ? t('guideNotes.allDay')
          : `${formatMinuteOfDay(hours.startMinute)} – ${formatMinuteOfDay(hours.endMinute)}`,
      testID: 'downloads-queues-hours',
    },
    f360: {
      onPress: openHours,
      value: hours.days.length === 7 ? t('guideNotes.everyDay') : t('guideNotes.daysCount', { count: hours.days.length }),
      testID: 'downloads-queues-weekly',
    },
    f354: { value: notOnRoaming, onChange: (value) => update('notOnRoaming', value), testID: 'downloads-queues-roaming' },
    f355: { value: pauseOnLowBattery, onChange: (value) => update('pauseOnLowBattery', value), testID: 'downloads-queues-low-battery' },
    f356: { value: onlyWhileCharging, onChange: (value) => update('onlyWhileCharging', value), testID: 'downloads-queues-charging' },
    f358: { ...switches.row('f358'), testID: 'downloads-queues-exit' },
    f361: { onPress: () => setSheet('after'), value: t(AFTER_DOWNLOAD_LABELS[afterDownload]), testID: 'downloads-queues-after' },
    f346: { onPress: () => setSheet('priority'), testID: 'downloads-queues-priority' },
  };

  const queueActions = useMemo<ActionSheetItem[]>(
    () => [
      {
        id: 'main',
        label: `${t('lightQueues.mainQueue')} · ${t('lightQueues.maxAtOnce', { count: settings.maxConcurrentDownloads })}`,
        onPress: () => {
          close();
          navigation.push(routePaths.downloadQueue);
        },
      },
      {
        id: 'night',
        label: `${t('lightQueues.nightQueue')} · ${hours.enabled ? t('lightQueues.startsAt', { time: formatMinuteOfDay(hours.startMinute) }) : t('common.off')}`,
        onPress: openHours,
      },
    ],
    [close, hours.enabled, hours.startMinute, openHours, settings.maxConcurrentDownloads, t],
  );
  const afterOptions = useMemo(
    () => AFTER_DOWNLOAD_ACTIONS.map((value) => ({ value, label: t(AFTER_DOWNLOAD_LABELS[value]), description: t(AFTER_DOWNLOAD_HINTS[value]) })),
    [t],
  );
  const concurrentOptions = useMemo(() => CONCURRENT_SEGMENT_OPTIONS.map(({ value, label }) => ({ value, label })), []);

  return (
    <GuideScreen
      screen={13}
      bindings={bindings}
      testID="downloads-queues-screen"
      other={[
        {
          id: 'downloads-queues-wifi-only',
          label: t('lightQueues.wifiOnly'),
          value: settings.wifiOnly,
          onChange: (value) => void setWifiOnly(value),
          disabled: !hydrated,
        },
        {
          id: 'downloads-queues-concurrent',
          label: t('lightDownloadSettings.maxConcurrent'),
          value: String(settings.maxConcurrentDownloads),
          onPress: () => setSheet('concurrent'),
        },
      ]}>
      <ActionSheetModal visible={sheet === 'queues'} onClose={close} title={t('guide.f343')} actions={queueActions} testID="downloads-queues-sheet" />
      <DownloadHoursSheet visible={sheet === 'hours'} onClose={close} />
      <BandwidthPrioritySheet visible={sheet === 'priority'} onClose={close} />
      <ChoiceSheet
        visible={sheet === 'after'}
        title={t('guide.f361')}
        options={afterOptions}
        value={afterDownload}
        onSelect={(value) => update('afterDownloadAction', value)}
        onClose={close}
        testID="downloads-queues-after-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'concurrent'}
        title={t('lightDownloadSettings.maxConcurrent')}
        options={concurrentOptions}
        value={String(settings.maxConcurrentDownloads)}
        onSelect={(value) => void setMaxConcurrent(Number(value))}
        onClose={close}
        testID="downloads-queues-concurrent-sheet"
      />
      {switches.sheet}
    </GuideScreen>
  );
});
