import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ToastAndroid } from 'react-native';

import { useSaveLocationStore } from '@/downloads/v2/save-location-store';
import {
  BUFFER_KB_CHOICES,
  normalizeBufferKb,
  normalizeConnectionsPerFile,
  normalizeLowMemoryMode,
  normalizeWriteCacheKb,
  WRITE_CACHE_KB_CHOICES,
} from '@/downloads/v2/settings';
import { normalizeSpeedLimit, SPEED_LIMIT_CHOICES, speedLimitLabel } from '@/downloads/v2/speed-limit';
import { useSubtitleSettingsStore } from '@/downloads/v2/subtitle-store';
import { SUBTITLE_MODES, type SubtitleMode } from '@/downloads/v2/subtitles';
import { getTreeExportPort } from '@/downloads/v2/tree-export-port';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings, type GuideExtra } from '@/guide';
import { useTranslation } from '@/localization';
import type { TranslationKey } from '@/localization/types';
import { announce, pickSaveLocation } from '@/screens/downloads/add/add-download-actions';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { FeatureEnableBanner } from '@/screens/settings/feature-enable/FeatureEnableBanner';
import { selectConnectionsPerFile, selectDownloadSpeedLimit, selectSaveToGallery, useSettingsStore } from '@/store/settings';

import { CONNECTION_SEGMENT_OPTIONS } from './constants';
import { LightSheet } from './light/LightSheet';
import { useNotAvailableYet } from './light/useNotAvailableYet';
import { SaveLocationSettingsSection } from './SaveLocationSettingsSection';
import { useDownloadSettingsScreen } from './useDownloadSettingsScreen';

const SUBTITLE_MODE_KEYS: Record<SubtitleMode, TranslationKey> = {
  all: 'subtitles.modeAll',
  app_language: 'subtitles.modeAppLanguage',
  first: 'subtitles.modeFirst',
};

type Sheet = 'saveLocation' | 'speed' | 'cache' | 'buffer' | 'connections' | 'subtitleMode' | null;

/**
 * Guide screen 16 "Settings" of the Downloads tab: where downloads go, and how fast and how carefully they run. The
 * other download options are on the guide screens their features belong to (13 queues, 42 organize, 44 network…).
 */
