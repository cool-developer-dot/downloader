import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  StyleSheet,
} from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Box } from '@/components/base/Box';
import { IconButton } from '@/components/buttons/IconButton';
import { Icon } from '@/components/base/Icon';
import { Text } from '@/components/base/Text';
import { BROWSER_TOUCH_TARGET } from '@/browser/constants';
import { useBrowserStore } from '@/browser/stores';
import { useTheme } from '@/hooks/use-theme';
import { useRtl, useTranslation, type TranslationKey } from '@/localization';

import type { BrowserMediaStatusNotice } from './browser-download-presentation';
import { toastForUserTriggeredDownloadOutcome } from './media-resolution-outcome';
import { useBrowserMediaAction } from './useBrowserMediaAction';
import { isPlainFileContentType, isPlainFileUrl, pageFileName, plainFilePageName } from './page-file';
import { usePageContentTypes } from './page-content-types';
import { saveUrlAsFile } from './save-as-file';

const HORIZONTAL_INSET = 0;

const NOTICE_LABEL_KEYS: Record<BrowserMediaStatusNotice, TranslationKey> = {
  DETECTING: 'browser.media.detectingVideo',
  DOWNLOADING: 'browser.media.downloadingVideo',
  DOWNLOADED: 'browser.media.downloadedVideo',
  ALREADY_DOWNLOADED: 'browser.media.alreadyDownloaded',
  PROTECTED: 'browser.media.protectedVideo',
  UNSUPPORTED: 'browser.media.unsupportedVideo',
  NO_ANSWER: 'browser.media.siteNoAnswer',
};

/** Notices about the current video's download (shown on the Download bar itself when an offer is up). */
function isDownloadProgressNotice(notice: BrowserMediaStatusNotice | null): boolean {
  return notice === 'DOWNLOADING' || notice === 'DOWNLOADED' || notice === 'ALREADY_DOWNLOADED';
}

/** One dot of the "Detecting video" ellipsis: fades in turn with the others. */
function DetectingDot({ progress, index, color }: { progress: SharedValue<number>; index: number; color: string }) {
  const style = useAnimatedStyle(() => {
    // Each dot peaks a third of the cycle after the previous one.
    const phase = (progress.value + 1 - index / 3) % 1;
    const lit = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
    return { opacity: 0.25 + 0.75 * lit };
  });
  return (
    <Animated.View
      style={[{ width: 5, height: 5, borderRadius: 2.5, marginLeft: 3, backgroundColor: color }, style]}
    />
  );
}

/**
 * "Detecting video…": a subtle scanning state for the current video while detection works on it — the label's three
 * dots light in sequence and a video icon softly breathes. Motion stops as soon as the state is replaced.
 */
function DetectingNotice({ label, color }: { label: string; color: string }) {
  const progress = useSharedValue(0);
  const breathe = useSharedValue(1);
  useEffect(() => {
    progress.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.linear }), -1, false);
    breathe.value = withRepeat(
      withSequence(
        withTiming(0.4, { duration: 700, easing: Easing.inOut(Easing.quad) }),
        withDelay(80, withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad) })),
      ),
      -1,
      false,
    );
    return () => {
      cancelAnimation(progress);
      cancelAnimation(breathe);
    };
  }, [breathe, progress]);
  const rtl = useRtl();
  const iconStyle = useAnimatedStyle(() => ({
    opacity: breathe.value,
    transform: [{ scale: 0.9 + 0.1 * breathe.value }],
  }));
  return (
    <>
      <Box style={{ flexDirection: rtl.rowDirection, alignItems: 'flex-end', flexShrink: 1 }}>
        <Text variant="button" color="textPrimary" numberOfLines={1}>
          {label}
        </Text>
        <Box style={{ flexDirection: rtl.rowDirection, alignItems: 'center', marginBottom: 6, marginHorizontal: 1 }}>
          <DetectingDot progress={progress} index={0} color={color} />
          <DetectingDot progress={progress} index={1} color={color} />
          <DetectingDot progress={progress} index={2} color={color} />
        </Box>
      </Box>
      <Animated.View style={iconStyle}>
        <Icon name="movie-search-outline" size={20} color="primary" />
      </Animated.View>
    </>
  );
}

/** How long a loaded page may take to report its type before its address decides (see `typeMissing`). */
const PAGE_TYPE_WAIT_MS = 1500;

