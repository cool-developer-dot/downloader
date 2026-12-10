import { memo, useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { Pressable } from '@/components/base/Pressable';
import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { DsCard, DsHeader, DsIcon, DsProgressBar, DsRow, DsRowGroup, DsScreen, DsSectionLabel, DsText } from '@/design';
import { AFTER_DOWNLOAD_ACTIONS, type AfterDownloadAction } from '@/downloads/v2/after-download';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { useTranslation } from '@/localization';
import type { TranslationKey } from '@/localization/types';
import { editAvailability, type EditSource } from '@/media-edit/edit-plan';
import { getEditPort } from '@/media-edit/edit-port';
import { formatFileSize } from '@/media-detection/utils/format';
import { navigation } from '@/navigation';
import { EDIT_TRIM_ROUTE } from '@/screens/downloads/components/DownloadEditActions';
import { AVAILABILITY_KEYS, useRunEdit } from '@/screens/media-edit/useRunEdit';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { enableTarget } from '@/screens/settings/feature-enable/feature-enable';
import { useDownloadsStore } from '@/store/downloads';
import {
  selectAfterDownloadAction,
  selectLiveRecording,
  selectLiveRecordingMaxMinutes,
  useSettingsStore,
} from '@/store/settings';

import { formatClock, joinDots } from '../shared/format';
import { toast } from '../shared/toast';
import { useNotYet } from '../shared/use-not-yet';
import { useSettingsHeaderAction } from '../shared/use-settings-header-action';

import { findLastCompletedEngineId, findRecordingId, recordingProgress } from './live-convert-model';

const AFTER_LABELS: Record<AfterDownloadAction, TranslationKey> = {
  none: 'afterDownload.none',
  details: 'afterDownload.details',
  play: 'afterDownload.play',
  gallery: 'afterDownload.gallery',
};

const AFTER_HINTS: Record<AfterDownloadAction, TranslationKey> = {
  none: 'afterDownload.noneHint',
  details: 'afterDownload.detailsHint',
  play: 'afterDownload.playHint',
  gallery: 'afterDownload.galleryHint',
};

/**
 * Design 41 "Live & convert": the running live recording (F6) over the after-download rows — Convert (H23, the
 * newest finished video), Compress (a smaller copy after each video download, `compressAfterDownload`), Metadata
 * tagging (required, so always on: the library keeps every download's title, source, quality and date), Trim (the
 * trim editor) and the Post-download action (H11). Live recording off: the card opens its switch (feature-enable).
 */
export const LiveConvertScreen = memo(function LiveConvertScreen() {
  const { t, rtl } = useTranslation();
  const notYet = useNotYet();
  const settingsAction = useSettingsHeaderAction();
  const liveRecording = useSettingsStore(selectLiveRecording);
  const maxMinutes = useSettingsStore(selectLiveRecordingMaxMinutes);
  const afterAction = useSettingsStore(selectAfterDownloadAction);
  const compressOn = useSettingsStore((state) => state.compressAfterDownload === true);
  const recordingId = useDownloadsStore(findRecordingId);
  const transfer = useDownloadsStore((s) => (recordingId ? (s.transferById[recordingId] ?? null) : null));
  const lastCompletedId = useDownloadsStore(findLastCompletedEngineId);
  const runEdit = useRunEdit();
  const [convert, setConvert] = useState<{ id: string; source: EditSource } | null>(null);
  const [afterOpen, setAfterOpen] = useState(false);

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
        label: availability === 'ok' ? label : `${label} — ${t(AVAILABILITY_KEYS[availability])}`,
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

  const afterOptions = useMemo(
    () =>
      AFTER_DOWNLOAD_ACTIONS.map((value) => ({
        value,
        label: t(AFTER_LABELS[value]),
        description: t(AFTER_HINTS[value]),
      })),
    [t],
  );

  const chooseAfter = useCallback((value: AfterDownloadAction) => {
    useSettingsStore.getState().updateSetting('afterDownloadAction', value);
  }, []);

  return (
    <DsScreen testID="live-convert-screen">
      <DsHeader title={t('lightLiveConvert.title')} action={settingsAction} />

      {/* Live recording off: the card opens the screen where it is turned on (feature-enable), never a dead end. */}
      <Pressable
        disabled={liveRecording}
        onPress={() => navigation.push(enableTarget('liveRecording'))}
        accessibilityRole={liveRecording ? undefined : 'button'}
        testID="live-convert-recording-open">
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
          <DsProgressBar
            progress={recordingId ? recordingProgress(recordedMs, maxMinutes) : 0}
            accessibilityLabel={t('lightLiveConvert.recordingA11y')}
            style={{ marginTop: 12 }}
          />
        </DsCard>
      </Pressable>

      <DsSectionLabel>{t('lightLiveConvert.afterDownload')}</DsSectionLabel>
      <DsRowGroup testID="live-convert-rows">
        <DsRow
          icon="refresh-cw"
          title={t('lightLiveConvert.convertTo')}
          subtitle={t('lightLiveConvert.convertToFormats')}
          onPress={() => void openConvert()}
          testID="live-convert-convert"
        />
        <DsRow
          icon="archive"
          title={t('lightLiveConvert.compress')}
          subtitle={t('lightLiveConvert.compressHint')}
          toggle={{ value: compressOn, onValueChange: (value) => useSettingsStore.getState().updateSetting('compressAfterDownload', value) }}
          testID="live-convert-compress"
        />
        <DsRow
          icon="tag"
          title={t('lightLiveConvert.metadataTagging')}
          // Required, so always on.
          toggle={{ value: true, onValueChange: () => toast(t('lightLiveConvert.metadataAlwaysOn')), accessibilityHint: t('lightLiveConvert.metadataAlwaysOn') }}
          testID="live-convert-metadata"
        />
        <DsRow
          icon="scissors"
          title={t('lightLiveConvert.trimDownload')}
          subtitle={t('common.off')}
          onPress={openTrim}
          testID="live-convert-trim"
        />
        <DsRow
          icon="gauge"
          title={t('lightLiveConvert.postDownloadAction')}
          subtitle={t(AFTER_LABELS[afterAction])}
          onPress={() => setAfterOpen(true)}
          testID="live-convert-post-action"
        />
      </DsRowGroup>

      <ActionSheetModal
        visible={convert != null}
        onClose={() => setConvert(null)}
        title={t('mediaEdit.convertTitle')}
        subtitle={t('mediaEdit.convertSubtitle')}
        actions={convertActions}
        testID="live-convert-convert-sheet"
      />
      <ChoiceSheet
        visible={afterOpen}
        title={t('lightLiveConvert.postDownloadAction')}
        options={afterOptions}
        value={afterAction}
        onSelect={chooseAfter}
        onClose={() => setAfterOpen(false)}
        testID="live-convert-post-action-sheet"
      />
    </DsScreen>
  );
});
