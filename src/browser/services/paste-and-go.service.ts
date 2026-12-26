import * as Clipboard from 'expo-clipboard';
import { AccessibilityInfo, Platform, ToastAndroid } from 'react-native';

import { isIncognitoInFront } from '@/browser/incognito/incognito-state';
import { translate } from '@/localization';
import { useRecentSearchesStore } from '@/store/recent-searches';

import { stepAsideForPasteLink } from './clipboard-link-monitor';
import { decidePasteAndGo } from './paste-and-go';
import { openInTab, openPastedLink } from './pasted-link.service';
import { announceYouTubeNotSupported } from './youtube-refusal';

function notify(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

/**
 * #35 Paste & Go — the start page's button and the row in the address bar and the Search screen. Opens or searches
 * what was copied in the tab in front; true when a page is on its way, otherwise the user has been told why not. The
 * clipboard monitor steps aside, so the same link is not offered a second time.
 */
export async function pasteAndGo(): Promise<boolean> {
  stepAsideForPasteLink();
  let copied = '';
  try {
    copied = await Clipboard.getStringAsync();
  } catch {
    // Unreadable: the same as nothing copied.
  }
  const decision = decidePasteAndGo(copied);
  switch (decision.kind) {
    case 'open':
      if (openPastedLink(decision.url, { source: 'omnibox' })) return true;
      notify(translate('errors.unexpected'));
      return false;
    case 'search':
      if (!openInTab(decision.url)) {
        notify(translate('errors.unexpected'));
        return false;
      }
      // B11: a search made in an incognito tab is never kept.
      if (!isIncognitoInFront()) void useRecentSearchesStore.getState().record(decision.query);
      return true;
    case 'youtube':
      notify(announceYouTubeNotSupported());
      return false;
    case 'refused':
      notify(translate('browser.addressBlocked'));
      return false;
    case 'empty':
      notify(translate('browserAddress.nothingCopied'));
      return false;
  }
}

/** Whether there is text to paste — asked without reading it, so Android shows no "pasted from clipboard" notice. */
export async function hasCopiedText(): Promise<boolean> {
  try {
    return await Clipboard.hasStringAsync();
  } catch {
    return false;
  }
}
