import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';
import { useBrowserStore } from '@/browser/stores';
import { tabControllerRegistry } from '@/browser/tabs/tab-controller-registry';
import { getTabWebViewTag } from '@/browser/webview/webview-view-tags';

import { buildBackHistory, withTrail, type BackHistoryEntry } from './back-history';
import { tabTrail } from './tab-trail.service';

async function webViewHistory(tabId: string): Promise<BackHistoryEntry[]> {
  const viewTag = getTabWebViewTag(tabId);
  if (viewTag == null || !isVidoraWebAvailable()) return [];
  try {
    return buildBackHistory((await getVidoraWeb().getWebViewHistory?.(viewTag)) ?? null);
  } catch {
    return [];
  }
}

/** B6 #44: the earlier pages of the tab in front: its WebView's list, continued by the browser's own trail. */
export async function loadActiveTabBackHistory(): Promise<BackHistoryEntry[]> {
  const tabId = useBrowserStore.getState().activeTabId;
  return withTrail(await webViewHistory(tabId), tabTrail.earlier(tabId));
}

/** Goes back to `entry` in the tab in front: in the WebView's history, or by loading a page it no longer has. */
export async function goBackToEntry(entry: BackHistoryEntry): Promise<boolean> {
  const tabId = useBrowserStore.getState().activeTabId;
  const viewTag = getTabWebViewTag(tabId);
  if (entry.steps < 0 && viewTag != null && isVidoraWebAvailable()) {
    try {
      if ((await getVidoraWeb().goBackOrForward?.(viewTag, entry.steps)) === true) {
        tabTrail.wentBackTo(tabId, entry.url);
        return true;
      }
    } catch {
      // The list changed meanwhile: load the page instead.
    }
  }
  const controller = tabControllerRegistry.get(tabId);
  if (!controller) return false;
  tabTrail.wentBackTo(tabId, entry.url);
  controller.loadUrl(entry.url, { requested: true, newWebView: true });
  return true;
}
