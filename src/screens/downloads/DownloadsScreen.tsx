import type { Href } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { ds, DsScreen, DsText } from '@/design';
import { mayPlayWhileDownloading } from '@/downloads/v2/file-integrity';
import { isQueueOrderSupported, setReorderMode } from '@/downloads/v2/queue-order-store';
import { GuideFab, GuideOptions, GuideTopBar, useGuideInfo, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { translate, useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { useDownloadsStore } from '@/store/downloads';
import { selectTapToToggle, useSettingsStore } from '@/store/settings';

import {
  DownloadDeleteDialog,
  DownloadEmptyState,
  DownloadErrorState,
  DownloadsHeaderControls,
  DownloadsList,
  DownloadSkeleton,
} from './components';
import { DownloadsBulkDialogs, type BulkDialog } from './components/DownloadsBulkDialogs';
import { DownloadsTotalSpeed } from './components/DownloadsTotalSpeed';
import { useDownloadsBulkActions } from './hooks/useDownloadsBulkActions';
import { useTotalDownloadSpeed } from './hooks/useDownloadProgressDetails';
import { useDownloadsScreen } from './hooks/useDownloadsScreen';
import { useTapToToggle } from './hooks/useTapToToggle';
import { registerQualitySelectionDownloadListener } from './quality';

const TOAST_MS = 2200;
/** The toast stands above the round plus button. */
const TOAST_BOTTOM = 84;

/** The running v2 downloads (the header's "3 active"); the same rows the total speed sums. */
function selectActiveCount(state: ReturnType<typeof useDownloadsStore.getState>): number {
  let count = 0;
  for (const item of Object.values(state.engineRowsById)) {
    if (item.status === 'DOWNLOADING') {
      count += 1;
    }
  }
  return count;
}

/** The unfinished downloads Play While Downloading (#411) can open. */
function playableDownloads(): { id: string; title: string }[] {
  const { engineRowsById } = useDownloadsStore.getState();
  return Object.entries(engineRowsById)
    .filter(([, item]) => mayPlayWhileDownloading(item.status, item.workerState))
    .map(([id, item]) => ({ id, title: item.title?.trim() || item.fileName?.trim() || translate('downloads.untitled') }));
}

function playWhileDownloading(id: string): void {
  navigation.push({ pathname: '/play-while-downloading', params: { id } } as unknown as Href);
}

/**
 * Guide screen 10 "Downloads": pause, resume or cancel everything from the top bar, choose what each download shows
 * and what a tap does, then the downloads themselves; the plus button adds one.
 */
export const DownloadsScreen = memo(function DownloadsScreen() {
  const theme = useTheme();
  const { t, tp } = useTranslation();
  const { info, sheet: infoSheet } = useGuideInfo();
  const update = useSettingsStore.getState().updateSetting;
  const [toastVisible, setToastVisible] = useState(false);
  const [dialog, setDialog] = useState<BulkDialog>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const [playChoices, setPlayChoices] = useState<ActionSheetItem[] | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSuccessToast = useCallback(() => {
    setToastVisible(true);
    AccessibilityInfo.announceForAccessibility(t('downloads.successToast'));
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastVisible(false);
      toastTimerRef.current = null;
    }, TOAST_MS);
  }, [t]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    return registerQualitySelectionDownloadListener(showSuccessToast);
  }, [showSuccessToast]);

  const openBrowser = useCallback(() => {
    navigation.navigate(routePaths.browser);
  }, []);

  const {
    orderedIds,
    sections,
    showSections,
    total,
    refreshing,
    loadingMore,
    hasMore,
    error,
    status,
    searchDraft,
    statusFilter,
    sort,
    sortSheetVisible,
    deleteTargetId,
    deleteMode,
    deleting,
    controlsDirty,
    onChangeSearch,
    onSubmitSearch,
    openSortSheet,
    closeSortSheet,
    onSelectFilter,
    onSelectSort,
    resetControls,
    requestDelete,
    cancelDelete,
    confirmDelete,
    onPause,
    onResume,
    onCancel,
    onRetry,
    onOpen,
    onShare,
    openDetails,
    refresh,
    loadMore,
  } = useDownloadsScreen();

  const bulk = useDownloadsBulkActions();
  const activeCount = useDownloadsStore(selectActiveCount);
  const totalSpeed = useTotalDownloadSpeed();

  const handleListRetry = useCallback(() => {
    void refresh();
  }, [refresh]);

  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);

  const handleEndReached = useCallback(() => {
    void loadMore();
  }, [loadMore]);

  const handleConfirmDelete = useCallback(() => {
    void confirmDelete();
  }, [confirmDelete]);

  const handlePause = useCallback(
    (id: string) => {
      void onPause(id);
    },
    [onPause],
  );

  const handleResume = useCallback(
    (id: string) => {
      void onResume(id);
    },
    [onResume],
  );

  const handleCancel = useCallback(
    (id: string) => {
      void onCancel(id);
    },
    [onCancel],
  );

  const handleRetryDownload = useCallback(
    (id: string) => {
      void onRetry(id);
    },
    [onRetry],
  );

  const handleOpenDownload = useCallback(
    (id: string) => {
      void onOpen(id);
    },
    [onOpen],
  );

  const handleShareDownload = useCallback(
    (id: string) => {
      void onShare(id);
    },
    [onShare],
  );

  const tapToggle = useTapToToggle({ pause: handlePause, resume: handleResume });

  const handlePressItem = useCallback(
    (id: string) => {
      if (tapToggle(id)) {
        return;
      }
      openDetails(id);
    },
    [openDetails, tapToggle],
  );

  const openAdd = useCallback(() => navigation.push(routePaths.downloadsAdd), []);

  const totalSpeedOn = useSettingsStore((state) => state.downloadsTotalSpeed);
  const cardSpeed = useSettingsStore((state) => state.cardSpeed);
  const cardAverageSpeed = useSettingsStore((state) => state.cardAverageSpeed);
  const cardRemaining = useSettingsStore((state) => state.cardRemaining);
  const cardElapsed = useSettingsStore((state) => state.cardElapsed);
  const cardGraph = useSettingsStore((state) => state.cardGraph);
  const tapToToggle = useSettingsStore(selectTapToToggle);
  const { summary, busy, clearError, pauseAll, resumeAll } = bulk;

  const playNow = () => {
    const playable = playableDownloads();
    if (playable.length === 0) {
      info('f411', 'guideInfo.playWhileDownloading')();
    } else if (playable.length === 1) {
      playWhileDownloading(playable[0]!.id);
    } else {
      setPlayChoices(
        playable.map(({ id, title }) => ({
          id,
          label: title,
          onPress: () => {
            setPlayChoices(null);
            playWhileDownloading(id);
          },
        })),
      );
    }
  };

  const bindings: GuideBindings<10> = {
    f322: { onPress: () => update('downloadsTotalSpeed', !totalSpeedOn), selected: totalSpeedOn, testID: 'downloads-total-speed-pill' },
    f327: {
      onPress: () => {
        clearError();
        // One question for all of them, only when some cannot continue where they stopped.
        if (summary.pauseRestartCount > 0) {
          setDialog('pause');
        } else {
          void pauseAll();
        }
      },
      disabled: summary.pausableIds.length === 0 || busy != null,
      hint: t('downloadBulk.pauseAllHint'),
      testID: 'downloads-pause-all',
    },
    f328: {
      onPress: () => {
        clearError();
        void resumeAll();
      },
      disabled: summary.resumableIds.length === 0 || busy != null,
      hint: t('downloadBulk.resumeAllHint'),
      testID: 'downloads-resume-all',
    },
    f329: {
      onPress: () => {
        clearError();
        setDialog('cancel');
      },
      disabled: summary.cancellableIds.length === 0 || busy != null,
      testID: 'downloads-cancel-all',
    },
    f311: { onPress: () => update('cardSpeed', !cardSpeed), selected: cardSpeed, testID: 'downloads-show-speed' },
    f312: { onPress: () => update('cardAverageSpeed', !cardAverageSpeed), selected: cardAverageSpeed, testID: 'downloads-show-average' },
    f308: { onPress: () => update('cardRemaining', !cardRemaining), selected: cardRemaining, testID: 'downloads-show-remaining' },
    f314: { onPress: () => update('cardElapsed', !cardElapsed), selected: cardElapsed, testID: 'downloads-show-elapsed' },
    f316: { onPress: () => update('cardGraph', !cardGraph), selected: cardGraph, testID: 'downloads-show-graph' },
    f335: { onPress: () => update('tapToToggle', !tapToToggle), selected: tapToToggle, hint: t('downloadBulk.tapToToggleHint'), testID: 'downloads-tap-to-toggle' },
    f334: {
      onPress: () => (isQueueOrderSupported() && summary.cancellableIds.length > 0 ? setReorderMode(true) : info('f334', 'guideInfo.movePriority')()),
      hint: t('queueOrder.reorderA11y'),
      testID: 'downloads-move-priority',
    },
    f411: { onPress: playNow, testID: 'downloads-play-while-downloading' },
  };

  // "3 active · 14.2 MB/s" while something downloads; otherwise how many downloads the list holds.
  const subtitle =
    activeCount > 0
      ? totalSpeed
        ? t('lightDownloads.activeSummary', { count: activeCount, speed: totalSpeed })
        : t('lightDownloads.activeCount', { count: activeCount })
      : total > 0
        ? tp('plurals.downloadsOther', total)
        : undefined;

  const header = (
    <View style={{ gap: 14, paddingTop: 16, marginBottom: 10 }}>
      <GuideOptions screen={10} bindings={bindings} />
      {totalSpeedOn ? <DownloadsTotalSpeed variant="card" /> : null}
      <DownloadsHeaderControls
        searchDraft={searchDraft}
        statusFilter={statusFilter}
        sort={sort}
        controlsDirty={controlsDirty}
        sortSheetVisible={sortSheetVisible}
        onChangeSearch={onChangeSearch}
        onSubmitSearch={onSubmitSearch}
        onOpenSort={openSortSheet}
        onCloseSort={closeSortSheet}
        onSelectFilter={onSelectFilter}
        onSelectSort={onSelectSort}
        onReset={resetControls}
      />
      {bulk.error || (error && status === 'ready') ? (
        <DsText variant="rowSub" color="error" accessibilityLiveRegion="polite">
          {bulk.error ? t(`downloadBulk.${bulk.error}`) : error}
        </DsText>
      ) : null}
    </View>
  );

  return (
    <DsScreen
      scroll={false}
      testID="downloads-screen"
      fixedHeader={<GuideTopBar screen={10} bindings={bindings} title={t('downloads.title')} subtitle={subtitle} />}>
      {status === 'loading' || status === 'error' ? <View style={{ paddingHorizontal: ds.space.screenX }}>{header}</View> : null}

      {status === 'loading' ? <DownloadSkeleton /> : null}

      {status === 'error' && error ? (
        <DownloadErrorState message={error} onRetry={handleListRetry} refreshing={refreshing} />
      ) : null}

      {status === 'empty' ? (
        <DownloadEmptyState header={header} onActionPress={openBrowser} refreshing={refreshing} onRefresh={handleRefresh} />
      ) : null}

      {status === 'empty-search' ? (
        <DownloadEmptyState header={header} variant="search" refreshing={refreshing} onRefresh={handleRefresh} />
      ) : null}

      {status === 'empty-filter' ? (
        <DownloadEmptyState header={header} variant="filter" refreshing={refreshing} onRefresh={handleRefresh} />
      ) : null}

      {status === 'empty-completed' ? (
        <DownloadEmptyState header={header} variant="completed" refreshing={refreshing} onRefresh={handleRefresh} />
      ) : null}

      {status === 'ready' ? (
        <DownloadsList
          orderedIds={orderedIds}
          sections={sections}
          showSections={showSections}
          refreshing={refreshing}
          loadingMore={loadingMore}
          hasMore={hasMore}
          onRefresh={handleRefresh}
          onEndReached={handleEndReached}
          onPressItem={handlePressItem}
          onLongPressItem={openDetails}
          onPause={handlePause}
          onResume={handleResume}
          onCancel={handleCancel}
          onRetry={handleRetryDownload}
          onOpen={handleOpenDownload}
          onShare={handleShareDownload}
          onRemove={requestDelete}
          ListHeaderComponent={header}
        />
      ) : null}

      <GuideFab label={t('lightDownloads.addLink')} hint={t('lightDownloads.addLinkHint')} onPress={openAdd} testID="downloads-add-link-fab" />

      <DownloadsBulkDialogs bulk={bulk} open={dialog} onClose={closeDialog} />
      <ActionSheetModal
        visible={playChoices != null}
        onClose={() => setPlayChoices(null)}
        title={t('guide.f411')}
        actions={playChoices ?? []}
        testID="downloads-play-sheet"
      />
      {infoSheet}

      <DownloadDeleteDialog
        visible={Boolean(deleteTargetId)}
        mode={deleteMode}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={cancelDelete}
      />

      {toastVisible ? (
        <View
          pointerEvents="none"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          accessibilityLabel={t('downloads.successToast')}
          style={{
            position: 'absolute',
            left: ds.space.screenX,
            right: ds.space.screenX,
            bottom: TOAST_BOTTOM,
            zIndex: 40,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderRadius: ds.radius.button,
            backgroundColor: theme.colors.textPrimary,
            opacity: 0.94,
          }}>
          <DsText variant="rowSub" color="textOnPrimary" align="center">
            {t('downloads.successToast')}
          </DsText>
        </View>
      ) : null}
    </DsScreen>
  );
});
