import { memo, useCallback, useMemo, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, FlatList, Platform, ToastAndroid, View } from 'react-native';

import { ClearBrowsingDataSheet } from '@/browser/history/components/ClearBrowsingDataSheet';
import { HistoryOffBanner } from '@/browser/history/components/HistoryOffBanner';
import { exportHistoryToFile } from '@/browser/history/history-export.service';
import { historySubtitle } from '@/browser/history/history-highlight';
import { DsButton, DsRowGroup, DsScreen, DsSearchField, DsSectionLabel, ds } from '@/design';
import { GuideGroups, GuideOther, GuideTopBar, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import type { BrowserHistoryEntry } from '@/storage/types';
import { useSettingsStore } from '@/store/settings';
import { formatClock, formatRelativeDate } from '@/utils/relative-date';

import { HistoryDeleteDialog, HistoryEmptyState, HistoryErrorState, HistorySkeleton } from './components';
import { HistoryDsRow } from './components/HistoryDsRow';
import { useHistoryScreen } from './hooks/useHistoryScreen';
import { groupHistoryByDate, type HistoryDaySection } from './utils/history-format';

/** Pages listed above the guide's options; "Show all" lists the rest. */
const SHOWN_FIRST = 5;

/**
 * Guide screen 36 "History" over B10: Search History in the top bar opens the search field; the latest pages by day
 * (tap opens, hold removes), then Clear and Export as the guide has them. With "Show all" or a search the whole list
 * is there, a page at a time.
 */
export const HistoryScreen = memo(function HistoryScreen() {
  const theme = useTheme();
  const { t, language } = useTranslation();
  const {
    items,
    total,
    refreshing,
    loadingMore,
    hasMore,
    error,
    status,
    searchDraft,
    deleteTargetId,
    deleting,
    onChangeSearch,
    onSubmitSearch,
    onClearSearch,
    openEntry,
    requestDelete,
    cancelDelete,
    confirmDelete,
    recentSearchTotal,
    clearSearchesVisible,
    clearingSearches,
    openClearSearches,
    cancelClearSearches,
    confirmClearSearches,
    openBrowser,
    refresh,
    loadMore,
    query,
  } = useHistoryScreen();

  const clearOnExit = useSettingsStore((s) => s.clearHistoryOnExit === true);
  const saveHistory = useSettingsStore((s) => s.saveHistory !== false);
  const updateSetting = useSettingsStore((s) => s.updateSetting);

  // B10 #98 / #103: clear by time range export as CSV.
  const [rangeSheetVisible, setRangeSheetVisible] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [searching, setSearching] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const whole = showAll || searching;
  const sections = useMemo(() => groupHistoryByDate(whole ? items : items.slice(0, SHOWN_FIRST)), [items, whole]);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    const notify = (message: string) => {
      if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
      AccessibilityInfo.announceForAccessibility(message);
    };
    try {
      const outcome = await exportHistoryToFile();
      if (outcome === 'empty') notify(t('browserHistory.exportEmpty'));
      else if (outcome === 'saved' || outcome === 'shared') notify(t('browserHistory.exportSaved'));
      else if (outcome === 'failed') notify(t('browserHistory.exportFailed'));
    } catch {
      notify(t('browserHistory.exportFailed'));
    } finally {
      setExporting(false);
    }
  }, [exporting, t]);

  const sectionTitle = useCallback(
    (section: HistoryDaySection): string => {
      if (section.kind === 'today') return t('dataUsage.today');
      if (section.kind === 'yesterday') return t('dates.yesterday');
      const sameYear = section.date.getFullYear() === new Date().getFullYear();
      return new Intl.DateTimeFormat(language === 'ur' ? 'ur-PK' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        ...(sameYear ? {} : { year: 'numeric' }),
      }).format(section.date);
    },
    [language, t],
  );

  const renderSection = useCallback(
    ({ item: section }: { item: HistoryDaySection }) => (
      <View>
        <DsSectionLabel testID={`history-section-${section.key}`}>{sectionTitle(section)}</DsSectionLabel>
        <DsRowGroup>
          {section.data.map((entry: BrowserHistoryEntry) => {
            const title = entry.title || entry.hostname || entry.url;
            const clock = formatClock(entry.visitedAt);
            const host = historySubtitle(entry, query);
            return (
              <HistoryDsRow
                key={entry.id}
                hostname={entry.hostname}
                title={title}
                subtitle={clock ? `${host} · ${clock}` : host}
                query={query}
                onPress={() => openEntry(entry.url)}
                onLongPress={() => requestDelete(entry.id)}
                accessibilityLabel={t('history.itemA11y', { title, url: entry.url, relative: formatRelativeDate(entry.visitedAt) })}
                accessibilityHint={t('history.openHint')}
                testID={`history-item-${entry.id}`}
              />
            );
          })}
        </DsRowGroup>
      </View>
    ),
    [openEntry, query, requestDelete, sectionTitle, t],
  );

  const pagesCount = new Intl.NumberFormat(language === 'ur' ? 'ur-PK' : 'en-US').format(total);

  const closeSearch = () => {
    onClearSearch();
    setSearching(false);
  };

  const bindings: GuideBindings<36> = {
    f95: { onPress: () => (searching ? closeSearch() : setSearching(true)), selected: searching, testID: 'history-search-button' },
    f98: { onPress: () => setRangeSheetVisible(true), testID: 'history-clear-range-button' },
    f99: { value: clearOnExit, onChange: (next) => updateSetting('clearHistoryOnExit', next), note: t('browserHistory.clearOnExitHint'), testID: 'history-auto-clear' },
    f101: { value: !saveHistory, onChange: (next) => updateSetting('saveHistory', !next), testID: 'history-disable' },
    f103: { onPress: () => void handleExport(), disabled: exporting, hint: t('browserHistory.exportA11y'), testID: 'history-export-button' },
  };

  const header = (
    <View style={{ gap: ds.space.stack }}>
      <HistoryOffBanner />
      {status === 'loading' ? <HistorySkeleton /> : null}
      {status === 'error' && error ? <HistoryErrorState message={error} onRetry={() => void refresh()} /> : null}
      {status === 'empty' ? <HistoryEmptyState onActionPress={openBrowser} /> : null}
      {status === 'empty-search' ? <HistoryEmptyState variant="search" /> : null}
    </View>
  );

  const footer = (
    <View style={{ gap: 18 }}>
      {loadingMore && whole ? <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('history.loadingAnnouncement')} /> : null}
      {!whole && total > SHOWN_FIRST ? <DsButton variant="secondary" fullWidth label={t('guideUi.showAll', { count: pagesCount })} onPress={() => setShowAll(true)} testID="history-show-all" /> : null}
      {showAll && !searching ? <DsButton variant="secondary" fullWidth label={t('guideUi.showLess')} onPress={() => setShowAll(false)} testID="history-show-less" /> : null}
      {searching ? null : (
        <>
          <GuideGroups screen={36} bindings={bindings} />
          {recentSearchTotal > 0 ? (
            <GuideOther
              items={[
                { id: 'history-clear-searches', label: t('history.clearSearches'), note: t('history.clearSearchesHint'), control: 'button', disabled: clearingSearches, onPress: openClearSearches },
              ]}
            />
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <DsScreen
      testID="history-screen"
      scroll={false}
      fixedHeader={
        <GuideTopBar
          screen={36}
          bindings={bindings}
          subtitle={total === 1 ? t('lightHistory.pagesOne', { count: pagesCount }) : t('lightHistory.pagesOther', { count: pagesCount })}>
          {searching ? (
            <DsSearchField
              value={searchDraft}
              onChangeText={onChangeSearch}
              onSubmitEditing={(event) => onSubmitSearch(event.nativeEvent.text)}
              autoFocus
              returnKeyType="search"
              placeholder={t('history.searchPlaceholder')}
              actions={[{ icon: 'x', accessibilityLabel: t('lightHistory.clearSearchA11y'), onPress: closeSearch, testID: 'history-search-clear' }]}
              testID="history-search-field"
            />
          ) : null}
        </GuideTopBar>
      }>
      <FlatList
        testID="history-list"
        data={status === 'ready' ? sections : []}
        keyExtractor={(section) => section.key}
        renderItem={renderSection}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        onEndReached={() => {
          if (whole && !loadingMore && hasMore) void loadMore();
        }}
        onEndReachedThreshold={0.4}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingTop: 12, paddingBottom: 24, gap: ds.space.stack }}
        style={{ flex: 1, backgroundColor: theme.colors.background }}
      />

      <HistoryDeleteDialog mode="delete" visible={Boolean(deleteTargetId)} loading={deleting} onConfirm={() => void confirmDelete()} onCancel={cancelDelete} />
      <HistoryDeleteDialog
        mode="clearSearches"
        visible={clearSearchesVisible}
        loading={clearingSearches}
        onConfirm={() => void confirmClearSearches()}
        onCancel={cancelClearSearches}
      />
      <ClearBrowsingDataSheet
        visible={rangeSheetVisible}
        onClose={() => setRangeSheetVisible(false)}
        testID="history-clear-range"
      />
    </DsScreen>
  );
});
