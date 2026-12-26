import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Platform, ToastAndroid, type TextInput } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';

import { addressBarVisibility } from '@/browser/address-bar/address-bar-visibility';
import { escapePanels } from '@/browser/startup/escape-panels';
import { usePreloadSuggestion } from '@/browser/preload/use-preload-suggestion';
import { useInlineAutocomplete } from '@/browser/hooks/useInlineAutocomplete';
import { useOmniboxSuggestions } from '@/browser/hooks/useOmniboxSuggestions';
import { navigationService } from '@/browser/services';
import {
  subscribeAddressBarFocusRequest,
  takeAddressBarFocusRequest,
} from '@/browser/services/address-bar-focus';
import { isYouTubeLink, openInTab, openPastedLink } from '@/browser/services/pasted-link.service';
import { openFtpLink } from '@/browser/services/ftp-link.service';
import { isFtpLink } from '@/downloads/v2/sources';
import { announceYouTubeNotSupported } from '@/browser/services/youtube-refusal';
import type { OmniboxSuggestion } from '@/browser/suggestions';
import {
  selectActiveTabId,
  selectCurrentUrl,
  selectIsHome,
  selectIsLoading,
  useBrowserStore,
} from '@/browser/stores';
import { formatDisplayUrl, isBrowserHomeUrl } from '@/browser/utils';
import { translate } from '@/localization';
import { useRecentSearchesStore } from '@/store/recent-searches';
import { isIncognitoInFront } from '@/browser/incognito/incognito-state';

/**
 * Premium omnibox controller.
 * Draft editing stays local until a successful submit / suggestion selection.
 * Phase 3A freeze: draft is ephemeral — discarded on tab switch.
 */
