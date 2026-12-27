import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
  type ListRenderItem,
} from 'react-native';

import { AdBanner } from '@/ads';
import { Box } from '@/components/base/Box';
import { Text } from '@/components/base/Text';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ProgressBar } from '@/components/common/ProgressBar';
import { DsThumb } from '@/design';
import { SafeAreaScreen } from '@/components/common/SafeAreaScreen';
import { ScreenHeader } from '@/components/headers/ScreenHeader';
import { useTheme } from '@/hooks/use-theme';
import { useRtl, useTranslation } from '@/localization';
import { navigation, openPlayer } from '@/navigation';
import {
  formatLastPlayedLabel,
  formatProgressPercentLabel,
} from '@/playback/domain/format';
import type { PlaybackSummary } from '@/playback/domain/merge';
import { clampProgressPercent } from '@/playback/domain/progress';
import { usePlaybackHistoryInfiniteQuery } from '@/playback/hooks';
import { useMiniPlayerVisible } from '@/screens/player/mini';
import {
  selectDownloadCatalogIdentityRevision,
  selectDownloadRow,
  useDownloadsStore,
} from '@/store/downloads';
import { ensureV2LibraryHydrated } from '@/downloads/v2';
import { fileTypeOf } from '@/files/engine/file-types';
import { knownDeviceVideo } from '@/player/device-media';
import { listUnknownDeviceVideos } from '@/playlists/playlist-library';
import { useLibraryStore } from '@/store/library';

type HistoryRow = PlaybackSummary & {
  displayName: string;
  thumbnailUri: string | null;
  missing: boolean;
  audio: boolean;
};

const WatchHistoryRow = memo(function WatchHistoryRow({
  item,
  onPress,
}: {
  item: HistoryRow;
  onPress: (item: HistoryRow) => void;
}) {
  const theme = useTheme();
  const rtl = useRtl();
  const { t } = useTranslation();
  const pct = clampProgressPercent(item.progressPercent) / 100;

  return (
    <Pressable
      disabled={item.missing}
      onPress={() => onPress(item)}
      style={[
        styles.row,
        { flexDirection: rtl.rowDirection },
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          opacity: item.missing ? 0.55 : 1,
        },
      ]}
      accessibilityRole="button"
    >
      <DsThumb uri={item.thumbnailUri} icon={item.audio ? 'music' : undefined} width={96} height={54} radius={8} />
      <View style={{ flex: 1 }}>
        <Text
          variant="subtitle"
          numberOfLines={2}
          style={{ color: theme.colors.textPrimary }}
        >
          {item.displayName}
        </Text>
        <Text
          variant="bodySmall"
          style={{ color: theme.colors.textSecondary, marginTop: 4 }}
        >
          {item.lastPlayedAt ? formatLastPlayedLabel(item.lastPlayedAt) : ''}
          {item.missing ? ` · ${t('watchHistory.missing')}` : ''}
        </Text>
        {!item.completed ? (
          <>
            <ProgressBar
              progress={pct}
              style={{ marginTop: 8, height: 4 }}
              accessibilityLabel={t('watchHistory.watchProgressA11y')}
            />
            <Text
              variant="bodySmall"
              style={{
                color: theme.colors.textSecondary,
                marginTop: 4,
              }}
            >
              {formatProgressPercentLabel(
                item.positionSeconds,
                item.durationSeconds,
              )}
            </Text>
          </>
        ) : (
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.primary, marginTop: 6 }}
          >
            {t('library.watchedBadge')}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

export const WatchHistoryScreen = memo(function WatchHistoryScreen() {
  // It floats over the end of this list, and nothing may cover an ad.
  const miniPlayer = useMiniPlayerVisible();
  const theme = useTheme();
  const { t } = useTranslation();
  const {
    items,
    isLoading,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError,
    refetch,
    isOfflineFallback,
  } = usePlaybackHistoryInfiniteQuery();

  const availabilityById = useLibraryStore((s) => s.availabilityById);
  // Library rows load a moment after launch; this screen may open before that.
  useEffect(() => {
    void ensureV2LibraryHydrated();
  }, []);
  // The browser's downloads and the phone's own videos are known only once they were listed in this run.
  const [phoneFilesKnown, setPhoneFilesKnown] = useState(0);
  useEffect(() => {
    let live = true;
    void listUnknownDeviceVideos(items.map((item) => item.mediaId)).then((found) => {
      if (live && found) setPhoneFilesKnown((count) => count + 1);
    });
    return () => {
      live = false;
    };
  }, [items]);
  const catalogIdentity = useDownloadsStore(
    selectDownloadCatalogIdentityRevision,
  );

  const rows = useMemo<HistoryRow[]>(() => {
    void catalogIdentity;
    void phoneFilesKnown;
    const downloads = useDownloadsStore.getState();
    return items.map((item) => {
      const phoneFile = knownDeviceVideo(item.mediaId);
      if (phoneFile) {
        return { ...item, displayName: phoneFile.title, thumbnailUri: null, missing: false, audio: fileTypeOf(phoneFile.mimeType, phoneFile.title) === 'audio' };
      }
      const download = selectDownloadRow(downloads, item.mediaId);
      const availability = availabilityById[item.mediaId];
      const missing =
        availability === 'missing' ||
        (!download && availability !== 'available');
      return {
        ...item,
        displayName: download?.title?.trim() || t('player.untitled'),
        thumbnailUri: download?.thumbnailUrl ?? null,
        missing,
        audio: fileTypeOf(download?.mimeType, download?.fileName ?? '') === 'audio',
      };
    });
  }, [items, catalogIdentity, availabilityById, phoneFilesKnown, t]);

  const openItem = useCallback((item: HistoryRow) => {
    if (item.missing) {
      return;
    }
    openPlayer(
      item.mediaId,
      rows.filter((row) => !row.missing).map((row) => row.mediaId),
    );
  }, [rows]);

  const keyExtractor = useCallback((item: HistoryRow) => item.mediaId, []);

  const renderItem: ListRenderItem<HistoryRow> = useCallback(
    ({ item }) => <WatchHistoryRow item={item} onPress={openItem} />,
    [openItem],
  );

  return (
    <SafeAreaScreen padded={false} edges={['top', 'left', 'right']} style={{ backgroundColor: theme.colors.background }}>
      <ScreenHeader title={t('watchHistory.title')} showBack onBackPress={() => navigation.back()} />
      {isOfflineFallback ? (
        <Text
          variant="bodySmall"
          style={{
            color: theme.colors.textSecondary,
            paddingHorizontal: 16,
            marginBottom: 8,
          }}
        >
          {t('watchHistory.offlineHint')}
        </Text>
      ) : null}
      {isLoading ? (
        <Box center style={{ flex: 1 }}>
          <ActivityIndicator />
        </Box>
      ) : isError ? (
        <ErrorState
          title={t('watchHistory.errorTitle')}
          message={t('errors.network')}
          retryLabel={t('common.retry')}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="history"
          title={t('watchHistory.emptyTitle')}
          description={t('watchHistory.emptyDescription')}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          removeClippedSubviews
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) {
              void fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            isFetchingNextPage ? (
              <ActivityIndicator style={{ marginVertical: 16 }} />
            ) : miniPlayer ? null : (
              <AdBanner />
            )
          }
        />
      )}
    </SafeAreaScreen>
  );
});

const styles = StyleSheet.create({
  row: {
    gap: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginBottom: 10,
  },
});
