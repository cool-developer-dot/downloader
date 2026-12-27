import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Share, ToastAndroid } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import { findInPage } from '@/browser/find/find-in-page.service';
import { ReaderAppearanceSheet } from '@/browser/reader/components/ReaderAppearanceSheet';
import { selectionMenuService } from '@/browser/selection/selection-menu.service';
import { GuideOther, GuideScreen, type GuideBindings } from '@/guide';
import type { DsIconName } from '@/design';
import { useBrowserMenuActions } from '@/browser/components/BrowserOverflowMenu/browser-menu-actions';
import { PAGE_TOOL_SECTIONS, type PageToolId } from '@/browser/components/BrowserOverflowMenu/menu-layout';
import type { BrowserMenuActionId, BrowserMenuFeedback } from '@/browser/components/BrowserOverflowMenu/types';
import { isIncognitoTabId } from '@/browser/incognito/incognito-state';
import { normalizeTextZoom, parseSiteDisplays } from '@/browser/page-display/page-display-settings';
import { pageDisplayRequests } from '@/browser/page-display/page-display-requests';
import { siteKey } from '@/browser/privacy/privacy-settings';
import { readerMode, useReaderAvailable } from '@/browser/reader/reader-mode.service';
import { selectCurrentUrl, selectDesktopMode, useBrowserStore } from '@/browser/stores';
import { extractPageHostname, isValidBrowserPageUrl } from '@/browser/utils';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation } from '@/navigation';
import { useSettingsStore } from '@/store/settings';

import { usePageImages } from './page-images.store';
import { buildTranslateTextUrl, openTabAfterCurrent, pageSelection, searchSelection } from './page-selection.service';

const SECTION_LABELS: Record<(typeof PAGE_TOOL_SECTIONS)[number]['id'], TranslationKey> = {
  page: 'lightPageTools.sectionPage',
  save: 'lightPageTools.sectionSave',
  lists: 'lightPageTools.sectionLists',
  tab: 'lightPageTools.sectionTab',
};

const TOOL_ICONS: Record<PageToolId, DsIconName> = {
  search_site: 'search', devtools: 'code',
  reading_list_add: 'list-checks', copy_link: 'copy', qr_code: 'qr-code', save_page_note: 'notebook-pen', grab_links: 'link',
  save_site: 'save', watch_page: 'eye', open_external: 'external-link',
  saved_pages: 'file-down', notes: 'notebook', highlights: 'highlighter', continue_watching: 'circle-play', recently_watched: 'history',
  duplicate_tab: 'layers', move_to_window: 'app-window', profile: 'user',
};

/** These open a screen of their own (a `>` row); the others act on the page at once (TAP). */
const OPENS_A_SCREEN = new Set<string>(['saved_pages', 'notes', 'highlights', 'continue_watching', 'recently_watched', 'profile', 'devtools', 'grab_links', 'save_site', 'qr_code']);

type Sheet = 'reader' | null;

