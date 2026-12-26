import { useCallback } from 'react';
import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { pasteAndGo } from '@/browser/services/paste-and-go.service';
import { openInTab } from '@/browser/services/pasted-link.service';
import { translate } from '@/localization';

function notify(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

/**
 * Unified Browser start-page actions.
 * Opens destinations via the same canonical owner as omnibox Enter.
 */
export function useBrowserHome() {
  // A tile that cannot reach the tab's WebView says so instead of doing nothing.
  const openUrl = useCallback((url: string) => {
    if (!openInTab(url)) {
      notify(translate('errors.unexpected'));
    }
  }, []);

  return {
    openUrl,
    pasteAndGo,
  };
}
