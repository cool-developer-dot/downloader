import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { translate } from '@/localization';

/**
 * B6 #42 Hard reload: asks a tab's WebView to reload its page without the HTTP cache (the same `LOAD_NO_CACHE` path
 * the desktop-mode switch uses; the WebView puts its cache mode back after that load). Long-press on Reload, or
 * Menu → Hard reload. The WebView of `tabId` (`BrowserWebView`) does the work. The user is told it is one: on screen
 * it looks like any other reload.
 */

type Listener = (tabId: string) => void;

const listeners = new Set<Listener>();

export const hardReloadRequests = {
  request(tabId: string): void {
    if (listeners.size === 0) return;
    const message = translate('browserNav.hardReloading');
    if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
    AccessibilityInfo.announceForAccessibility(message);
    for (const listener of listeners) {
      try {
        listener(tabId);
      } catch {
        // ignore
      }
    }
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
