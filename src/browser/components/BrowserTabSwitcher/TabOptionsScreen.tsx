import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ToastAndroid } from 'react-native';

import { canOpenInNewTab } from '@/browser/actions/open-link-in-new-tab';
import { isIncognitoTabId } from '@/browser/incognito/incognito-state';
import { openIncognitoTab } from '@/browser/incognito/incognito.service';
import { backHistoryRequests } from '@/browser/navigation/back-history-requests';
import { canMoveTabToWindow, moveTabToWindow } from '@/browser/profiles/browser-window.service';
import { announceTabsLimitReached } from '@/browser/services/tabs-limit-notice';
import { selectActiveTabId, selectMountedTabIds, selectTabs, useBrowserStore } from '@/browser/stores';
import { useTabSound } from '@/browser/tab-sound/components/TabSoundButton';
import { TabVolumeSheet } from '@/browser/tab-sound/components/TabVolumeSheet';
import { tabAudio } from '@/browser/tab-sound/tab-audio.service';
import { backgroundTabNotice } from '@/browser/tabs/background-tab-notice';
import { getGroupsState } from '@/browser/tabs/tab-groups-state';
import { takeTabOutOfGroup, useTabGroups } from '@/browser/tabs/tab-groups.service';
import { canMoveTab, normalizeTabSortOrder } from '@/browser/tabs/tab-list-ops';
import { DsScreen } from '@/design';
import { GuideScreen, type GuideBindings, type GuideExtra } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import { useSettingsStore } from '@/store/settings';

import { CloseTabsDialog, type CloseTabsDialogRequest } from './CloseTabsDialog';
import { AddToGroupSheet } from './TabGroupsUI';
import { tabDisplayTitle } from './tab-display';
import { useTabsScreenPresence } from './useTabsScreenPresence';
import { isDarkThemeMode } from '@/theme/theme-preference';

export type TabOptionsScreenProps = {
  tabId: string;
};

type CloseRequest = CloseTabsDialogRequest & { keepTabId: string | null };

/** Back past the Tabs screen to the page (after an action that put a new tab in front). */
function backToBrowser(): void {
  try {
    navigation.dismiss(2);
  } catch {
    navigation.back();
  }
}

/**
 * Guide screen 35 "Long-press menu": the options of one tab, opened by holding its card. The guide's rows, then what
 * it leaves out: group, sleep, Move up / Move down (reordering without dragging) and Close tab.
 */