export function useAddressBar() {
  const currentUrl = useBrowserStore(selectCurrentUrl);
  const isHome = useBrowserStore(selectIsHome);
  const isLoading = useBrowserStore(selectIsLoading);
  const activeTabId = useBrowserStore(selectActiveTabId);
  const recordRecentSearch = useRecentSearchesStore((state) => state.record);
  const inputRef = useRef<TextInput>(null);
  /** Prevents double-fire from Android Go + onKeyPress / rapid Enter. */
  const submitLockRef = useRef(false);

  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState('');
  /** B5 "Search this site": the prefilled text keeps the caret at its end instead of being selected. */
  const [caretAtEnd, setCaretAtEnd] = useState(false);
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  /** B4 #24: the typed text plus the site completed inline (its added part shown selected). */
  const {
    completion,
    inputValue,
    inputSelection,
    onChangeText: completeText,
    onSelectionChange,
    reset: resetCompletion,
  } = useInlineAutocomplete({ active: isFocused, text: draft, setText: setDraft });

  const { suggestions, loading: suggestionsLoading, clearSuggestions } =
    useOmniboxSuggestions({
      enabled: isFocused,
      query: draft,
    });

  usePreloadSuggestion(isFocused, suggestions);

  // Discard unfinished draft when switching tabs: the editing state is reset while rendering the new tab
  // (React's "adjust state when a prop changes"), the keyboard and suggestions below.
  const [draftTabId, setDraftTabId] = useState(activeTabId);
  if (draftTabId !== activeTabId) {
    setDraftTabId(activeTabId);
    setDraft('');
    setValidationMessage(null);
    setIsFocused(false);
  }

  useEffect(() => {
    resetCompletion();
    clearSuggestions();
    Keyboard.dismiss();
    inputRef.current?.blur();
  }, [activeTabId, clearSuggestions, resetCompletion]);

  // B4 #29: an address bar being edited is never hidden.
  useEffect(() => {
    addressBarVisibility.setEditing(isFocused);
  }, [isFocused]);

  // B21 #246: while the address bar is being edited, Esc (physical keyboard) closes it.
  useEffect(() => {
    if (!isFocused) return undefined;
    return escapePanels.open('addressBar', () => inputRef.current?.blur());
  }, [isFocused]);

  const displayValue = isFocused
    ? draft
    : isHome
      ? ''
      : formatDisplayUrl(currentUrl);

  const dismissEditing = useCallback(() => {
    setIsFocused(false);
    resetCompletion();
    setValidationMessage(null);
    clearSuggestions();
    Keyboard.dismiss();
    inputRef.current?.blur();
  }, [clearSuggestions, resetCompletion]);

  const navigateTo = useCallback(
    (url: string, options?: { recordSearchQuery?: string; typedLink?: boolean }) => {
      setValidationMessage(null);
      // A typed or pasted YouTube link is refused where it was entered: no navigation, no page fetch.
      if (options?.typedLink && isYouTubeLink(url)) {
        // The suggestion list covers the message under the field: close it so the message shows.
        clearSuggestions();
        setValidationMessage(announceYouTubeNotSupported());
        return false;
      }
      // Canonical path: same owner as home shortcut icons (registry loadUrl). A link the user typed or pasted is read
      // by the direct analyzer first (see pasted-link.service), then loaded the same way.
      const loaded = options?.typedLink ? openPastedLink(url, { source: 'omnibox' }) : openInTab(url);
      if (!loaded) {
        setValidationMessage(translate('browser.addressInvalid'));
        return false;
      }

      dismissEditing();

      // B11: a search typed in an incognito tab is never kept.
      if (options?.recordSearchQuery?.trim() && !isIncognitoInFront()) {
        void recordRecentSearch(options.recordSearchQuery.trim());
      }
      return true;
    },
    [clearSuggestions, dismissEditing, recordRecentSearch],
  );

  const onChangeText = useCallback(
    (text: string) => {
      setValidationMessage(null);
      completeText(text);
    },
    [completeText],
  );

  const onFocus = useCallback(() => {
    const seed = isBrowserHomeUrl(currentUrl) ? '' : currentUrl;
    setDraft(seed);
    resetCompletion();
    setCaretAtEnd(false);
    setValidationMessage(null);
    setIsFocused(true);
    submitLockRef.current = false;
  }, [currentUrl, resetCompletion]);

  // "Paste link" elsewhere with nothing to paste: open the editor (the overlay focuses its field, keyboard up) once the
  // Browser is on screen.
  useFocusEffect(
    useCallback(() => {
      const timers: ReturnType<typeof setTimeout>[] = [];
      const focusIfRequested = () => {
        const request = takeAddressBarFocusRequest();
        if (!request) {
          return;
        }
        // After the tab transition, so the keyboard opens over the Browser, not the screen it came from.
        timers.push(
          setTimeout(() => {
            onFocus();
            if (request.prefill != null) {
              setDraft(request.prefill);
              setCaretAtEnd(true);
            }
          }, 300),
        );
        // A prefill ("site:example.com ") keeps the caret at its end once the field has its final focus, so the next
        // words are added to it rather than typed over it. The overlay opens the keyboard itself (useKeyboardOnOpen).
        const prefill = request.prefill;
        if (prefill != null) {
          timers.push(setTimeout(() => inputRef.current?.setSelection(prefill.length, prefill.length), 1000));
        }
      };
      focusIfRequested();
      const unsubscribe = subscribeAddressBarFocusRequest(focusIfRequested);
      return () => {
        unsubscribe();
        timers.forEach(clearTimeout);
      };
    }, [onFocus]),
  );

  const onBlur = useCallback(() => {
    // Keep focus state until explicit dismiss / submit so the overlay can receive taps.
  }, []);

  const clear = useCallback(() => {
    setDraft('');
    resetCompletion();
    setValidationMessage(null);
    inputRef.current?.focus();
  }, [resetCompletion]);

  const submit = useCallback(() => {
    if (submitLockRef.current) {
      return;
    }

    // Enter accepts an inline completion.
    const text = completion ?? draft;
    // #304: an FTP link is a file to download, never a page the WebView loads (ftp: stays a blocked scheme there).
    if (isFtpLink(text)) {
      openFtpLink(text.trim());
      dismissEditing();
      return;
    }
    const result = navigationService.resolveSubmission(text);

    if (!result.ok) {
      if (result.intent.kind === 'empty') {
        setValidationMessage(translate('browser.addressEmpty'));
      } else if (result.intent.kind === 'blocked') {
        setValidationMessage(translate('browser.addressBlocked'));
      } else {
        setValidationMessage(translate('browser.addressInvalid'));
      }
      return;
    }

    submitLockRef.current = true;
    const shouldRecordSearch = result.intent.kind === 'search';
    const ok = navigateTo(result.url, {
      recordSearchQuery: shouldRecordSearch ? text : undefined,
      typedLink: result.intent.kind === 'navigate',
    });
    if (!ok) {
      submitLockRef.current = false;
      return;
    }
    // Allow a later intentional submit after keyboard settles.
    setTimeout(() => {
      submitLockRef.current = false;
    }, 500);
  }, [completion, dismissEditing, draft, navigateTo]);

  const selectSuggestion = useCallback(
    (item: OmniboxSuggestion) => {
      // B4 #268: the calculator row copies its result; it never navigates.
      if (item.kind === 'calculator') {
        const result = item.title.replace(/^=\s*/, '');
        void Clipboard.setStringAsync(result);
        const message = translate('browserAddress.copiedResult', { result });
        if (Platform.OS === 'android') {
          ToastAndroid.show(message, ToastAndroid.SHORT);
        }
        AccessibilityInfo.announceForAccessibility(message);
        return;
      }
      if (submitLockRef.current) {
        return;
      }
      submitLockRef.current = true;
      const shouldRecordSearch =
        item.kind === 'search' || item.kind === 'recent_search';

      const ok = navigateTo(item.url, {
        recordSearchQuery: shouldRecordSearch
          ? item.kind === 'recent_search'
            ? item.title
            : draft
          : undefined,
        // The row for exactly what was typed or pasted.
        typedLink: item.kind === 'exact_url',
      });
      if (!ok) {
        submitLockRef.current = false;
        return;
      }
      setTimeout(() => {
        submitLockRef.current = false;
      }, 500);
    },
    [draft, navigateTo],
  );

  const dismissSuggestions = useCallback(() => {
    dismissEditing();
  }, [dismissEditing]);

  return {
    inputRef,
    value: displayValue,
    draft,
    isFocused,
    isLoading: isLoading && !isHome,
    showClear: isFocused && draft.length > 0,
    showSecurity: !isFocused && !isHome,
    validationMessage,
    suggestions,
    suggestionsLoading,
    showSuggestions: isFocused,
    caretAtEnd,
    /** What the focused field shows: the typed text, or typed + the inline completion. */
    inputValue,
    /** The completed part, selected — so typing on replaces it and Backspace removes it. */
    inputSelection,
    onSelectionChange,
    onChangeText,
    onFocus,
    onBlur,
    clear,
    submit,
    selectSuggestion,
    dismissSuggestions,
  };
}
