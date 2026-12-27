import { memo, useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { DsCard, DsChip, DsChipRow, DsIcon, DsProgressBar, DsText } from '@/design';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { maxLengthLabel } from '@/downloads/v2/live-recording';
import { LIVE_RECORDING_MAX_MINUTES_CHOICES, normalizeLiveRecordingMaxMinutes } from '@/downloads/v2/settings';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTranslation } from '@/localization';
import { editAvailability, type EditSource } from '@/media-edit/edit-plan';
import { getEditPort } from '@/media-edit/edit-port';
import { formatFileSize } from '@/media-detection/utils/format';
import { navigation } from '@/navigation';
import { EDIT_TRIM_ROUTE } from '@/screens/downloads/components/DownloadEditActions';
import { AVAILABILITY_KEYS, useRunEdit } from '@/screens/media-edit/useRunEdit';
import { FeatureEnableBanner } from '@/screens/settings/feature-enable/FeatureEnableBanner';
import { useDownloadsStore } from '@/store/downloads';
import {
  selectLiveRecording,
  selectLiveRecordingMaxMinutes,
  useSettingsStore,
} from '@/store/settings';

import { formatClock, joinDots } from '../shared/format';
import { toast } from '../shared/toast';
import { useNotYet } from '../shared/use-not-yet';

import { findLastCompletedEngineId, findRecordingId, recordingProgress } from './live-convert-model';

/**
 * Guide screen 41 "Live & convert": the running live recording (F6), its switch and longest length, then what happens
 * after a download — Trim and Convert (H23) for the newest finished video, a smaller copy of each video
 * (`compressAfterDownload`), and the metadata that is always kept.
 */
export const LiveConvertScreen = memo(function LiveConvertScreen() {
  const { t, rtl } = useTranslation();
  const notYet = useNotYet();
  const liveRecording = useSettingsStore(selectLiveRecording);
  const maxMinutes = normalizeLiveRecordingMaxMinutes(useSettingsStore(selectLiveRecordingMaxMinutes));
  const compressOn = useSettingsStore((state) => state.compressAfterDownload === true);
  const recordingId = useDownloadsStore(findRecordingId);
  const transfer = useDownloadsStore((s) => (recordingId ? (s.transferById[recordingId] ?? null) : null));
  const lastCompletedId = useDownloadsStore(findLastCompletedEngineId);
  const runEdit = useRunEdit();
  const [convert, setConvert] = useState<{ id: string; source: EditSource } | null>(null);

  const recordedMs = transfer?.recordedMs ?? 0;
  const statusLine = recordingId
    ? joinDots([formatClock(recordedMs), formatFileSize(transfer?.bytesWritten)])
    : liveRecording
      ? t('lightLiveConvert.noLiveRecording')
      : t('lightLiveConvert.liveRecordingOffTap');

  const openConvert = useCallback(async () => {
    const engine = getV2Engine();
    if (!lastCompletedId) {
      toast(t('lightLiveConvert.needsDownload'));
      return;
    }
    if (!engine || !getEditPort()) {
      notYet();
      return;
    }
    try {
      const source = await engine.getLibraryItem(lastCompletedId);
      if (!source) {
        toast(t('mediaEdit.missing'));
        return;
      }
      setConvert({ id: lastCompletedId, source });
    } catch {
      toast(t('mediaEdit.missing'));
    }
  }, [lastCompletedId, notYet, t]);

  const convertActions = useMemo<ActionSheetItem[]>(() => {
    if (!convert) {
      return [];
    }
    return (['mp4', 'audio'] as const).map((kind) => {
      const availability = editAvailability(kind, convert.source);
      const label = kind === 'mp4' ? t('mediaEdit.convertMp4') : t('mediaEdit.convertAudio');
      return {
        id: `convert-${kind}`,
        label,
        note: availability === 'ok' ? undefined : t(AVAILABILITY_KEYS[availability]),
        onPress: () => {
          setConvert(null);
          if (availability === 'ok') {
            void runEdit(convert.id, kind);
          }
        },
      };
    });
  }, [convert, runEdit, t]);

  const openTrim = useCallback(() => {
    if (!lastCompletedId) {
      toast(t('lightLiveConvert.needsDownload'));
      return;
    }
    if (!getEditPort()) {
      notYet();
      return;
    }
    navigation.push({ pathname: EDIT_TRIM_ROUTE, params: { id: lastCompletedId } });
  }, [lastCompletedId, notYet, t]);

  const update = useSettingsStore.getState().updateSetting;
  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f377: {
      value: liveRecording,
      onChange: (value) => update('liveRecording', value),
      text: t('settings.liveRecordingHint'),
      extra: (
        <View style={{ gap: 8 }}>
          <DsText variant="rowSub">{t('settings.liveRecordingMax')}</DsText>
          <DsChipRow scroll={false}>
            {LIVE_RECORDING_MAX_MINUTES_CHOICES.map((minutes) => (
              <DsChip
                key={minutes}
                label={maxLengthLabel(minutes, t)}
                selected={minutes === maxMinutes}
                onPress={() => update('liveRecordingMaxMinutes', minutes)}
                testID={`live-convert-max-${minutes}`}
              />
            ))}
          </DsChipRow>
        </View>
      ),
    },
    xCompress: { value: compressOn, onChange: (value) => update('compressAfterDownload', value), text: t('lightLiveConvert.compressHint') },
  });

  const bindings: GuideBindings<41> = {
    f377: { ...switches.row('f377'), testID: 'live-convert-recording-row' },
    f374: { onPress: openTrim, note: t('guideNotes.lastDownload'), testID: 'live-convert-trim' },
    f375: { onPress: info('f375', 'lightLiveConvert.metadataAlwaysOn'), value: t('common.on'), testID: 'live-convert-metadata' },
    xConvertTo: { onPress: () => void openConvert(), value: t('lightLiveConvert.convertToFormats'), testID: 'live-convert-convert' },
    xCompress: { ...switches.row('xCompress'), testID: 'live-convert-compress' },
  };

  return (
    <GuideScreen
      screen={41}
      bindings={bindings}
      testID="live-convert-screen"
      before={
        <>
          <FeatureEnableBanner only={['liveRecording']} />
          <DsCard testID="live-convert-recording">
            <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 8 }}>
              <DsIcon name="circle-dot" size={18} color="textPrimary" strokeWidth={1.8} />
              <DsText variant="cardTitle" numberOfLines={1} style={{ flex: 1 }}>
                {t('lightLiveConvert.recLiveStream')}
              </DsText>
            </View>
            <DsText variant="body" color="textPrimary" numberOfLines={1} style={{ marginTop: 4 }} testID="live-convert-status">
              {statusLine}
            </DsText>
            {recordingId ? (
              <DsProgressBar progress={recordingProgress(recordedMs, maxMinutes)} accessibilityLabel={t('lightLiveConvert.recordingA11y')} style={{ marginTop: 12 }} />
            ) : null}
          </DsCard>
        </>
      }>
      <ActionSheetModal
        visible={convert != null}
        onClose={() => setConvert(null)}
        title={t('mediaEdit.convertTitle')}
        subtitle={t('mediaEdit.convertSubtitle')}
        actions={convertActions}
        testID="live-convert-convert-sheet"
      />
      {switches.sheet}
      {infoSheet}
    </GuideScreen>
  );
});
