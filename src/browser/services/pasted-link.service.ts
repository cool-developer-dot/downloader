/**
 * A link the user pasted into the address bar, or shared/opened with VidoraX: the direct analyzer reads its page
 * first, then the tab navigates to it as usual. The tab's navigation waits only for the analyzer's first page fetch
 * (bounded), so the page and the tab share one browsing session; whatever the analyzer cannot resolve, the WebView
 * detection pipeline still handles on the loaded page. Links that are not a content page (a site's home, a search,
 * YouTube, a private address) load directly, with no analysis.
 */

import { useBrowserStore } from '@/browser/stores';
import {
  cancelDirectAnalysis,
  isDirectAnalysisAvailable,
  isDirectSessionCurrent,
  startDirectAnalysis,
} from '@/browser/media-actions/direct-analysis.service';
import { tabControllerRegistry } from '@/browser/tabs/tab-controller-registry';

import { isFtpLink } from '@/downloads/v2/sources';

import { openFtpLink } from './ftp-link.service';
import { isYouTubeLink, shouldAnalyzePastedLink } from './pasted-link';
import { loadUrlForTab } from './active-tab-navigation.service';
import { pendingNavigationService } from './pending-navigation.service';

export { isYouTubeLink, shouldAnalyzePastedLink };

/**
 * Opens a pasted/shared link in `tabId` (default: the active tab). True when the link will load (now, or right after
 * the analyzer's first fetch); false when the tab cannot load it.
 */
export function openPastedLink(url: string, options: { source: 'omnibox' | 'share'; tabId?: string }): boolean {
  const tabId = options.tabId ?? useBrowserStore.getState().activeTabId;
  const trimmed = url.trim();
  // Never loaded, never fetched: callers tell the user YouTube is not supported (isYouTubeLink).
  if (isYouTubeLink(trimmed)) {
    return false;
  }
  // #304: the WebView never opens an FTP link; the engine checks the file and downloads it.
  if (isFtpLink(trimmed)) {
    openFtpLink(trimmed);
    return true;
  }
  if (!shouldAnalyzePastedLink(trimmed) || !isDirectAnalysisAvailable()) {
    return openInTab(trimmed, tabId);
  }
  const controller = tabControllerRegistry.get(tabId);
  if (!controller || controller.tabId !== tabId) {
    return openInTab(trimmed, tabId);
  }

  // A navigation the user starts from the browser meanwhile (Back, Home, another address) wins over the deferred one.
  // The page changing its own address (a feed, a late redirect) does not: that used to drop the link without a word.
  // Counted on this page only: one that was built again meanwhile starts at 0, which is not the user going elsewhere.
  const epochRef = controller.navigationEpochRef;
  const epochAtPaste = epochRef.current;
  let sessionId = 0;
  const load = () => {
    if (!isDirectSessionCurrent(tabId, sessionId)) {
      return;
    }
    const live = tabControllerRegistry.get(tabId);
    const tab = useBrowserStore.getState().tabs.find((t) => t.id === tabId);
    if (!tab) {
      cancelDirectAnalysis(tabId, 'tab_closed');
      return;
    }
    if (live && live.navigationEpochRef === epochRef && epochRef.current !== epochAtPaste) {
      cancelDirectAnalysis(tabId, 'user_navigated');
      return;
    }
    openInTab(trimmed, tabId);
  };
  sessionId = startDirectAnalysis({ tabId, url: trimmed, source: options.source, onRelease: load });
  // The page itself starts loading after the first fetch; show that the link was taken meanwhile.
  useBrowserStore.getState().updateTab(tabId, { loading: true, progress: 0.02 });
  return true;
}

/**
 * Loads `url` in `tabId` (default: the active tab) now, or — when the tab has no WebView yet (a link that started the
 * app arrives before the browser has mounted; a tab whose page was put away) — hands it to BrowserScreen, which loads
 * it as soon as that tab's controller is ready. Every address the user opens goes through here: links, searches,
 * suggestions, tiles. Searches used to give up instead of waiting ("sometimes a search does nothing").
 */
export function openInTab(url: string, tabId: string = useBrowserStore.getState().activeTabId): boolean {
  if (loadUrlForTab(tabId, url)) {
    return true;
  }
  pendingNavigationService.set(url, { targetTabId: tabId });
  return pendingNavigationService.peek()?.url === url;
}
