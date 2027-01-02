import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable as RNPressable,
  ScrollView,
  StyleSheet,
  ToastAndroid,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DsButton, DsButtonRow, DsChip, DsChipRow, DsHeader, DsRowGroup, DsSearchField, DsText, ds } from '@/design';
import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';

import { isAnalyzeBusy } from '@/downloads/analyze/analyze-state-machine';
import { resolveDisplayHost } from '@/downloads/quality';
import { SourceCheckBadge } from '@/downloads/safety/SourceCheckBadge';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { useSubtitleSettingsStore } from '@/downloads/v2/subtitle-store';
import { enableTarget } from '@/screens/settings/feature-enable/feature-enable';
import { isPlayableOffer, playsChosenQuality } from '@/player/remote-stream';
import { useTourBlocker } from '@/tour/tour-store';

import { AnalysisLoadingState } from './AnalysisLoadingState';
import { AnalyzeFallbackState } from './AnalyzeFallbackState';
import { downloadButtonLabel } from './constants';
import { DownloadOptionsPanel } from './DownloadOptionsPanel';
import { DownloadPreview } from './DownloadPreview';
import { MediaResultCard } from './MediaResultCard';
import { QualityOptionRow } from './QualityOptionRow';
import type { UseQualitySelectionResult } from './useQualitySelection';

export type QualitySelectionSheetProps = {
  controller: UseQualitySelectionResult;
};

type Track = 'video' | 'audio';

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/**
 * Guide screen 33 "Video detected": the page's host, the preview, Video / Audio only, the quality rows (a tap downloads
 * that quality) and the guide's Choose rows. The same bottom sheet as before (it opens over the browser), driven by
 * the same controller.
 */