export const DownloadSettingsScreen = memo(function DownloadSettingsScreen() {
  const { t } = useTranslation();
  const notYet = useNotAvailableYet();
  const { hydrated, feedback } = useDownloadSettingsScreen();
  const update = useSettingsStore.getState().updateSetting;

  const saveToGallery = useSettingsStore(selectSaveToGallery);
  const askWhereToSave = useSettingsStore((state) => state.askWhereToSave === true);
  const connectionsPerFile = normalizeConnectionsPerFile(useSettingsStore(selectConnectionsPerFile));
  const speedLimit = normalizeSpeedLimit(useSettingsStore(selectDownloadSpeedLimit));
  const lowMemory = normalizeLowMemoryMode(useSettingsStore((state) => state.lowMemoryMode));
  const bufferKb = normalizeBufferKb(useSettingsStore((state) => state.bufferKb));
  const writeCacheKb = normalizeWriteCacheKb(useSettingsStore((state) => state.writeCacheKb));
  const subtitlesEnabled = useSubtitleSettingsStore((state) => state.enabled);
  const subtitleMode = useSubtitleSettingsStore((state) => state.mode);
  const copyEnabled = useSaveLocationStore((state) => state.enabled);
  const copyFolder = useSaveLocationStore((state) => state.folderName);
  const [sheet, setSheet] = useState<Sheet>(null);
  const closeSheet = useCallback(() => setSheet(null), []);

  // An error saving a synced preference is still said.
  useEffect(() => {
    if (feedback?.tone === 'error') {
      ToastAndroid.show(`${feedback.title}. ${feedback.message}`, ToastAndroid.LONG);
    }
  }, [feedback]);

  const pickFolder = useCallback(async () => {
    const result = await pickSaveLocation();
    if (result === 'unavailable' || result === 'failed') {
      announce(t('lightAddDownload.saveLocationFailed'));
    }
  }, [t]);

  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f155: { value: askWhereToSave, onChange: (value) => update('askWhereToSave', value), text: t('lightDownloadSettings.askWhereToSaveHint') },
  });

  const speedText = useCallback(
    (value: number) => {
      const label = speedLimitLabel(value);
      return label.kind === 'off'
        ? t('settings.speedLimitOff')
        : t(label.kind === 'mb' ? 'settings.speedLimitMb' : 'settings.speedLimitKb', { value: label.value });
    },
    [t],
  );
  const cacheText = useCallback(
    (kb: number) => (kb === 0 ? t('downloadTuning.writeCacheOff') : t('downloadTuning.writeCacheValue', { count: kb / 1024 })),
    [t],
  );
  const bufferText = useCallback((kb: number) => t('downloadTuning.bufferValue', { count: kb }), [t]);
  const speedOptions = useMemo(() => SPEED_LIMIT_CHOICES.map((value) => ({ value: String(value), label: speedText(value) })), [speedText]);
  const cacheOptions = useMemo(() => WRITE_CACHE_KB_CHOICES.map((kb) => ({ value: String(kb), label: cacheText(kb) })), [cacheText]);
  const bufferOptions = useMemo(() => BUFFER_KB_CHOICES.map((kb) => ({ value: String(kb), label: bufferText(kb) })), [bufferText]);
  const connectionOptions = useMemo(() => CONNECTION_SEGMENT_OPTIONS.map(({ value, label }) => ({ value, label })), []);
  const subtitleModeOptions = useMemo(() => SUBTITLE_MODES.map((value) => ({ value, label: t(SUBTITLE_MODE_KEYS[value]) })), [t]);

  // While it is on, low memory mode uses its own small buffer and cache; the chosen ones come back after it.
  const held = lowMemory === 'on';
  const bindings: GuideBindings<16> = {
    f465: {
      onPress: () => (getTreeExportPort() ? setSheet('saveLocation') : notYet()),
      value: copyEnabled && copyFolder ? copyFolder : t('filesTab.vidoraxPath'),
      testID: 'download-settings-default-folder',
    },
    f395: {
      onPress: info('f395', 'saveLocation.sdCardHint', { label: 'saveLocation.chooseFolder', run: () => void pickFolder() }),
      testID: 'download-settings-sd-card',
    },
    f155: { ...switches.row('f155'), testID: 'download-settings-ask-where' },
    f339: { onPress: () => setSheet('speed'), value: speedText(speedLimit), testID: 'download-settings-speed-limit' },
    f344: {
      onPress: () => setSheet('cache'),
      value: cacheText(writeCacheKb),
      disabled: held,
      note: held ? t('downloadTuning.lowMemoryActive') : undefined,
      testID: 'download-settings-write-cache',
    },
    f350: {
      onPress: () => setSheet('buffer'),
      value: bufferText(bufferKb),
      disabled: held,
      note: held ? t('downloadTuning.lowMemoryActive') : undefined,
      testID: 'download-settings-buffer',
    },
    f348: { value: held, onChange: (value) => update('lowMemoryMode', value ? 'on' : 'auto'), testID: 'download-settings-low-memory' },
  };

  const other: GuideExtra[] = [
    {
      id: 'download-settings-low-memory-auto',
      label: t('guideNotes.lowMemoryAuto'),
      note: t('downloadTuning.lowMemoryHint'),
      value: lowMemory !== 'off',
      onChange: (value) => update('lowMemoryMode', value ? 'auto' : 'off'),
      disabled: held,
    },
    {
      id: 'download-settings-connections-per-file',
      label: t('settings.connectionsPerFile'),
      value: String(connectionsPerFile),
      onPress: () => setSheet('connections'),
    },
    {
      id: 'download-settings-save-to-gallery',
      label: t('settings.saveToGallery'),
      value: saveToGallery,
      onChange: (value) => update('saveToGallery', value),
    },
    {
      id: 'download-settings-subtitles',
      label: t('lightDownloadSettings.subtitles'),
      value: subtitlesEnabled,
      onChange: (value) => useSubtitleSettingsStore.getState().setEnabled(value),
    },
    {
      id: 'download-settings-subtitles-mode',
      label: t('lightDownloadSettings.subtitleMode'),
      value: t(SUBTITLE_MODE_KEYS[subtitleMode]),
      onPress: () => setSheet('subtitleMode'),
      disabled: !subtitlesEnabled,
    },
  ];

  return (
    <GuideScreen
      screen={16}
      bindings={bindings}
      other={other}
      testID="download-settings-screen"
      before={<FeatureEnableBanner only={['subtitles']} on={subtitlesEnabled} onTurnOn={() => useSubtitleSettingsStore.getState().setEnabled(true)} />}>
      <LightSheet visible={sheet === 'saveLocation'} title={t('guide.f465')} onClose={closeSheet} testID="download-settings-save-location-sheet">
        <SaveLocationSettingsSection index={0} disabled={!hydrated} />
      </LightSheet>
      <ChoiceSheet
        visible={sheet === 'speed'}
        title={t('guide.f339')}
        options={speedOptions}
        value={String(speedLimit)}
        onSelect={(value) => update('downloadSpeedLimit', normalizeSpeedLimit(value))}
        onClose={closeSheet}
        testID="download-settings-speed-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'cache'}
        title={t('guide.f344')}
        subtitle={t('downloadTuning.writeCacheHint')}
        options={cacheOptions}
        value={String(writeCacheKb)}
        onSelect={(value) => update('writeCacheKb', normalizeWriteCacheKb(value))}
        onClose={closeSheet}
        testID="download-settings-write-cache-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'buffer'}
        title={t('guide.f350')}
        subtitle={t('downloadTuning.bufferHint')}
        options={bufferOptions}
        value={String(bufferKb)}
        onSelect={(value) => update('bufferKb', normalizeBufferKb(value))}
        onClose={closeSheet}
        testID="download-settings-buffer-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'connections'}
        title={t('settings.connectionsPerFile')}
        options={connectionOptions}
        value={String(connectionsPerFile)}
        onSelect={(value) => update('connectionsPerFile', Number(value))}
        onClose={closeSheet}
        testID="download-settings-connections-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'subtitleMode'}
        title={t('lightDownloadSettings.subtitleMode')}
        options={subtitleModeOptions}
        value={subtitleMode}
        onSelect={(value) => useSubtitleSettingsStore.getState().setMode(value)}
        onClose={closeSheet}
        testID="download-settings-subtitle-mode-sheet"
      />
      {switches.sheet}
      {infoSheet}
    </GuideScreen>
  );
});
