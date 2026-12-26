import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ToastAndroid, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

import type { ActionSheetItem } from '@/components/bottom-sheets/ActionSheet';
import { ActionSheetModal } from '@/components/bottom-sheets/ActionSheetModal';
import { TabUndoSnackbar } from '@/browser/components/TabUndoSnackbar/TabUndoSnackbar';
import { isIncognitoTabId } from '@/browser/incognito/incognito-state';
import { isIncognitoAvailable, openIncognitoTab } from '@/browser/incognito/incognito.service';
import { announceTabsLimitReached } from '@/browser/services/tabs-limit-notice';
import { selectActiveTabId, selectMountedTabIds, selectTabs, useBrowserStore } from '@/browser/stores';
import { DEFAULT_TAB_SLEEP_AFTER, normalizeTabSleepAfter, TAB_SLEEP_CHOICES, type TabSleepAfter } from '@/browser/tab-sound/tab-sleep';
import { closedTabsNewestFirst } from '@/browser/tabs/closed-tabs';
import { closedTabsService } from '@/browser/tabs/closed-tabs.service';
import { GROUP_COLORS, type GroupsState } from '@/browser/tabs/tab-groups';
import { groupTabsBySite, useClosedGroups, useTabGroups } from '@/browser/tabs/tab-groups.service';
import { dropInOrder, mergeShownOrder } from '@/browser/tabs/tab-grid';
import { canMoveTab, normalizeTabSortOrder, pinnedCount, sortTabsForDisplay, TAB_SORT_ORDERS } from '@/browser/tabs/tab-list-ops';
import { tabSnapshots } from '@/browser/tabs/tab-snapshots';
import type { BrowserTab } from '@/browser/tabs/types';
import { extractPageHostname, isBrowserHomeUrl } from '@/browser/utils';
import {
  DsChip,
  DsChipRow,
  DsRow,
  DsRowGroup,
  DsScreen,
  DsSearchField,
  DsSectionLabel,
  DsText,
  DsTile,
  ds,
} from '@/design';
import { GuideOptions, GuideOther, GuideTopBar, type GuideBindings, type GuideExtra } from '@/guide';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';
import { SLEEP_LABELS } from '@/screens/settings/browser-settings/TabsSettingsSection';
import { useSettingsStore } from '@/store/settings';
import { matchesSearch } from '@/utils/search-text';

import { CloseTabsDialog, type CloseTabsDialogRequest } from './CloseTabsDialog';
import { SortableTabGrid, TAB_GRID_COLUMNS } from './SortableTabGrid';
import { ClosedGroupsSheet, groupTitle, TimelineSheet } from './TabGroupsUI';
import { TabPreviewCard, tabPreviewCardHeight } from './TabPreviewCard';
import { readableTabUrl, sortLabel, tabDisplaySite, tabSiteKey, tabTitleKey } from './tab-display';
import { useTabsScreenPresence } from './useTabsScreenPresence';

type TabsFilter = 'all' | 'groups' | 'incognito' | 'sleeping';

/** A press this soon after a held tile was let go is that same touch. */
const PRESS_AFTER_HOLD_MS = 250;
/** Closed tabs listed before "Show all". */
const CLOSED_SHOWN = 4;

/** B1's order (or sort), with each group's tabs kept together where the group's first tab is (collapse ignored). */
function orderWithGroups(tabs: readonly BrowserTab[], state: GroupsState): BrowserTab[] {
  const out: BrowserTab[] = [];
  const placed = new Set<string>();
  const groupsShown = new Set<string>();
  for (const tab of tabs) {
    if (placed.has(tab.id)) continue;
    const groupId = state.membership[tab.id];
    if (!groupId) {
      out.push(tab);
      placed.add(tab.id);
      continue;
    }
    if (groupsShown.has(groupId)) continue;
    groupsShown.add(groupId);
    for (const member of tabs) {
      if (state.membership[member.id] === groupId && !placed.has(member.id)) {
        out.push(member);
        placed.add(member.id);
      }
    }
  }
  return out;
}