export const TabOptionsScreen = memo(function TabOptionsScreen({ tabId }: TabOptionsScreenProps) {
  useTabsScreenPresence();
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const tabs = useBrowserStore(selectTabs);
  const activeTabId = useBrowserStore(selectActiveTabId);
  const mountedTabIds = useBrowserStore(selectMountedTabIds);
  const groupsState = useTabGroups();
  const sound = useTabSound(tabId);
  const sortOrder = normalizeTabSortOrder(useSettingsStore((s) => s.tabSortOrder));
  const tab = useMemo(() => tabs.find((entry) => entry.id === tabId) ?? null, [tabId, tabs]);

  const [closeRequest, setCloseRequest] = useState<CloseRequest | null>(null);
  const [groupPickerTabId, setGroupPickerTabId] = useState<string | null>(null);
  const [volumeOpen, setVolumeOpen] = useState(false);
  // Set before an action of ours removes the tab, so the "closed elsewhere" exit below stays quiet.
  const leavingRef = useRef(false);

  const leave = useCallback(() => {
    leavingRef.current = true;
    navigation.back();
  }, []);

  // The tab closed while this screen was open (Undo, a group closing, a window): nothing to show, go back.
  useEffect(() => {
    if (tab || leavingRef.current) return;
    leavingRef.current = true;
    ToastAndroid.show(t('lightTabs.tabGone'), ToastAndroid.SHORT);
    navigation.back();
  }, [t, tab]);

  const active = tab?.id === activeTabId;
  const grouped = Boolean(groupsState.membership[tabId]);
  const awake = mountedTabIds.includes(tabId);
  const canSleep = Boolean(tab) && !active && !sound.playing && awake;
  const webPage = tab ? canOpenInNewTab(tab.url) : false;
  const canMoveWindow = canMoveTabToWindow(tab);
  const canMoveUp = sortOrder === 'manual' && canMoveTab(tabs, tabId, -1);
  const canMoveDown = sortOrder === 'manual' && canMoveTab(tabs, tabId, 1);

  const handleDuplicate = useCallback(() => {
    const result = useBrowserStore.getState().duplicateTab(tabId);
    if (result.status === 'LIMIT_REACHED') {
      announceTabsLimitReached();
      return;
    }
    leave();
  }, [leave, tabId]);

  // B20 #16, as the overflow menu does it.
  const handleMoveToWindow = useCallback(async () => {
    leavingRef.current = true;
    const outcome = await moveTabToWindow(tabId, {
      rtl: rtl.isRtl,
      dark: isDarkThemeMode(theme.mode),
      colors: {
        background: theme.colors.background,
        surface: theme.colors.surface,
        text: theme.colors.textPrimary,
        textSecondary: theme.colors.textSecondary,
        accent: theme.colors.primary,
      },
      labels: {
        back: t('browserProfiles.windowBack'),
        forward: t('browserProfiles.windowForward'),
        reload: t('browserProfiles.windowReload'),
        stop: t('browserProfiles.windowStop'),
        moveBack: t('browserProfiles.windowMoveBack'),
        close: t('browserProfiles.windowClose'),
      },
    });
    if (outcome === 'moved') {
      AccessibilityInfo.announceForAccessibility(t('browserProfiles.moved'));
      navigation.back();
      return;
    }
    leavingRef.current = false;
    ToastAndroid.show(t('browserProfiles.moveFailed'), ToastAndroid.SHORT);
  }, [rtl.isRtl, t, tabId, theme]);

  const handleGroup = useCallback(() => {
    if (grouped) {
      takeTabOutOfGroup(tabId);
      leave();
      return;
    }
    setGroupPickerTabId(tabId);
  }, [grouped, leave, tabId]);

  const handleGroupPickerClose = useCallback(() => {
    setGroupPickerTabId(null);
    // A group was chosen (the sheet's action ran before it closed): done here.
    if (getGroupsState().membership[tabId]) leave();
  }, [leave, tabId]);

  const handleSleep = useCallback(() => {
    if (!canSleep) {
      ToastAndroid.show(t('lightTabs.sleepTabBlocked'), ToastAndroid.SHORT);
      return;
    }
    useBrowserStore.getState().sleepTabs([tabId]);
    leave();
  }, [canSleep, leave, t, tabId]);

  const requestClose = useCallback(
    (kind: 'others' | 'all') => {
      const candidates = tabs.filter((entry) => kind === 'all' || entry.id !== tabId);
      setCloseRequest({
        kind,
        keepTabId: kind === 'others' ? tabId : null,
        unpinnedCount: candidates.filter((entry) => !entry.pinned).length,
        pinnedCount: candidates.filter((entry) => entry.pinned).length,
      });
    },
    [tabId, tabs],
  );

  const confirmClose = useCallback(
    (includePinned: boolean) => {
      const request = closeRequest;
      setCloseRequest(null);
      if (!request) return;
      leavingRef.current = true;
      const store = useBrowserStore.getState();
      if (request.kind === 'all') {
        store.closeAllTabs({ includePinned });
      } else if (request.keepTabId) {
        store.closeOtherTabs(request.keepTabId, { includePinned });
      }
      navigation.back();
    },
    [closeRequest],
  );

  // B6 #51: this page again, in a tab behind this one (incognito stays incognito).
  const handleOpenInBackground = useCallback(() => {
    if (!tab || !webPage) return;
    const incognito = isIncognitoTabId(tab.id);
    const outcome = useBrowserStore
      .getState()
      .openTabInBackground(tab.url, { title: tab.title, ...(incognito ? { incognito: true } : {}) });
    if (outcome.status === 'LIMIT_REACHED') {
      announceTabsLimitReached();
      return;
    }
    backgroundTabNotice.offer(outcome.tabId);
    leave();
  }, [leave, tab, webPage]);

  // B11 #52: this page in a new incognito tab, in front.
  const handleOpenInIncognito = useCallback(() => {
    if (!tab) return;
    leavingRef.current = true;
    void openIncognitoTab(webPage ? tab.url : undefined).then((outcome) => {
      if (outcome === 'opened') backToBrowser();
      else leavingRef.current = false;
    });
  }, [tab, webPage]);

  const handleMoveBy = useCallback(
    (delta: -1 | 1) => {
      useBrowserStore.getState().moveTabBy(tabId, delta);
      const next = useBrowserStore.getState().tabs;
      const position = next.findIndex((entry) => entry.id === tabId) + 1;
      AccessibilityInfo.announceForAccessibility(t('browserTabs.movedTo', { position, count: next.length }));
    },
    [t, tabId],
  );

  const handleCloseTab = useCallback(() => {
    leavingRef.current = true;
    useBrowserStore.getState().closeTab(tabId);
    navigation.back();
  }, [tabId]);

  // B6 #44: the earlier pages of this tab, on the page (the sheet belongs to the browser screen).
  const handleBackHistory = useCallback(() => {
    leavingRef.current = true;
    useBrowserStore.getState().switchTab(tabId);
    backToBrowser();
    backHistoryRequests.open();
  }, [tabId]);

  if (!tab) {
    return <DsScreen testID="browser-tab-options-screen" />;
  }

  const bindings: GuideBindings<35> = {
    f5: { value: tab.pinned, onChange: (next) => useBrowserStore.getState().setTabPinned(tab.id, next), testID: 'browser-tab-option-pin' },
    f7: { onPress: handleDuplicate, testID: 'browser-tab-option-duplicate' },
    f8: { value: sound.muted, onChange: (next) => tabAudio.setMuted(tabId, next), testID: 'browser-tab-option-mute' },
    f220: { onPress: () => setVolumeOpen(true), testID: 'browser-tab-option-volume' },
    f16: { onPress: () => void handleMoveToWindow(), disabled: !canMoveWindow, testID: 'browser-tab-option-window' },
    f9: { onPress: () => requestClose('others'), disabled: tabs.length <= 1, testID: 'browser-tab-option-close-others' },
    f10: { onPress: () => requestClose('all'), testID: 'browser-tab-option-close-all' },
    f51: { onPress: handleOpenInBackground, disabled: !webPage, note: t('lightTabs.openInBackgroundHint'), testID: 'browser-tab-option-background' },
    f52: { onPress: handleOpenInIncognito, note: t('lightTabs.openInIncognitoHint'), testID: 'browser-tab-option-incognito' },
    f44: { onPress: handleBackHistory, testID: 'browser-tab-option-back-history' },
  };
  const other: GuideExtra[] = [
    { id: 'browser-tab-option-group', label: grouped ? t('browserTabGroups.removeFromGroup') : t('browserTabGroups.addToGroup'), onPress: handleGroup },
    { id: 'browser-tab-option-sleep', label: t('lightTabs.sleepTab'), note: canSleep ? undefined : t('lightTabs.sleepTabBlocked'), control: 'button', disabled: !canSleep, onPress: handleSleep },
    { id: 'browser-tab-option-move-up', label: t('browserTabs.moveUp'), control: 'button', disabled: !canMoveUp, onPress: () => handleMoveBy(-1) },
    { id: 'browser-tab-option-move-down', label: t('browserTabs.moveDown'), control: 'button', disabled: !canMoveDown, onPress: () => handleMoveBy(1) },
    { id: 'browser-tab-option-close', label: t('browserTabs.closeTab'), control: 'button', onPress: handleCloseTab },
  ];

  return (
    <GuideScreen screen={35} title={t('guideNotes.tabOptions')} subtitle={tabDisplayTitle(tab, t)} bindings={bindings} other={other} testID="browser-tab-options-screen">
      <AddToGroupSheet tabId={groupPickerTabId} onClose={handleGroupPickerClose} />
      <TabVolumeSheet tabId={volumeOpen ? tabId : null} title={tabDisplayTitle(tab, t)} onClose={() => setVolumeOpen(false)} />
      <CloseTabsDialog request={closeRequest} onCancel={() => setCloseRequest(null)} onConfirm={confirmClose} />
    </GuideScreen>
  );
});
