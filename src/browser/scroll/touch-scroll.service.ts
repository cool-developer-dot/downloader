import { getVidoraWeb, isVidoraWebAvailable } from '@modules/vidorax-web';
import { forEachTabWebViewTag } from '@/browser/webview/webview-view-tags';
import { useSettingsStore } from '@/store/settings';

import { normalizeScrollSpeed, touchScrollFactor } from './scroll-speed';

/**
 * B6 #53 — the Scroll speed setting for finger scrolling: each tab's WebView gets it when it appears
 * (`BrowserWebView`), and all of them when the setting changes. A WebView at Android's own speed is never touched.
 */

const applied = new Map<number, number>();

export function applyTouchScrollNative(viewTag: number): void {
  const factor = touchScrollFactor(normalizeScrollSpeed(useSettingsStore.getState().scrollSpeed));
  if ((applied.get(viewTag) ?? 1) === factor || !isVidoraWebAvailable()) return;
  applied.set(viewTag, factor);
  void getVidoraWeb()
    .setTouchScrollFactor?.(viewTag, factor)
    .then((done) => {
      if (!done) applied.delete(viewTag);
    })
    .catch(() => applied.delete(viewTag));
}

export function forgetTouchScroll(viewTag: number): void {
  applied.delete(viewTag);
}

/** Follows the setting while the browser screen is mounted. */
export function ensureTouchScroll(): () => void {
  return useSettingsStore.subscribe((next, previous) => {
    if (next.scrollSpeed !== previous.scrollSpeed) forEachTabWebViewTag(applyTouchScrollNative);
  });
}