function toast(message: string): void {
  ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

/**
 * Guide screen 3 "Page menu", from "More tools" in the ⋮: Find in Page in the top bar, its options, Reading, Capture &
 * save and Selected text over the browser menu's actions (`useBrowserMenuActions`); then the other actions under the
 * headings they belong to (`menu-layout.ts`). What the ⋮ menu itself holds isn't repeated here, except Desktop site.
 */
export const PageToolsScreen = memo(function PageToolsScreen() {
  const { t, language } = useTranslation();
  const currentUrl = useBrowserStore(selectCurrentUrl);
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const desktopMode = useBrowserStore(selectDesktopMode);
  const setDesktopMode = useBrowserStore((s) => s.setDesktopMode);
  const incognito = useBrowserStore((s) => isIncognitoTabId(s.activeTabId));
  const hasPage = isValidBrowserPageUrl(currentUrl);
  const host = extractPageHostname(currentUrl);
  const readerAvailable = useReaderAvailable();

  const update = useSettingsStore((s) => s.updateSetting);
  const globalZoom = normalizeTextZoom(useSettingsStore((s) => s.pageTextZoom));
  const sitesRaw = useSettingsStore((s) => s.pageDisplaySites);
  const highlights = useSettingsStore((s) => s.pageHighlights !== false);
  const site = siteKey(currentUrl);
  const textZoom = useMemo(() => {
    const own = site ? parseSiteDisplays(sitesRaw)[site]?.textZoom : undefined;
    return own ?? globalZoom;
  }, [globalZoom, site, sitesRaw]);

  const [sheet, setSheet] = useState<Sheet>(null);
  const closeSheet = useCallback(() => setSheet(null), []);

  // The menu's actions close the menu when done; here that is leaving the screen for the page.
  const back = useCallback(() => navigation.back(), []);
  const onFeedback = useCallback((feedback: BrowserMenuFeedback) => toast(feedback.message), []);
  const { items, handleItemPress } = useBrowserMenuActions({ onClose: back, onFeedback });

  // The page's selection, read once when the screen opens ('' = nothing selected; null = no answer).
  const [selection, setSelection] = useState<string | null>(null);
  useEffect(() => {
    if (!hasPage) return;
    let live = true;
    void pageSelection(activeTabId).then((text) => {
      if (live) setSelection(text);
    });
    return () => {
      live = false;
    };
  }, [activeTabId, hasPage]);

  const withSelection = useCallback(
    (action: (text: string) => void) => () => {
      const text = selection?.trim() ?? '';
      if (!text) {
        toast(t('lightPageTools.selectFirst'));
        return;
      }
      action(text);
    },
    [selection, t],
  );
  const copySelection = withSelection((text) => {
    void Clipboard.setStringAsync(text).then(() => toast(t('browserShare.copied')));
  });
  const shareSelection = withSelection((text) => {
    Share.share({ message: text }).catch(() => undefined);
  });
  const searchSelected = withSelection((text) => {
    const outcome = searchSelection(text);
    if (outcome === 'searched' || outcome === 'searchedTruncated') back();
  });
  const translateSelected = withSelection((text) => {
    const url = buildTranslateTextUrl(text, language);
    if (url && openTabAfterCurrent(url, text)) back();
  });

  const toggleDesktop = useCallback(
    (enabled: boolean) => {
      const tabId = useBrowserStore.getState().activeTabId;
      const tab = useBrowserStore.getState().tabs.find((entry) => entry.id === tabId);
      if (!tab || enabled === tab.desktopMode) return;
      setDesktopMode(enabled, { source: 'user', tabId });
      toast(enabled ? t('browser.desktopSiteEnabled') : t('browser.desktopSiteDisabled'));
    },
    [setDesktopMode, t],
  );

  const openPageDisplay = useCallback(() => {
    back();
    pageDisplayRequests.open();
  }, [back]);

  const sections = useMemo(
    () =>
      PAGE_TOOL_SECTIONS.map(({ id, items: ids }) => ({
        id,
        items: ids.map((itemId) => items.find((item) => item.id === itemId)).filter((item) => item != null),
      })),
    [items],
  );

  const find = useSyncExternalStore(findInPage.subscribe, findInPage.getState, findInPage.getState);
  const findOptions = findInPage.getOptions();
  const pageOnly = !hasPage ? { disabled: true, hint: t('guideNotes.openPageFirst') } : {};
  const saveOnly = !hasPage || incognito ? { disabled: true, hint: t(hasPage ? 'browserAnnotate.watchIncognito' : 'guideNotes.openPageFirst') } : {};
  const openFind = { onPress: () => handleItemPress('find_in_page'), ...pageOnly };
  const reader = (readAloud: boolean) => ({
    onPress: () => {
      back();
      readerMode.open({ readAloud });
    },
    disabled: !hasPage || !readerAvailable,
    note: hasPage && !readerAvailable ? t('browserReader.notArticle') : undefined,
  });

  const bindings: GuideBindings<3> = {
    f66: { ...openFind, testID: 'page-tools-find' },
    f67: { ...openFind, hint: t('guideNotes.matchCount') },
    f68: { ...openFind, hint: t('guideNotes.matchStep') },
    f69: { value: find.open ? find.matchCase : findOptions.matchCase, onChange: (next) => findInPage.setOptions({ matchCase: next }) },
    f70: { value: find.open ? find.wholeWord : findOptions.wholeWord, onChange: (next) => findInPage.setOptions({ wholeWord: next }) },
    f71: { value: findOptions.highlightAll, onChange: (next) => findInPage.setOptions({ highlightAll: next }) },
    f161: { ...reader(false), testID: 'page-tools-reader' },
    f172: { onPress: () => setSheet('reader') },
    f173: { ...reader(true), testID: 'page-tools-read-aloud' },
    f261: {
      value: highlights,
      onChange: (next) => {
        update('pageHighlights', next);
        selectionMenuService.start();
      },
      note: t('guideNotes.highlights'),
    },
    f279: { onPress: () => handleItemPress('draw'), ...saveOnly },
    f174: { onPress: () => handleItemPress('screenshot'), ...saveOnly },
    f175: { onPress: () => handleItemPress('full_page'), ...saveOnly },
    f176: { onPress: () => handleItemPress('print_page'), ...saveOnly, hint: t('guideNotes.saveAsPdf') },
    f177: { onPress: () => handleItemPress('print_page'), ...saveOnly },
    f178: { onPress: () => handleItemPress('save_offline'), ...saveOnly, testID: 'page-tools-save-offline' },
    f280: {
      onPress: () => {
        back();
        usePageImages.getState().show('download');
      },
      ...pageOnly,
    },
    f72: { onPress: searchSelected, testID: 'page-tools-search' },
    f73: { onPress: copySelection, testID: 'page-tools-copy' },
    f74: { onPress: shareSelection, testID: 'page-tools-share' },
    xTranslateSelection: { onPress: translateSelected, testID: 'page-tools-translate' },
    // #281: the page's pictures, to tap the one to read.
    xCopyFromImage: {
      onPress: () => {
        back();
        usePageImages.getState().show('text');
      },
      ...pageOnly,
      testID: 'page-tools-image-text',
    },
  };

  return (
    <GuideScreen screen={3} bindings={bindings} subtitle={hasPage && host ? host : t('lightPageTools.home')} testID="page-tools-screen">
      <GuideOther
        items={[
          { id: 'page-tools-desktop', label: t('lightPageTools.desktopSite'), value: desktopMode, onChange: toggleDesktop, disabled: !hasPage },
          { id: 'page-tools-text-size', label: t('lightPageTools.textSize'), value: `${textZoom}%`, onPress: openPageDisplay, disabled: !hasPage },
          { id: 'page-tools-highlights-page', label: t('browserAnnotate.onThisPage'), onPress: () => handleItemPress('highlights_page'), ...saveOnly },
        ]}
      />
      {sections.map((section) => (
        <GuideOther
          key={section.id}
          heading={t(SECTION_LABELS[section.id])}
          items={section.items.map((item) => ({
            id: `page-tools-more-${item.id}`,
            label: item.label,
            icon: TOOL_ICONS[item.id as PageToolId],
            onPress: () => handleItemPress(item.id as BrowserMenuActionId),
            disabled: !item.enabled,
            control: OPENS_A_SCREEN.has(item.id) ? 'row' : 'button',
          }))}
        />
      ))}
      <ReaderAppearanceSheet visible={sheet === 'reader'} onClose={closeSheet} />
    </GuideScreen>
  );
});
