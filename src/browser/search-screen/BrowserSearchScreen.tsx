import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, ToastAndroid, View, type TextInput } from 'react-native';

import { EngineBadge } from '@/browser/components/EngineBadge';
import { PasteAndGoRow } from '@/browser/components/PasteAndGo/PasteAndGoRow';
import { useInlineAutocomplete } from '@/browser/hooks/useInlineAutocomplete';
import { useOmniboxSuggestions } from '@/browser/hooks/useOmniboxSuggestions';
import { useSearchEngineDefinition } from '@/browser/hooks/useSearchEngineDefinition';
import { isIncognitoInFront } from '@/browser/incognito/incognito-state';
import {
  normalizeSafeSearch,
  normalizeSearchLanguage,
  normalizeSearchRegion,
  SEARCH_ENGINE_IDS,
  SEARCH_ENGINES,
  SEARCH_LANGUAGES,
  SEARCH_REGIONS,
  type SearchEngineId,
  type SearchLanguage,
  type SearchRegion,
} from '@/browser/search/search-engines';
import { isPageShortcut, parseSearchShortcuts, shortcutHomeUrl, type SearchShortcut } from '@/browser/search/search-shortcuts';
import { navigationService } from '@/browser/services';
import { isYouTubeLink, openInTab, openPastedLink } from '@/browser/services/pasted-link.service';
import { announceYouTubeNotSupported } from '@/browser/services/youtube-refusal';
import { selectCurrentUrl, useBrowserStore } from '@/browser/stores';
import { usePreloadSuggestion } from '@/browser/preload/use-preload-suggestion';
import type { OmniboxSuggestion } from '@/browser/suggestions';
import { extractPageHostname, isValidBrowserPageUrl } from '@/browser/utils';
import {
  DsChip,
  DsChipRow,
  DsRow,
  DsRowGroup,
  DsSearchField,
  DsSectionLabel,
  type DsIconName,
} from '@/design';
import { useTranslation, type TranslationKey } from '@/localization';
import { Pressable } from '@/components/base/Pressable';
import { navigation } from '@/navigation';
import { GuideScreen, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { SearchShortcutsSheet } from '@/screens/settings/browser-settings/SearchShortcutsSheet';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';
import { isVoiceSearchAvailable, listenForWords } from '@/browser/voice/voice-search';
import { useRecentSearchesStore } from '@/store/recent-searches';
import { useSettingsStore } from '@/store/settings';

import { addressForRow } from './suggestion-rows';

type Picker = 'engine' | 'language' | 'region' | 'shortcuts' | null;

function notify(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  AccessibilityInfo.announceForAccessibility(message);
}

/** The design's two row looks: a search glass for searches, a globe + its address for pages. */
function rowLook(item: OmniboxSuggestion): { icon: DsIconName; subtitle?: string } {
  switch (item.kind) {
    case 'search':
    case 'recent_search':
      return { icon: 'search' };
    case 'calculator':
      return { icon: 'cpu', subtitle: item.subtitle };
    default:
      return { icon: 'globe', subtitle: item.url ? addressForRow(item.url) : undefined };
  }
}

/**
 * Guide screen 34 "Search": the search box with live suggestions (SuggestionService), Paste and go and the user's
 * shortcuts, then the guide's Search box, Shortcuts and Search settings. Submitting goes through the browser's own
 * navigation path (the same as the address bar's Enter), then the screen closes so the page shows under the Browser tab.
 */
export const BrowserSearchScreen = memo(function BrowserSearchScreen() {
  const { t } = useTranslation();
  const inputRef = useRef<TextInput>(null);
  const [query, setQuery] = useState('');
  const [picker, setPicker] = useState<Picker>(null);
  const submitLockRef = useRef(false);

  const update = useSettingsStore((state) => state.updateSetting);
  const safe = normalizeSafeSearch(useSettingsStore((state) => state.safeSearch));
  const language = normalizeSearchLanguage(useSettingsStore((state) => state.searchLanguage));
  const region = normalizeSearchRegion(useSettingsStore((state) => state.searchRegion));
  const suggestionsOn = useSettingsStore((state) => state.searchSuggestions !== false);
  const shortcuts = parseSearchShortcuts(useSettingsStore((state) => state.searchShortcuts));
  const recordRecentSearch = useRecentSearchesStore((state) => state.record);
  const currentUrl = useBrowserStore(selectCurrentUrl);

  const engine = useSearchEngineDefinition();

  const { suggestions } = useOmniboxSuggestions({ enabled: true, query });
  usePreloadSuggestion(true, suggestions);
  // #24: the same completion as the address bar's.
  const autocomplete = useInlineAutocomplete({ active: true, text: query, setText: setQuery });
  const resetCompletion = autocomplete.reset;
  const goBack = useCallback(() => navigation.back(), []);

  const clear = useCallback(() => {
    setQuery('');
    resetCompletion();
    inputRef.current?.focus();
  }, [resetCompletion]);

  /** Loads `url` the way the address bar does, remembers a search, and closes this screen. */
  const open = useCallback(
    (url: string, options: { typedLink?: boolean; recordSearchQuery?: string }) => {
      if (submitLockRef.current) return;
      if (options.typedLink && isYouTubeLink(url)) {
        notify(announceYouTubeNotSupported());
        return;
      }
      const loaded = options.typedLink ? openPastedLink(url, { source: 'omnibox' }) : openInTab(url);
      if (!loaded) {
        // The address was valid (submitText checks it first): the tab could not take the load. "Not a valid address"
        // here sent testers in circles over suggestions that were perfectly good links.
        notify(t('errors.unexpected'));
        return;
      }
      submitLockRef.current = true;
      // B11: a search typed in an incognito tab is never kept.
      const search = options.recordSearchQuery?.trim();
      if (search && !isIncognitoInFront()) {
        void recordRecentSearch(search);
      }
      navigation.back();
    },
    [recordRecentSearch, t],
  );

  const submitText = useCallback((text: string) => {
    const result = navigationService.resolveSubmission(text);
    if (!result.ok) {
      const key: TranslationKey =
        result.intent.kind === 'empty'
          ? 'browser.addressEmpty'
          : result.intent.kind === 'blocked'
            ? 'browser.addressBlocked'
            : 'browser.addressInvalid';
      notify(t(key));
      return;
    }
    open(result.url, {
      typedLink: result.intent.kind === 'navigate',
      recordSearchQuery: result.intent.kind === 'search' ? text : undefined,
    });
  }, [open, t]);
  // The text the keyboard sent with its action key (✓ / Go): a keyboard that commits the last word from its suggestion
  // strip together with the action can be one step ahead of `query`.
  const submit = useCallback(
    (event?: { nativeEvent?: { text?: string } }) => {
      const typed = event?.nativeEvent?.text;
      // Enter takes an inline completion with it.
      const text = typeof typed === 'string' ? typed : (autocomplete.completion ?? query);
      if (text !== query) {
        setQuery(text);
        resetCompletion();
      }
      submitText(text);
    },
    [autocomplete.completion, query, resetCompletion, submitText],
  );

  // #31: the mic — Android's voice input screen; the words heard are shown in the field and searched at once.
  const listen = useCallback(() => {
    if (!isVoiceSearchAvailable()) {
      notify(t('voiceSearch.unavailable'));
      return;
    }
    void listenForWords().then((words) => {
      if (!words) return;
      setQuery(words);
      resetCompletion();
      submitText(words);
    });
  }, [resetCompletion, submitText, t]);

  const selectSuggestion = useCallback(
    (item: OmniboxSuggestion) => {
      // B4 #268: the calculator row copies its result; it never navigates.
      if (item.kind === 'calculator') {
        const result = item.title.replace(/^=\s*/, '');
        void Clipboard.setStringAsync(result);
        notify(t('browserAddress.copiedResult', { result }));
        return;
      }
      const isSearch = item.kind === 'search' || item.kind === 'recent_search';
      open(item.url, {
        typedLink: item.kind === 'exact_url',
        recordSearchQuery: isSearch ? (item.kind === 'recent_search' ? item.title : query) : undefined,
      });
    },
    [open, query, t],
  );

  /** A favourite page opens; a site to search waits for the words. */
  const pickShortcut = useCallback(
    (shortcut: SearchShortcut) => {
      if (isPageShortcut(shortcut)) {
        open(shortcutHomeUrl(shortcut), { typedLink: true });
        return;
      }
      // Words already typed are searched there at once.
      const words = query.trim();
      if (words && !shortcuts.some((other) => words.toLowerCase().startsWith(`${other.keyword.toLowerCase()} `))) {
        submitText(`${shortcut.keyword} ${words}`);
        return;
      }
      setQuery(`${shortcut.keyword} `);
      resetCompletion();
      inputRef.current?.focus();
    },
    [open, query, resetCompletion, shortcuts, submitText],
  );

  const siteSearch = useCallback(() => {
    const host = isValidBrowserPageUrl(currentUrl) ? extractPageHostname(currentUrl) : '';
    setQuery(host ? `site:${host} ` : 'site:');
    resetCompletion();
    inputRef.current?.focus();
  }, [currentUrl, resetCompletion]);

  const engineOptions = useMemo(
    (): ChoiceOption<SearchEngineId>[] =>
      SEARCH_ENGINE_IDS.map((id) => ({ value: id, label: SEARCH_ENGINES[id].name, leading: <EngineBadge engine={id} /> })),
    [],
  );
  const languageOptions = useMemo(
    (): ChoiceOption<SearchLanguage>[] =>
      SEARCH_LANGUAGES.map((code) => ({ value: code, label: t(`browserSettings.search.languages.${code}` as TranslationKey) })),
    [t],
  );
  const regionOptions = useMemo(
    (): ChoiceOption<SearchRegion>[] =>
      SEARCH_REGIONS.map((code) => ({ value: code, label: t(`browserSettings.search.regions.${code}` as TranslationKey) })),
    [t],
  );
  const languageLabel = t(`browserSettings.search.languages.${language}` as TranslationKey);
  const regionLabel = t(`browserSettings.search.regions.${region}` as TranslationKey);
  const { info, sheet } = useGuideInfo();
  const completes = useSettingsStore((state) => state.urlAutocomplete !== false);
  const switches = useGuideSwitches({
    f24: { value: completes, onChange: (next) => update('urlAutocomplete', next), text: 'guideInfo.urlAutocomplete' },
  });
  const activeKeyword = query.includes(' ') ? query.slice(0, query.indexOf(' ')).toLowerCase() : '';

  const bindings: GuideBindings<34> = {
    f24: { ...switches.row('f24'), testID: 'browser-search-autocomplete' },
    xVoiceSearch: { onPress: listen, testID: 'browser-search-voice' },
    f65: { onPress: info('f65', 'guideInfo.searchWidget') },
    f33: { onPress: () => setPicker('shortcuts'), testID: 'browser-search-shortcuts-edit' },
    f57: { onPress: siteSearch, hint: t('lightSearch.siteSearchHint'), testID: 'browser-search-site' },
    f61: { value: !suggestionsOn, onChange: (next) => update('searchSuggestions', !next), testID: 'browser-search-suggestions-toggle' },
    f62: { value: safe === 'strict', onChange: (next) => update('safeSearch', next ? 'strict' : 'moderate'), testID: 'browser-search-safe' },
    f63: { onPress: () => setPicker('language'), value: languageLabel, testID: 'browser-search-language' },
    f64: { onPress: () => setPicker('region'), value: regionLabel, testID: 'browser-search-region' },
  };

  return (
    <GuideScreen
      screen={34}
      bindings={bindings}
      testID="browser-search-screen"
      before={
        <View style={{ gap: 12 }}>
          <DsSearchField
            ref={inputRef}
            testID="browser-search-field"
            // #56: the engine in use; a tap changes it.
            leading={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('browserAddress.engineA11y', { engine: engine.name })}
                accessibilityHint={t('lightSearch.changeEngine')}
                onPress={() => setPicker('engine')}
                hitSlop={14}
                testID="browser-search-engine-badge">
                <EngineBadge engine={engine.id} size={26} />
              </Pressable>
            }
            value={autocomplete.inputValue}
            selection={autocomplete.inputSelection}
            onChangeText={autocomplete.onChangeText}
            onSelectionChange={(event) => autocomplete.onSelectionChange(event.nativeEvent.selection)}
            onSubmitEditing={submit}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            keyboardType="web-search"
            returnKeyType="go"
            blurOnSubmit={false}
            placeholder={t('lightSearch.fieldA11y')}
            accessibilityLabel={t('lightSearch.fieldA11y')}
            actions={[
              { icon: 'mic', accessibilityLabel: t('lightSearch.micA11y'), onPress: listen, testID: 'browser-search-mic' },
              { icon: 'x', accessibilityLabel: t('lightSearch.clearA11y'), onPress: clear, testID: 'browser-search-clear' },
            ]}
          />

          <PasteAndGoRow visible={query.length === 0} onOpened={goBack} testID="browser-search-paste-and-go" />

          {suggestions.length > 0 ? (
            <>
              <DsSectionLabel>{t('lightSearch.suggestions')}</DsSectionLabel>
              <DsRowGroup testID="browser-search-suggestions">
                {suggestions.map((item) => {
                  const look = rowLook(item);
                  return (
                    <DsRow
                      key={item.id}
                      icon={look.icon}
                      title={item.title}
                      subtitle={look.subtitle}
                      maxLines={1}
                      onPress={() => selectSuggestion(item)}
                      accessibilityLabel={t('lightSearch.openSuggestionA11y', { title: item.title })}
                      testID={`browser-search-suggestion-${item.id}`}
                    />
                  );
                })}
              </DsRowGroup>
            </>
          ) : null}

          {shortcuts.length > 0 ? (
            <>
              <DsSectionLabel>{t('lightSearch.shortcuts')}</DsSectionLabel>
              <DsChipRow testID="browser-search-shortcuts">
                {shortcuts.map((shortcut) => (
                  <DsChip
                    key={shortcut.keyword}
                    label={`${shortcut.keyword} · ${shortcut.name}`}
                    selected={activeKeyword === shortcut.keyword.toLowerCase()}
                    accessibilityLabel={t('lightSearch.shortcutA11y', { name: shortcut.name })}
                    onPress={() => pickShortcut(shortcut)}
                    testID={`browser-search-shortcut-${shortcut.keyword}`}
                  />
                ))}
              </DsChipRow>
            </>
          ) : null}
        </View>
      }
      other={[{ id: 'browser-search-engine', label: t('browserSettings.search.engine'), value: engine.name, onPress: () => setPicker('engine') }]}>
      <ChoiceSheet
        visible={picker === 'engine'}
        title={t('browserSettings.search.engine')}
        options={engineOptions}
        value={engine.id}
        onSelect={(next) => update('searchEngine', next)}
        onClose={() => setPicker(null)}
        testID="browser-search-engine-sheet"
      />
      <ChoiceSheet
        visible={picker === 'language'}
        title={t('lightSearch.searchLanguage')}
        options={languageOptions}
        value={language}
        onSelect={(next) => update('searchLanguage', next)}
        onClose={() => setPicker(null)}
        testID="browser-search-language-sheet"
      />
      <ChoiceSheet
        visible={picker === 'region'}
        title={t('lightSearch.region')}
        options={regionOptions}
        value={region}
        onSelect={(next) => update('searchRegion', next)}
        onClose={() => setPicker(null)}
        testID="browser-search-region-sheet"
      />
      <SearchShortcutsSheet visible={picker === 'shortcuts'} onClose={() => setPicker(null)} />
      {sheet}
      {switches.sheet}
    </GuideScreen>
  );
});
