import { memo, useCallback, useMemo } from 'react';
import { ToastAndroid } from 'react-native';

import { findInPage } from '@/browser/find/find-in-page.service';
import { readSelectionBeforeLeaving } from '@/browser/page-tools/page-selection.service';
import { goForwardActiveTab, reloadActiveTab, stopLoadingActiveTab } from '@/browser/services/active-tab-navigation.service';
import { selectCanGoForward, selectCurrentUrl, selectIsLoading, useBrowserStore } from '@/browser/stores';
import { isValidBrowserPageUrl } from '@/browser/utils';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';

import { useBrowserMenuActions } from './browser-menu-actions';
import { BrowserOverflowMenu } from './BrowserOverflowMenu';
import { POPUP_GROUPS, POPUP_ICONS } from './menu-layout';
import type { BrowserMenuFeedback, BrowserOverflowAnchor, BrowserPopupItem, BrowserPopupItemId } from './types';

/** The menu's window takes this long to go; Android opens the keyboard only for a field in the window in front. */
const MENU_GONE_MS = 250;

/** Shown on the page; the action itself announces it to TalkBack. */
function showFeedback({ message }: BrowserMenuFeedback): void {
  ToastAndroid.show(message, ToastAndroid.SHORT);
}

/**
 * The browser's ⋮ menu, as short as other browsers keep it (`menu-layout.ts`): forward, bookmark, share and reload as
 * icons, then the everyday rows; "More tools" opens Page tools. Mounted only while open.
 */
export const BrowserMenu = memo(function BrowserMenu({
  anchor,
  onClose,
  testID,
}: {
  /** The button it opens from; null = the top corner. */
  anchor: BrowserOverflowAnchor | null;
  onClose: () => void;
  testID?: string;
}) {
  const { t, rtl } = useTranslation();
  const hasPage = isValidBrowserPageUrl(useBrowserStore(selectCurrentUrl));
  const canGoForward = useBrowserStore(selectCanGoForward);
  const loading = useBrowserStore(selectIsLoading);
  const { items, handleItemPress, handleDesktopToggle } = useBrowserMenuActions({ onClose, onFeedback: showFeedback });

  const byId = useMemo(() => {
    const extra: BrowserPopupItem[] = [
      {
        id: 'forward',
        icon: rtl.isRtl ? 'arrow-left' : 'arrow-right',
        label: t('browser.goForward'),
        accessibilityLabel: t('browser.goForward'),
        kind: 'action',
        enabled: canGoForward,
      },
      {
        id: 'reload',
        icon: loading ? 'close' : 'refresh',
        label: t(loading ? 'browserAddress.stopLoading' : 'browserAddress.reloadPage'),
        accessibilityLabel: t(loading ? 'browserAddress.stopLoading' : 'browserAddress.reloadPage'),
        kind: 'action',
        enabled: hasPage,
      },
      {
        id: 'downloads',
        icon: 'download-outline',
        label: t('browser.downloads'),
        accessibilityLabel: t('browser.downloads'),
        kind: 'action',
        enabled: true,
      },
      {
        id: 'more_tools',
        icon: 'dots-horizontal',
        label: t('lightPageTools.moreTools'),
        accessibilityLabel: t('lightPageTools.moreToolsA11y'),
        kind: 'action',
        enabled: true,
      },
    ];
    return new Map<BrowserPopupItemId, BrowserPopupItem>([...items, ...extra].map((item) => [item.id, item]));
  }, [canGoForward, hasPage, items, loading, rtl.isRtl, t]);

  const pick = (ids: readonly BrowserPopupItemId[]) => ids.map((id) => byId.get(id)).filter((item) => item != null);
  const icons = hasPage ? pick(POPUP_ICONS) : [];
  const rows = POPUP_GROUPS.filter((group) => hasPage || !group.page).flatMap((group) =>
    pick(group.items).map((item, index) => ({ ...item, showDividerBefore: index === 0 })),
  );

  const handlePress = useCallback(
    (id: BrowserPopupItemId) => {
      switch (id) {
        case 'forward':
          onClose();
          goForwardActiveTab();
          break;
        case 'reload':
          onClose();
          if (loading) stopLoadingActiveTab();
          else reloadActiveTab();
          break;
        case 'find_in_page':
          onClose();
          setTimeout(() => findInPage.open(), MENU_GONE_MS);
          break;
        case 'more_tools':
          readSelectionBeforeLeaving(useBrowserStore.getState().activeTabId);
          onClose();
          navigation.push(routePaths.browserPageTools);
          break;
        default:
          handleItemPress(id);
      }
    },
    [handleItemPress, loading, onClose],
  );

  return (
    <BrowserOverflowMenu
      visible
      anchor={anchor}
      icons={icons}
      items={rows}
      onClose={onClose}
      onItemPress={handlePress}
      onDesktopToggle={handleDesktopToggle}
      testID={testID}
    />
  );
});