export type BrowserMediaDownloadBarProps = {
  testID?: string;
  /** When true, suppress CTA (tab switcher owns presentation). */
  overlayBlocking?: boolean;
  onRequestDownload?: (
    sourceUrl: string,
    options?: {
      referer?: string | null;
      requestContext?: import('@/downloads/types/request-context').MediaRequestContext | null;
    },
  ) => void | Promise<void>;
  onDownloadStarted?: (downloadId: string) => void;
};

/**
 * Compact persistent "Video available" bar above the browser toolbar.
 * Tap starts download (or quality selection). Never auto-popups.
 * In-page playback stays in the WebView — this bar is not a second player.
 */
export const BrowserMediaDownloadBar = memo(function BrowserMediaDownloadBar({
  testID = 'browser-media-download-bar',
  overlayBlocking = false,
  onRequestDownload,
  onDownloadStarted,
}: BrowserMediaDownloadBarProps) {
  const theme = useTheme();
  const rtl = useRtl();
  const { t } = useTranslation();
  const currentUrl = useBrowserStore((state) => state.currentUrl);
  const pageContentType = usePageContentTypes((state) => (currentUrl ? state.byUrl[currentUrl] : undefined));
  const isLoading = useBrowserStore((state) => state.isLoading);
  // A loaded page that never said its type (its host blocks every script) is judged by its address — after a moment,
  // so a web page with a file-like address (GitHub's README.md) never flashes the bar before its type arrives.
  const [typeMissingFor, setTypeMissingFor] = useState<string | null>(null);
  useEffect(() => {
    if (pageContentType || isLoading || !currentUrl) return undefined;
    const timer = setTimeout(() => setTypeMissingFor(currentUrl), PAGE_TYPE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [currentUrl, pageContentType, isLoading]);
  const typeMissing = !pageContentType && !isLoading && currentUrl != null && typeMissingFor === currentUrl;

  const action = useBrowserMediaAction({
    onOpenQualitySheet: onRequestDownload,
    onDownloadStarted,
    overlayBlocking,
  });
  const presentation = action.presentation;

  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announcedRef = useRef(false);
  const downloadInFlightRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    setToastVisible(true);
    AccessibilityInfo.announceForAccessibility(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastVisible(false);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    if (!presentation.showCard || announcedRef.current) {
      return;
    }
    announcedRef.current = true;
    AccessibilityInfo.announceForAccessibility(presentation.accessibilityButton);
  }, [presentation.accessibilityButton, presentation.showCard]);

  useEffect(() => {
    if (!presentation.showCard) {
      announcedRef.current = false;
    }
  }, [presentation.showCard]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleDownload = useCallback(async () => {
    if (downloadInFlightRef.current) {
      return;
    }
    downloadInFlightRef.current = true;
    try {
      const result = await action.download();
      if (result.ok) {
        // The same video again is not a second download: say which it is, never "Added" and never a failure.
        showToast(
          result.duplicate === 'ALREADY_DOWNLOADED'
            ? t('downloads.alreadyDownloadedToast')
            : result.duplicate === 'ALREADY_DOWNLOADING' || result.deduped
              ? t('downloads.alreadyDownloadingToast')
              : action.isLive
                ? t('downloads.recordingStartedToast')
                : t('downloads.successToast'),
        );
        return;
      }
      const toast = toastForUserTriggeredDownloadOutcome(
        result.outcome ?? {
          kind: 'STALE_CONTEXT',
          reason: 'NOT_AVAILABLE',
        },
        action.errorMessage,
      );
      if (toast) {
        showToast(toast);
      }
    } finally {
      downloadInFlightRef.current = false;
    }
  }, [action, showToast, t]);

  const playInFlightRef = useRef(false);
  const [playBusy, setPlayBusy] = useState(false);
  const handlePlay = useCallback(async () => {
    if (playInFlightRef.current) {
      return;
    }
    playInFlightRef.current = true;
    setPlayBusy(true);
    try {
      const result = await action.play();
      if (!result.ok) {
        showToast(result.message);
      }
    } finally {
      playInFlightRef.current = false;
      setPlayBusy(false);
    }
  }, [action, showToast]);

  const handleBarPress = useCallback(() => {
    if (presentation.buttonDisabled) {
      return;
    }
    void handleDownload();
  }, [handleDownload, presentation.buttonDisabled]);

  // The icon breathes only while the download is being prepared, so motion always means "working".
  const pulse = useSharedValue(1);
  const preparing = presentation.isPreparing;

  useEffect(() => {
    if (!preparing) {
      cancelAnimation(pulse);
      pulse.value = withTiming(1, { duration: 160 });
      return;
    }
    pulse.value = withRepeat(
      withTiming(0.45, { duration: 620, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
    return () => {
      cancelAnimation(pulse);
    };
  }, [preparing, pulse]);

  const iconStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  const notice = presentation.statusNotice;
  // The page itself is a file VidoraX doesn't keep as a video (a WAV, a FLAC, an OGV…): Android's downloader saves it,
  // and Files lists it with everything else VidoraX downloaded.
  // Or the page is a plain file the browser shows as it is (a .txt, a .json, a subtitle, an image): no video to find,
  // so offer the file itself, as Chrome's Download button does.
  const plainFile =
    !presentation.showCard &&
    !notice &&
    (pageContentType ? isPlainFileContentType(pageContentType) : typeMissing && isPlainFileUrl(currentUrl));
  const fileName =
    notice === 'UNSUPPORTED' ? pageFileName(currentUrl) : plainFile ? plainFilePageName(currentUrl, pageContentType) : null;
  if (!presentation.showCard && !toastVisible && !notice && !fileName) {
    return null;
  }

  const isPreparing = presentation.isPreparing;
  const barEnabled = !presentation.buttonDisabled;
  // F6: a live stream (with "Live recording (beta)" on) is recorded: the bar says so and shows a record icon.
  const live = action.isLive;
  const noticeLabel = notice
    ? t(action.isRecording && notice === 'DOWNLOADING' ? 'browser.media.recordingVideo' : NOTICE_LABEL_KEYS[notice])
    : null;
  const noticeIcon =
    notice === 'DOWNLOADED' || notice === 'ALREADY_DOWNLOADED'
      ? 'check-circle'
      : notice === 'PROTECTED'
        ? 'lock'
        : 'close-circle';
  const noticeIconColor =
    notice === 'DOWNLOADED' || notice === 'ALREADY_DOWNLOADED' ? 'success' : 'disabled';

  // Anchor to the bottom only — never cover the WebView with an elevated
  // full-screen layer. Android elevation + absoluteFill intercepts taps
  // even when pointerEvents is box-none (dead WebView / chrome buttons).
  return (
    <Box
      testID={testID}
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 40,
        paddingHorizontal: HORIZONTAL_INSET,
      }}>
      {toastVisible ? (
        <Box
          pointerEvents="none"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: presentation.showCard ? 56 : 8,
            paddingHorizontal: theme.spacing[16],
            paddingVertical: theme.spacing[12],
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.black,
            opacity: 0.92,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}>
          <Text variant="bodySmall" color="white" align="center">
            {toastMessage}
          </Text>
        </Box>
      ) : null}

      {presentation.showCard ? (
        // Detection is a moment worth noticing: the bar rises into place instead of appearing from nowhere.
        <Animated.View
          entering={FadeInDown.duration(220)}
          exiting={FadeOutDown.duration(160)}
          pointerEvents="auto"
          style={{ width: '100%', elevation: 8 }}>
          <Pressable
            testID="browser-media-download-button"
            onPress={handleBarPress}
            disabled={!barEnabled}
            accessibilityRole="button"
            accessibilityState={{
              disabled: !barEnabled,
              busy: isPreparing,
            }}
            accessibilityLabel={
              isPreparing
                ? t('browser.media.preparingDownload')
                : live
                  ? t('browser.media.liveAvailableA11y')
                  : t('browser.media.videoAvailableA11y')
            }
            accessibilityHint={
              barEnabled
                ? t(live ? 'browser.media.liveAvailableHint' : 'browser.media.videoAvailableHint')
                : undefined
            }
            style={{
              minHeight: BROWSER_TOUCH_TARGET,
              width: '100%',
              paddingHorizontal: theme.spacing[16],
              backgroundColor: theme.colors.card,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
              borderBottomWidth: 2,
              borderBottomColor: theme.colors.primary,
              alignItems: 'center',
              justifyContent: 'space-between',
              flexDirection: rtl.rowDirection,
              opacity: barEnabled ? 1 : 0.72,
            }}>
            <Text variant="button" color="textPrimary" numberOfLines={1}>
              {isPreparing
                ? t('browser.media.preparingDownload')
                : isDownloadProgressNotice(notice) && noticeLabel
                  ? noticeLabel
                  : live
                    ? t('browser.media.liveAvailable')
                    : t('browser.media.videoAvailable')}
            </Text>
            <Box row rtlRow style={{ alignItems: 'center' }} gap={4}>
              {action.canPlay && !isPreparing ? (
                // Online play (F17): its own button inside the bar — the rest of the bar still downloads.
                <IconButton
                  icon="play-circle-outline"
                  variant="ghost"
                  size="small"
                  color="primary"
                  loading={playBusy}
                  onPress={() => {
                    void handlePlay();
                  }}
                  accessibilityLabel={t('browser.media.playVideoA11y')}
                  accessibilityHint={t('downloads.playHint')}
                  testID="browser-media-play-button"
                />
              ) : null}
              <Animated.View style={iconStyle}>
                <Icon
                  name={live ? 'record-rec' : 'download'}
                  size={20}
                  color={barEnabled ? (live ? 'error' : 'primary') : 'disabled'}
                />
              </Animated.View>
            </Box>
          </Pressable>
        </Animated.View>
      ) : fileName && currentUrl ? (
        <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)} style={{ width: '100%', elevation: 8 }}>
          <Pressable
            testID="browser-media-download-file"
            accessibilityRole="button"
            accessibilityLabel={t('downloads.downloadFileAction')}
            onPress={() => void saveUrlAsFile(currentUrl, t)}
            style={{
              minHeight: BROWSER_TOUCH_TARGET,
              width: '100%',
              paddingHorizontal: theme.spacing[16],
              backgroundColor: theme.colors.card,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'space-between',
              flexDirection: rtl.rowDirection,
            }}>
            <Text variant="button" color="textPrimary" numberOfLines={1} style={{ flexShrink: 1 }}>
              {t('downloads.downloadFileAction')} · {fileName}
            </Text>
            <Icon name="download" size={20} color="primary" />
          </Pressable>
        </Animated.View>
      ) : notice === 'NO_ANSWER' && noticeLabel ? (
        // The website is silent, the video itself may be fine: say so, and let the user try again.
        <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)} style={{ width: '100%', elevation: 8 }}>
          <Pressable
            testID="browser-media-retry"
            accessibilityRole="button"
            accessibilityLiveRegion="polite"
            accessibilityLabel={`${noticeLabel}. ${t('browser.media.siteNoAnswerRetry')}`}
            onPress={action.retryDetection}
            style={{
              minHeight: BROWSER_TOUCH_TARGET,
              width: '100%',
              paddingHorizontal: theme.spacing[16],
              backgroundColor: theme.colors.card,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'space-between',
              flexDirection: rtl.rowDirection,
            }}>
            <Text variant="button" color="textPrimary" numberOfLines={2} style={{ flexShrink: 1 }}>
              {noticeLabel}
            </Text>
            <Text variant="button" color="primary" numberOfLines={1} style={{ marginHorizontal: theme.spacing[8] }}>
              {t('browser.media.siteNoAnswerRetry')}
            </Text>
          </Pressable>
        </Animated.View>
      ) : notice && noticeLabel ? (
        // The current video is not (or not yet) a Download: say what it is, never point at a previous video.
        <Animated.View
          entering={FadeInDown.duration(220)}
          exiting={FadeOutDown.duration(160)}
          pointerEvents="none"
          style={{ width: '100%', elevation: 8 }}>
          <Box
            testID="browser-media-status"
            accessible
            accessibilityRole="text"
            accessibilityLiveRegion="polite"
            accessibilityLabel={noticeLabel}
            style={{
              minHeight: BROWSER_TOUCH_TARGET,
              width: '100%',
              paddingHorizontal: theme.spacing[16],
              backgroundColor: theme.colors.card,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'space-between',
              flexDirection: rtl.rowDirection,
            }}>
            {notice === 'DETECTING' ? (
              <DetectingNotice label={noticeLabel} color={theme.colors.primary} />
            ) : (
              <>
                <Text
                  variant="button"
                  color={notice === 'DOWNLOADING' ? 'textPrimary' : 'textSecondary'}
                  numberOfLines={1}>
                  {noticeLabel}
                </Text>
                {notice === 'DOWNLOADING' ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                ) : (
                  <Icon name={noticeIcon} size={20} color={noticeIconColor} />
                )}
              </>
            )}
          </Box>
        </Animated.View>
      ) : null}
    </Box>
  );
});