/** Its page is unloaded (the start page has none to unload). */
function isAsleep(tab: BrowserTab, mountedTabIds: readonly string[]): boolean {
  return !mountedTabIds.includes(tab.id) && !isBrowserHomeUrl(tab.url);
}

let prunedOnce = false;

/**
 * Guide screen 2 "Tabs": Search Tabs and Reopen Closed Tab in the top bar, the Tab strip and Smart tabs pills, then a
 * card with a picture and an ✕ for each open tab, the recently closed tabs and what the guide leaves out. The tab
 * logic is the store's and B1–B3's services.
 */
export const TabsScreen = memo(function TabsScreen() {
  useTabsScreenPresence();
  const { t } = useTranslation();
  const window = useWindowDimensions();
  const tabs = useBrowserStore(selectTabs);
  const activeTabId = useBrowserStore(selectActiveTabId);
  const mountedTabIds = useBrowserStore(selectMountedTabIds);
  const groupsState = useTabGroups();
  const closedGroups = useClosedGroups();
  const sortOrder = normalizeTabSortOrder(useSettingsStore((s) => s.tabSortOrder));
  const sleepAfter = normalizeTabSleepAfter(useSettingsStore((s) => s.tabSleepAfter));
  const autoGroup = useSettingsStore((s) => s.groupTabsFromOpener === true);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const closedStack = useSyncExternalStore(closedTabsService.subscribe, closedTabsService.getSnapshot);
  const closedTabs = useMemo(() => closedTabsNewestFirst(closedStack), [closedStack]);

  const [filter, setFilter] = useState<TabsFilter>('all');
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<'sort' | 'sleep' | 'timeline' | 'closedGroups' | null>(null);
  const [searching, setSearching] = useState(false);
  const previews = useSettingsStore((s) => s.tabPreviews !== false);
  const audioIndicator = useSettingsStore((s) => s.tabAudioIndicator !== false);
  const closeSheet = useCallback(() => setSheet(null), []);
  const [allClosedShown, setAllClosedShown] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [closeRequest, setCloseRequest] = useState<CloseTabsDialogRequest | null>(null);

  // Stale preview files of long-gone tabs are cleaned once per app run, as the old switcher did when it opened.
  useEffect(() => {
    if (prunedOnce) return;
    prunedOnce = true;
    tabSnapshots.prune([...tabs.map((tab) => tab.id), ...closedTabsService.getAll().map((entry) => entry.id)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with the tabs open at that moment
  }, []);

  const ordered = useMemo(
    () => orderWithGroups(sortTabsForDisplay(tabs, sortOrder, tabSiteKey, tabTitleKey), groupsState),
    [groupsState, sortOrder, tabs],
  );
  const trimmedQuery = query.trim();
  const shown = useMemo(() => {
    const byFilter = ordered.filter((tab) => {
      switch (filter) {
        case 'groups':
          return groupsState.membership[tab.id] != null;
        case 'incognito':
          return isIncognitoTabId(tab.id);
        case 'sleeping':
          return isAsleep(tab, mountedTabIds);
        default:
          return true;
      }
    });
    return trimmedQuery
      ? byFilter.filter((tab) => matchesSearch(trimmedQuery, [tab.title, readableTabUrl(tab.url), tabDisplaySite(tab, t)]))
      : byFilter;
  }, [filter, groupsState.membership, mountedTabIds, ordered, t, trimmedQuery]);

  // Hold a card and drag it to another place. In a sorted list the drop makes what is on screen the user's own order.
  const dragEnabled = !trimmedQuery && shown.length > 1;
  const shownIds = useMemo(() => shown.map((tab) => tab.id), [shown]);
  const handleDrop = useCallback(
    (tabId: string, slot: number) => {
      const dropped = dropInOrder(shownIds, tabId, slot, groupsState.membership);
      useBrowserStore.getState().setTabOrder(mergeShownOrder(ordered.map((tab) => tab.id), dropped));
      if (sortOrder !== 'manual') {
        updateSetting('tabSortOrder', 'manual');
        ToastAndroid.show(t('browserTabs.sortedByHand'), ToastAndroid.SHORT);
      }
    },
    [groupsState.membership, ordered, shownIds, sortOrder, t, updateSetting],
  );
  const handleMoveBy = useCallback((tabId: string, delta: -1 | 1) => {
    useBrowserStore.getState().moveTabBy(tabId, delta);
  }, []);

  const subtitle = useMemo(() => {
    const groupCount = groupsState.groups.length;
    return t('lightTabs.subtitle', {
      tabs: tabs.length === 1 ? t('lightTabs.tabsOne') : t('browserTabGroups.closedGroupTabs', { count: tabs.length }),
      groups: groupCount === 1 ? t('lightTabs.groupsOne') : t('lightTabs.groupsOther', { count: groupCount }),
    });
  }, [groupsState.groups.length, t, tabs.length]);

  const handleNewTab = useCallback(() => {
    const result = useBrowserStore.getState().createTab();
    if (result.status === 'LIMIT_REACHED') {
      announceTabsLimitReached();
      return;
    }
    navigation.back();
  }, []);

  const incognitoAvailable = useMemo(() => isIncognitoAvailable(), []);
  const handleNewIncognitoTab = useCallback(() => {
    void openIncognitoTab().then((outcome) => {
      if (outcome === 'opened') navigation.back();
    });
  }, []);

  // A hold ends in a move or the options: letting go must not open the tab as well.
  const heldRef = useRef({ held: false, endedAt: 0 });
  const handleDragChange = useCallback((next: boolean) => {
    heldRef.current = { held: next, endedAt: Date.now() };
    setDragging(next);
  }, []);
  const justHeld = () => heldRef.current.held || Date.now() - heldRef.current.endedAt < PRESS_AFTER_HOLD_MS;
  const handleSelect = useCallback((tabId: string) => {
    if (justHeld()) return;
    useBrowserStore.getState().switchTab(tabId);
    navigation.back();
  }, []);
  const handleClose = useCallback((tabId: string) => {
    if (justHeld()) return;
    useBrowserStore.getState().closeTab(tabId);
  }, []);

  const handleOptions = useCallback((tabId: string) => {
    navigation.push(`${routePaths.browserTabOptions}?tabId=${encodeURIComponent(tabId)}`);
  }, []);

  const handleAutoGroup = useCallback(
    (next: boolean) => {
      updateSetting('groupTabsFromOpener', next);
      if (next) groupTabsBySite();
    },
    [updateSetting],
  );

  /** Back at its old place, in front, and on to the page (the tab closed last when no id is given). */
  const handleReopen = useCallback(
    (closedTabId?: string) => {
      const outcome = useBrowserStore.getState().reopenClosedTab(closedTabId);
      if (outcome.status === 'LIMIT_REACHED') {
        announceTabsLimitReached();
      } else if (outcome.status === 'RESTORED') {
        AccessibilityInfo.announceForAccessibility(t('browserTabs.reopened'));
        navigation.back();
      } else {
        ToastAndroid.show(t('browserTabs.noClosedTabs'), ToastAndroid.SHORT);
      }
    },
    [t],
  );

  const requestCloseAll = useCallback(() => {
    setCloseRequest({
      kind: 'all',
      unpinnedCount: tabs.filter((tab) => !tab.pinned).length,
      pinnedCount: tabs.filter((tab) => tab.pinned).length,
    });
  }, [tabs]);

  const confirmClose = useCallback((includePinned: boolean) => {
    setCloseRequest(null);
    useBrowserStore.getState().closeAllTabs({ includePinned });
  }, []);

  const sortActions = useMemo(
    (): ActionSheetItem[] =>
      TAB_SORT_ORDERS.map((order) => ({
        id: `sort_${order}`,
        label: sortLabel(order, t),
        selected: order === sortOrder,
        onPress: () => updateSetting('tabSortOrder', order),
      })),
    [sortOrder, t, updateSetting],
  );
  const sleepOptions = useMemo(
    (): ChoiceOption<TabSleepAfter>[] => TAB_SLEEP_CHOICES.map((value) => ({ value, label: t(SLEEP_LABELS[value]) })),
    [t],
  );

  // The page: a dragged card near its edge scrolls it, and it opens with the tab in front on screen.
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const scroll = useMemo(() => ({ ref: scrollRef, y: scrollY }), [scrollRef, scrollY]);
  const cardHeight = useCallback((width: number) => tabPreviewCardHeight(width, window.fontScale), [window.fontScale]);
  // Once, when both sizes are known (either may be reported first).
  const layoutRef = useRef({ placed: false, viewport: 0, gridY: 0, gridWidth: 0 });
  const showActiveTab = useCallback(() => {
    const layout = layoutRef.current;
    if (layout.placed || layout.viewport <= 0 || layout.gridWidth <= 0) return;
    layout.placed = true;
    const rowHeight = cardHeight((layout.gridWidth + ds.space.grid) / TAB_GRID_COLUMNS - ds.space.grid) + ds.space.grid;
    const row = Math.floor(Math.max(0, shownIds.indexOf(activeTabId)) / TAB_GRID_COLUMNS);
    const hidden = layout.gridY + (row + 1) * rowHeight - layout.viewport;
    if (hidden > 0) scrollRef.current?.scrollTo({ y: hidden, animated: false });
  }, [activeTabId, cardHeight, scrollRef, shownIds]);
  const handlePageLayout = useCallback(
    (event: LayoutChangeEvent) => {
      layoutRef.current.viewport = event.nativeEvent.layout.height;
      showActiveTab();
    },
    [showActiveTab],
  );
  const handleGridLayout = useCallback(
    (event: LayoutChangeEvent) => {
      layoutRef.current.gridY = event.nativeEvent.layout.y;
      layoutRef.current.gridWidth = event.nativeEvent.layout.width;
      showActiveTab();
    },
    [showActiveTab],
  );

  const newTileForIncognito = filter === 'incognito' && incognitoAvailable;
  const shownClosed = allClosedShown ? closedTabs : closedTabs.slice(0, CLOSED_SHOWN);
  const emptyNote =
    shown.length > 0
      ? null
      : trimmedQuery
        ? t('browserTabs.noMatches', { query: trimmedQuery })
        : filter === 'groups'
          ? t('lightTabs.noGroups')
          : filter === 'sleeping'
            ? t('lightTabs.noSleeping')
            : null;

  const closeSearch = () => {
    setQuery('');
    setSearching(false);
  };
  const say = (message: string) => {
    ToastAndroid.show(message, ToastAndroid.LONG);
    AccessibilityInfo.announceForAccessibility(message);
  };
  const bindings: GuideBindings<2> = {
    f13: { onPress: () => (searching ? closeSearch() : setSearching(true)), selected: searching, testID: 'browser-tabs-search-button' },
    f3: { onPress: () => handleReopen(), testID: 'browser-tabs-reopen' },
    f6: { onPress: () => setFilter(filter === 'groups' ? 'all' : 'groups'), selected: filter === 'groups', testID: 'browser-tabs-filter-groups' },
    f14: { onPress: () => updateSetting('tabPreviews', !previews), selected: previews, testID: 'browser-tabs-previews' },
    f15: { value: sleepAfter !== 'off', onChange: (next) => updateSetting('tabSleepAfter', next ? DEFAULT_TAB_SLEEP_AFTER : 'off'), testID: 'browser-tabs-sleep-switch' },
    f17: { value: sortOrder !== 'manual', onChange: (next) => updateSetting('tabSortOrder', next ? 'lastUsed' : 'manual'), testID: 'browser-tabs-auto-sort' },
    f11: {
      onPress: () => {
        if (sortOrder !== 'manual') updateSetting('tabSortOrder', 'manual');
        say(t('guideNotes.dragTabs'));
      },
      selected: sortOrder === 'manual',
      testID: 'browser-tabs-drag',
    },
    f283: { value: audioIndicator, onChange: (next) => updateSetting('tabAudioIndicator', next), testID: 'browser-tabs-audio-indicator' },
    f258: { onPress: () => handleAutoGroup(!autoGroup), selected: autoGroup, hint: t('lightTabs.smartGroupingHint'), testID: 'browser-tabs-smart-grouping' },
    f259: { onPress: () => setSheet('timeline'), hint: t('lightTabs.timelineHint'), testID: 'browser-tabs-timeline' },
    f288: {
      onPress: () => (closedGroups.length > 0 ? setSheet('closedGroups') : say(t('guideNotes.noClosedGroups'))),
      testID: 'browser-tabs-closed-groups',
    },
  };
  const other: GuideExtra[] = [
    ...(incognitoAvailable ? [{ id: 'browser-tabs-new-incognito', label: t('browserIncognito.newTab'), control: 'button' as const, onPress: handleNewIncognitoTab }] : []),
    { id: 'browser-tabs-group-by-site', label: t('browserTabGroups.groupBySite'), control: 'button', onPress: groupTabsBySite },
    { id: 'browser-tabs-sort', label: t('browserTabs.sortTabs'), value: sortLabel(sortOrder, t), onPress: () => setSheet('sort') },
    { id: 'browser-tabs-sleep', label: t('browserTabSound.sleep'), note: t('browserTabSound.sleepHint'), value: t(SLEEP_LABELS[sleepAfter]), onPress: () => setSheet('sleep') },
    { id: 'browser-tabs-close-all', label: t('browserTabs.closeAll'), control: 'button', onPress: requestCloseAll },
  ];

  return (
    <DsScreen
      testID="browser-tabs-screen"
      scroll={false}
      fixedHeader={
        <GuideTopBar screen={2} bindings={bindings} subtitle={subtitle}>
          {searching ? (
            <DsSearchField
              testID="browser-tabs-search"
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder={t('browserTabs.searchPlaceholder')}
              accessibilityLabel={t('browserTabs.searchA11y')}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              actions={[{ icon: 'x', accessibilityLabel: t('browserTabs.clearSearchA11y'), onPress: closeSearch }]}
            />
          ) : null}
        </GuideTopBar>
      }>
      <Animated.ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingTop: 14, paddingBottom: 88, gap: 16 }}
        onLayout={handlePageLayout}
        onScroll={onScroll}
        scrollEventThrottle={16}
        scrollEnabled={!dragging}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {searching ? null : <GuideOptions screen={2} bindings={bindings} />}
        <DsChipRow>
          <DsChip label={t('downloads.filterAll')} selected={filter === 'all'} onPress={() => setFilter('all')} testID="browser-tabs-filter-all" />
          <DsChip label={t('browserIncognito.badge')} selected={filter === 'incognito'} onPress={() => setFilter('incognito')} testID="browser-tabs-filter-incognito" />
          <DsChip label={t('lightTabs.filterSleeping')} selected={filter === 'sleeping'} onPress={() => setFilter('sleeping')} testID="browser-tabs-filter-sleeping" />
        </DsChipRow>
        {emptyNote ? (
          <DsText variant="body" align="center" accessibilityLiveRegion="polite" style={{ paddingVertical: 8 }}>
            {emptyNote}
          </DsText>
        ) : null}
        <View onLayout={handleGridLayout}>
          <SortableTabGrid
            testID="browser-tabs-grid"
            tabIds={shownIds}
            pinnedCount={pinnedCount(shown)}
            dragEnabled={dragEnabled}
            tileHeight={cardHeight}
            scroll={scroll}
            onDragChange={handleDragChange}
            onDrop={handleDrop}
            onHold={handleOptions}
            tiles={shown.map((tab) => {
              const groupId = groupsState.membership[tab.id];
              const group = groupId ? groupsState.groups.find((g) => g.id === groupId) : undefined;
              const byHand = dragEnabled && sortOrder === 'manual';
              return (
                <TabPreviewCard
                  key={tab.id}
                  tab={tab}
                  active={tab.id === activeTabId}
                  sleeping={isAsleep(tab, mountedTabIds)}
                  groupName={group ? groupTitle(t, group) : null}
                  groupColor={group ? GROUP_COLORS[group.color] : null}
                  dragEnabled={dragEnabled}
                  canMoveUp={byHand && canMoveTab(tabs, tab.id, -1)}
                  canMoveDown={byHand && canMoveTab(tabs, tab.id, 1)}
                  onSelect={handleSelect}
                  onClose={handleClose}
                  onOptions={handleOptions}
                  onMoveBy={handleMoveBy}
                />
              );
            })}
            trailing={
              <DsTile
                icon="plus"
                label={t('lightTabs.newTile')}
                accessibilityLabel={newTileForIncognito ? t('browserIncognito.newTabA11y') : t('browser.newTabA11y')}
                onPress={newTileForIncognito ? handleNewIncognitoTab : handleNewTab}
                testID="browser-tabs-new-tile"
              />
            }
          />
        </View>

        {trimmedQuery ? null : (
          <>
            <DsSectionLabel>{t('lightTabs.recentlyClosed')}</DsSectionLabel>
            <DsRowGroup testID="browser-tabs-recently-closed">
              {shownClosed.length === 0 ? <DsRow key="none" icon="undo-2" title={t('browserTabs.noClosedTabs')} disabled testID="browser-tabs-none-closed" /> : null}
              {shownClosed.map((entry) => {
                const site = isBrowserHomeUrl(entry.url) ? '' : extractPageHostname(entry.url);
                const title = isBrowserHomeUrl(entry.url) ? t('browserTabs.startPage') : entry.title.trim() || site || t('browserTabs.untitled');
                return (
                  <DsRow
                    key={entry.id}
                    icon="undo-2"
                    title={title}
                    subtitle={site && site !== title ? site : undefined}
                    trailing="none"
                    onPress={() => handleReopen(entry.id)}
                    accessibilityHint={t('lightTabs.reopenHint')}
                    testID={`browser-tabs-closed-${entry.id.slice(0, 8)}`}
                  />
                );
              })}
              {closedTabs.length > shownClosed.length ? (
                <DsRow
                  key="all"
                  icon="chevron-down"
                  title={t('lightTabs.showAllClosed', { count: closedTabs.length })}
                  trailing="none"
                  onPress={() => setAllClosedShown(true)}
                  testID="browser-tabs-closed-all"
                />
              ) : null}
            </DsRowGroup>
            <GuideOther items={other} />
          </>
        )}
      </Animated.ScrollView>
      <TabUndoSnackbar visible bottom={12} testID="browser-tabs-undo" />

      {sheet === 'timeline' ? <TimelineSheet visible onClose={closeSheet} onSelect={handleSelect} onReopen={handleReopen} /> : null}
      <ClosedGroupsSheet visible={sheet === 'closedGroups'} onClose={closeSheet} />
      <ActionSheetModal visible={sheet === 'sort'} actions={sortActions} title={t('browserTabs.sortTabs')} onClose={closeSheet} testID="browser-tabs-sort-sheet" />
      <ChoiceSheet
        visible={sheet === 'sleep'}
        title={t('browserTabSound.sleep')}
        options={sleepOptions}
        value={sleepAfter}
        onSelect={(next) => updateSetting('tabSleepAfter', next)}
        onClose={closeSheet}
        testID="browser-tabs-sleep-sheet"
      />
      <CloseTabsDialog request={closeRequest} onCancel={() => setCloseRequest(null)} onConfirm={confirmClose} />
    </DsScreen>
  );
});
