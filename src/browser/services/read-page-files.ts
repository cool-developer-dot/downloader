import { getVidoraMedia, isVidoraMediaAvailable } from '@modules/vidorax-media';

import { useBrowserStore } from '@/browser/stores';
import { tabControllerRegistry } from '@/browser/tabs/tab-controller-registry';

import { pageFilesInHtml } from './page-files';
import { grabPageFiles } from './page-link-grabber';

/**
 * A page under another screen is off the window, and Android then holds back what it posts until it is on screen again
 * (fixed in the WebView library by `scripts/patch-react-native-webview.js`, from the next native build on). So the page
 * is asked, but not waited for long, and its HTML is read as well.
 */
const PAGE_ANSWER_MS = 1_500;
const FETCH_TIMEOUT_MS = 15_000;
const FETCH_MAX_BYTES = 3 * 1024 * 1024;

/** The files the page of the active tab links to; null when neither the page nor its HTML could be read. */
export async function readActivePageFiles(extensions: readonly string[]): Promise<string[] | null> {
  const { activeTabId, currentUrl } = useBrowserStore.getState();
  const page = tabControllerRegistry.getActive(activeTabId)?.webViewRef.current;
  const [asked, read] = await Promise.all([grabPageFiles(page, extensions, PAGE_ANSWER_MS), readHtmlFiles(currentUrl, extensions)]);
  if (!asked && !read) return null;
  return [...new Set([...(asked ?? []), ...(read ?? [])])];
}

/** Without cookies: public pages only, like every page VidoraX reads itself. */
async function readHtmlFiles(url: string, extensions: readonly string[]): Promise<string[] | null> {
  if (!isVidoraMediaAvailable()) return null;
  const result = await getVidoraMedia()
    .fetchPage({ url, useSessionCookies: false, commitCookies: false, timeoutMs: FETCH_TIMEOUT_MS, maxBytes: FETCH_MAX_BYTES })
    .catch(() => null);
  if (!result || result.kind !== 'document' || result.status < 200 || result.status >= 300) return null;
  return pageFilesInHtml(result.body, result.finalUrl, extensions);
}