export const QualitySelectionSheet = memo(function QualitySelectionSheet({
  controller,
}: QualitySelectionSheetProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const {
    visible,
    url,
    urlError,
    phase,
    pageHost,
    platform,
    progressMessage,
    selection,
    selectedId,
    selectedOption,
    errorMessage,
    emptyMessage,
    creating,
    createError,
    analyzing,
    close,
    setUrl,
    pasteUrl,
    analyze,
    retry,
    resetToInput,
    selectOption,
    confirmDownload,
    playing,
    playOption,
    openPendingInBrowser,
    flowKind,
    isBrowserHandoffActive,
  } = controller;
  // Android does not resize a Modal for the keyboard: the sheet lifts itself, so the name being typed stays in view.
  const keyboardHeight = useKeyboardHeight(visible && Platform.OS === 'android');

  const [track, setTrack] = useState<Track>('video');
  const [previewing, setPreviewing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // A row tap selects its quality and, once the selection landed, starts the download — one tap, as the design.
  const pendingConfirmRef = useRef<string | null>(null);

  const handlePaste = useCallback(async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (text?.trim()) {
        pasteUrl(text);
      }
    } catch {
      // Clipboard may be unavailable — ignore.
    }
  }, [pasteUrl]);

  const handleAnalyze = useCallback(() => {
    void analyze();
  }, [analyze]);

  const isBrowserQualityHandoff = flowKind === 'page' || isBrowserHandoffActive();

  const handleRetry = useCallback(() => {
    void retry();
  }, [retry]);

  const handlePlay = useCallback(
    (optionId?: string) => {
      void playOption(optionId);
    },
    [playOption],
  );

  // Subtitles: off → the switch, with "Subtitles is off — turn it on here" (feature-enable); on → says what it does.
  const subtitlesOn = useSubtitleSettingsStore((s) => s.enabled);
  const openSubtitles = useCallback(() => {
    if (subtitlesOn) {
      ToastAndroid.show(t('featureEnable.subtitlesOn'), ToastAndroid.LONG);
      return;
    }
    // The sheet is a modal over the tabs: closed first, or the settings screen opens behind it.
    close();
    navigation.push(enableTarget('subtitles'));
  }, [close, subtitlesOn, t]);

  const openSettings = useCallback(() => {
    close();
    navigation.push(routePaths.downloadSettings);
  }, [close]);

  const handleRowPress = useCallback(
    (id: string) => {
      if (phase !== 'ready') {
        selectOption(id);
        return;
      }
      if (id === selectedId) {
        void confirmDownload();
        return;
      }
      pendingConfirmRef.current = id;
      selectOption(id);
    },
    [confirmDownload, phase, selectOption, selectedId],
  );

  useEffect(() => {
    if (pendingConfirmRef.current && pendingConfirmRef.current === selectedId) {
      pendingConfirmRef.current = null;
      void confirmDownload();
    }
  }, [confirmDownload, selectedId]);

  useEffect(() => {
    if (!visible) {
      pendingConfirmRef.current = null;
      setTrack('video');
    }
  }, [visible]);

  const videoOptions = useMemo(() => selection?.options.filter((option) => !option.isAudioOnly) ?? [], [selection]);
  const audioOptions = useMemo(() => selection?.options.filter((option) => option.isAudioOnly) ?? [], [selection]);
  const effectiveTrack: Track = track === 'audio' && audioOptions.length > 0 ? 'audio' : videoOptions.length > 0 ? 'video' : 'audio';
  const shownOptions = effectiveTrack === 'audio' ? audioOptions : videoOptions;
  const bestId = shownOptions.find((option) => option.downloadable)?.id ?? null;
  // What the Download button takes: the chosen quality of the list on screen, else the best one in it.
  const downloadTarget =
    shownOptions.find((option) => option.id === selectedId && option.downloadable) ??
    shownOptions.find((option) => option.id === bestId) ??
    null;

  const chooseAudio = useCallback(() => {
    if (audioOptions.length === 0) {
      // Every video with sound has an audio row: what is left is a live stream, or a video without sound.
      ToastAndroid.show(t(videoOptions.some((option) => option.isLive) ? 'lightVideoSheet.noAudioLive' : 'lightVideoSheet.noAudioOnly'), ToastAndroid.LONG);
      return;
    }
    setTrack('audio');
  }, [audioOptions.length, t, videoOptions]);

  const showInput = phase === 'idle' || phase === 'failed' || phase === 'cancelled';
  const showAnalyzing = isAnalyzeBusy(phase);
  const showPlaybackFallback = phase === 'waiting_for_playback';

  const canPlay = phase === 'ready' && isPlayableOffer(selectedOption) && !creating && !analyzing;
  // Design 33: "Download video" over the page's host; a direct file link shows its own host.
  const subtitle = pageHost ?? (selection ? resolveDisplayHost(selection) : hostOf(url.trim()));

  const downloadAsFile = useCallback(async () => {
    const link = url.trim();
    let started = false;
    try {
      started = isVidoraWebAvailable() ? await getVidoraWeb().startSystemDownload(link, null, null, selection?.mimeType ?? null) : false;
    } catch {
      started = false;
    }
    AccessibilityInfo.announceForAccessibility(t(started ? 'downloads.downloadFileStarted' : 'downloads.downloadFileFailed'));
    ToastAndroid.show(t(started ? 'downloads.downloadFileStarted' : 'downloads.downloadFileFailed'), ToastAndroid.SHORT);
    if (started) close();
  }, [close, selection?.mimeType, t, url]);

  const footer = (() => {
    if (showAnalyzing) {
      return <DsButton label={progressMessage ?? t('downloads.analyzing')} fullWidth disabled loading testID="quality-selection-analyzing-cta" />;
    }
    if (showInput) {
      return (
        <DsButtonRow>
          <DsButton
            label={t('home.openBrowser')}
            variant="secondary"
            icon="globe"
            flex
            onPress={() => close()}
            accessibilityHint={t('downloads.pasteLinkHint')}
            testID="quality-selection-open-browser"
          />
          <DsButton label={t('downloads.analyzeAction')} icon="search" flex onPress={handleAnalyze} testID="quality-selection-analyze" />
        </DsButtonRow>
      );
    }
    if (phase === 'ready') {
      const showPlay = isPlayableOffer(selectedOption);
      const showChangeLink = !isBrowserQualityHandoff;
      if (!createError && !showPlay && !showChangeLink && !downloadTarget) {
        return null;
      }
      return (
        <View style={{ gap: 8 }}>
          {createError ? (
            <DsText variant="body" color="primary" accessibilityLiveRegion="polite">
              {createError}
            </DsText>
          ) : null}
          {downloadTarget ? (
            // A tap on a quality row downloads it too, but a row reads as a choice: the way to start must be a button.
            <DsButton
              label={downloadButtonLabel(downloadTarget.label, downloadTarget.isLive === true)}
              icon="download"
              fullWidth
              onPress={() => handleRowPress(downloadTarget.id)}
              loading={creating}
              disabled={creating || playing}
              testID="quality-selection-download"
            />
          ) : null}
          {showPlay || showChangeLink ? (
            <DsButtonRow>
              {showPlay ? (
                <DsButton
                  label={t('downloads.playAction')}
                  variant="secondary"
                  icon="play"
                  flex
                  onPress={() => handlePlay()}
                  loading={playing}
                  disabled={!canPlay}
                  accessibilityLabel={
                    playsChosenQuality(selectedOption)
                      ? t('downloads.playOptionA11y', { label: selectedOption?.label ?? '' })
                      : t('browser.media.playVideoA11y')
                  }
                  accessibilityHint={t('downloads.playHint')}
                  testID="quality-selection-play"
                />
              ) : null}
              {showChangeLink ? (
                <DsButton
                  label={t('downloads.changeLinkAction')}
                  variant="secondary"
                  flex
                  onPress={resetToInput}
                  disabled={creating}
                  testID="quality-selection-change-link"
                />
              ) : null}
            </DsButtonRow>
          ) : null}
        </View>
      );
    }
    if (phase === 'empty') {
      if (isBrowserQualityHandoff) {
        return null;
      }
      const changeLink = (
        <DsButton label={t('downloads.changeLinkAction')} variant="secondary" flex fullWidth onPress={resetToInput} testID="quality-selection-change-link" />
      );
      // A direct link to a file that is not a video or audio (a picture, a PDF, an archive…): Android's downloader saves
      // it, and Files lists it with everything else VidoraX downloaded.
      return flowKind === 'direct' && /^https?:\/\//i.test(url.trim()) ? (
        <DsButtonRow>
          {changeLink}
          <DsButton label={t('downloads.downloadFileAction')} icon="download" flex onPress={() => void downloadAsFile()} testID="quality-selection-download-file" />
        </DsButtonRow>
      ) : (
        changeLink
      );
    }
    if (showPlaybackFallback) {
      return <DsButton label={t('lightVideoSheet.openVideo')} icon="globe" fullWidth onPress={openPendingInBrowser} testID="quality-open-video-footer" />;
    }
    if (phase === 'creating_download' || phase === 'verifying_media') {
      return (
        <DsButton
          label={downloadButtonLabel(selectedOption?.label, selectedOption?.isLive === true)}
          fullWidth
          disabled
          loading
          testID="quality-selection-download"
        />
      );
    }
    return null;
  })();

  useTourBlocker(visible);

  // Unmount when dismissed. This sheet is mounted at the tab-root provider;
  // a leftover Android Dialog would intercept every tab's buttons.
  if (!visible) {
    return null;
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={[styles.root, { paddingBottom: keyboardHeight }]} testID="quality-selection-sheet-root">
        <RNPressable
          accessibilityRole="button"
          accessibilityLabel={t('common.dismiss')}
          onPress={close}
          style={[styles.backdrop, { backgroundColor: theme.colors.overlay }]}
        />

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
          <View
            testID="quality-selection-sheet"
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.background,
                borderTopLeftRadius: ds.radius.card,
                borderTopRightRadius: ds.radius.card,
                paddingBottom: keyboardHeight > 0 ? 8 : Math.max(insets.bottom, 12),
              },
            ]}>
            <View style={[styles.handle, { backgroundColor: theme.colors.switchOff }]} />

            <ScrollView
              ref={scrollRef}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingBottom: 8, gap: ds.space.stack }}>
              <DsHeader
                title={showInput ? t('downloads.qualitySheetTitle') : phase === 'empty' && flowKind === 'direct' && selection?.options.length === 0 ? t('downloads.downloadFileAction') : t(audioOptions.length > 0 && videoOptions.length === 0 ? 'guideNotes.audioDetected' : 'guideNotes.videoDetected')}
                subtitle={subtitle ?? t('downloads.qualitySheetSubtitle')}
                action={{
                  icon: 'settings',
                  accessibilityLabel: t('lightVideoSheet.settingsA11y'),
                  onPress: openSettings,
                  testID: 'quality-selection-settings',
                }}
              />

              {showInput ? (
                <>
                  <DsSearchField
                    icon={null}
                    placeholder={t('downloads.urlPlaceholder')}
                    value={url}
                    onChangeText={setUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="go"
                    onSubmitEditing={handleAnalyze}
                    accessibilityLabel={t('downloads.urlLabel')}
                    actions={[
                      { icon: 'clipboard', accessibilityLabel: t('downloads.pasteAction'), onPress: () => void handlePaste(), testID: 'quality-selection-paste' },
                      ...(url ? [{ icon: 'x' as const, accessibilityLabel: t('common.clearInput'), onPress: () => setUrl('') }] : []),
                    ]}
                    testID="quality-selection-url"
                  />
                  <DsText variant="rowSub" color={urlError ? 'primary' : 'textSecondary'} accessibilityLiveRegion="polite">
                    {urlError ?? t('downloads.urlHelper')}
                  </DsText>
                  {phase === 'failed' && errorMessage ? (
                    <View style={{ gap: 8 }} testID="quality-selection-error">
                      <DsText variant="bodyStrong">{t('downloads.qualityErrorTitle')}</DsText>
                      <DsText variant="body">{errorMessage}</DsText>
                    </View>
                  ) : null}
                  {/* P8 #514: a link that could not be read still says how safe it looks (e.g. plain HTTP). */}
                  {phase === 'failed' && url.trim() ? (
                    <SourceCheckBadge urls={[url]} testID="quality-source-check-failed" />
                  ) : null}
                </>
              ) : null}

              {showAnalyzing ? <AnalysisLoadingState phase={phase} platform={platform} message={progressMessage ?? undefined} /> : null}

              {showPlaybackFallback ? (
                <AnalyzeFallbackState
                  title={t('lightVideoSheet.playbackTitle')}
                  description={emptyMessage ?? t('lightVideoSheet.playbackHint')}
                  onOpenVideo={openPendingInBrowser}
                  onRetry={handleRetry}
                />
              ) : null}

              {phase === 'empty' && selection ? (
                <>
                  <MediaResultCard selection={selection} selectedOption={selectedOption} asFile={flowKind === 'direct' && selection.options.length === 0} />
                  <SourceCheckBadge urls={[url, selection.sourceUrl, selection.finalUrl]} testID="quality-source-check-empty" />
                  {selection.options.length > 0 ? (
                    <DsRowGroup>
                      {selection.options.map((option) => (
                        <QualityOptionRow
                          key={option.id}
                          option={option}
                          selected={false}
                          onSelect={selectOption}
                          interactionDisabled={creating}
                          testID={`quality-option-${option.id}`}
                        />
                      ))}
                    </DsRowGroup>
                  ) : null}
                  {/* A plain file is offered below with "Download file": nothing to excuse. */}
                  {flowKind === 'direct' && selection.options.length === 0 ? null : (
                    <View style={{ gap: 4 }} testID="quality-selection-empty">
                      <DsText variant="bodyStrong">{t('downloads.qualityEmptyTitle')}</DsText>
                      {emptyMessage ? <DsText variant="body">{emptyMessage}</DsText> : null}
                    </View>
                  )}
                </>
              ) : null}

              {phase === 'ready' && selection ? (
                <>
                  <DownloadPreview option={selectedOption} thumbnailUrl={selection.thumbnailUrl} open={previewing} onOpenChange={setPreviewing} />
                  {/* P8 #514 Source check: the page or pasted link, the media URL and where it redirected to. */}
                  <SourceCheckBadge
                    urls={[url, selection.sourceUrl, selectedOption?.sourceUrl, selection.finalUrl]}
                    testID="quality-source-check"
                  />
                  <DsChipRow testID="quality-selection-tracks">
                    <DsChip label={t('lightVideoSheet.chipVideo')} selected={effectiveTrack === 'video'} onPress={() => setTrack('video')} testID="quality-chip-video" />
                    <DsChip label={t('lightVideoSheet.chipAudio')} selected={effectiveTrack === 'audio'} onPress={chooseAudio} testID="quality-chip-audio" />
                  </DsChipRow>
                  {shownOptions.length > 0 ? (
                    <DsRowGroup testID="quality-selection-options">
                      {shownOptions.map((option) => (
                        <QualityOptionRow
                          key={option.id}
                          option={option}
                          selected={selectedId === option.id}
                          best={option.id === bestId}
                          onSelect={handleRowPress}
                          interactionDisabled={creating || playing}
                          onPlay={playsChosenQuality(option) && !option.extractAudio ? handlePlay : undefined}
                          testID={`quality-option-${option.id}`}
                        />
                      ))}
                    </DsRowGroup>
                  ) : null}
                  <DownloadOptionsPanel
                    selection={selection}
                    selectedOption={selectedOption}
                    onPreview={() => {
                      setPreviewing(true);
                      scrollRef.current?.scrollTo({ y: 0, animated: true });
                    }}
                    subtitlesOn={subtitlesOn}
                    onSubtitles={openSubtitles}
                  />
                </>
              ) : null}
            </ScrollView>

            {/* While a name is typed its field gets the room; the link field keeps its own button. */}
            {footer && (showInput || keyboardHeight === 0) ? (
              <View style={{ paddingHorizontal: ds.space.screenX, paddingTop: 8, paddingBottom: 4 }}>{footer}</View>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  // The limit is on the wrapper: a percentage inside it would be of the sheet's own height, and cut every short sheet.
  sheetWrap: {
    width: '100%',
    maxHeight: '92%',
  },
  sheet: {
    paddingTop: 8,
    width: '100%',
    flexShrink: 1,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 4,
  },
});
