import { memo, useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { GuestModeCard } from '@/browser/components/ProfileSwitcher/GuestModeCard';
import { START_PAGE_QUICK_SITES } from '@/browser/config/quick-sites';
import { EngineBadge } from '@/browser/components/EngineBadge';
import { useBrowserHome } from '@/browser/hooks/useBrowserHome';
import { useSearchEngineDefinition } from '@/browser/hooks/useSearchEngineDefinition';
import { ThemeModeOverrideContext, useTheme } from '@/hooks/use-theme';
import { StartPageBackdrop, useStartPageBackground } from '@/browser/startup/components/StartPageBackdrop';
import { useTranslation } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { useVoiceSearch } from '@/browser/voice/use-voice-search';
import { useTourTargetRef } from '@/tour/tour-targets';
import { useSaverEffects } from '@/browser/data-saver/data-saver.service';
import { LightweightHome } from '@/browser/data-saver/components/LightweightHome';
import { scanQrCode } from '@/browser/share-qr/share-qr.service';
import { StartPageCards } from '@/browser/calendar/components/StartPageCards';
import { SEARCH_ENGINE_IDS, SEARCH_ENGINES } from '@/browser/search/search-engines';
import { SectionSheet } from '@/browser/settings-screens/SectionSheet';
import { ds, DsSearchField, DsTile, DsTileGrid } from '@/design';
import { GuideGroups, GuideHeading, GuideTopBar, type GuideBindings } from '@/guide';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { StartCardsSection } from '@/screens/settings/browser-settings/UrduSettingsSection';
import { useSettingsStore } from '@/store/settings';

import { DetectedLinkLine } from './ClipboardMonitorLine';
import { RecentDownloadCard } from './RecentDownloadCard';

export type BrowserHomeViewProps = {
  testID?: string;
};

/**
 * Guide screen 1 "Home": the start page. Paste and Go, QR Code Scan and Voice Search in the blue bar; the search field
 * (opens Search), the quick sites, the latest finished download and the date / prayer cards; then the guide's Quick
 * tools, Widgets and Start page pills, which switch those parts on and off. The browser's own menu is the ⋮ of the
 * address bar, here the ⋮ of the guide's bar goes to the browser's other screens.
 */
export const BrowserHomeView = memo(function BrowserHomeView({
  testID = 'browser-home',
}: BrowserHomeViewProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const { openUrl, pasteAndGo } = useBrowserHome();
  // #56: the engine a search from here goes to.
  const engine = useSearchEngineDefinition();
  const quickAccessRef = useTourTargetRef('startPage');
  // The tour's "Address bar" step points here while the start page hides the browser's own address bar.
  const startSearchRef = useTourTargetRef('startSearch');
  // B21 #245: a colour, gradient or photo behind the page (dark layer + dark palette); the theme by default.
  const background = useStartPageBackground();
  const custom = background.kind !== 'theme';
  // B18 #285 / #188: the text-only start page (its own switch, or Lite mode).
  const lightHome = useSaverEffects().lightHome;

  const update = useSettingsStore((s) => s.updateSetting);
  const clipboard = useSettingsStore((s) => s.clipboardMonitor === true);
  const domain = useSettingsStore((s) => s.domainHighlight !== false);
  const light = useSettingsStore((s) => s.lightweightHome === true);
  const prayer = useSettingsStore((s) => s.showPrayerTimes === true);
  const calendar = useSettingsStore((s) => s.showHijriCalendar === true);
  const tiles = useSettingsStore((s) => s.homeQuickAccess !== false);
  const recent = useSettingsStore((s) => s.homeRecentDownloads !== false);
  const [sheet, setSheet] = useState<'engine' | 'cards' | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  // #31: Android's voice input screen, then the words open like a typed search or address.
  const voiceSearch = useVoiceSearch();
  const openSearch = useCallback(() => navigation.push(routePaths.browserSearch), []);
  const scan = useCallback(() => {
    void scanQrCode();
  }, []);
  const paste = useCallback(() => {
    void pasteAndGo();
  }, [pasteAndGo]);

  const bindings: GuideBindings<1> = {
    f35: { onPress: paste, testID: 'browser-home-paste-go' },
    f30: { onPress: scan, testID: 'browser-home-scan-qr' },
    xVoiceSearch: { onPress: voiceSearch, testID: 'browser-home-voice' },
    f291: { onPress: () => update('clipboardMonitor', !clipboard), selected: clipboard, testID: 'browser-home-clipboard-chip' },
    f36: { onPress: () => setSheet('engine'), value: engine.name, testID: 'browser-home-engine' },
    f37: { onPress: () => update('domainHighlight', !domain), selected: domain, testID: 'browser-home-domain' },
    f285: { onPress: () => update('lightweightHome', !light), selected: light, testID: 'browser-home-light' },
    f270: { onPress: () => (prayer ? setSheet('cards') : update('showPrayerTimes', true)), selected: prayer, testID: 'browser-home-prayer' },
    f269: { onPress: () => (calendar ? setSheet('cards') : update('showHijriCalendar', true)), selected: calendar, testID: 'browser-home-calendar' },
    xQuickAccessTiles: { onPress: () => update('homeQuickAccess', !tiles), selected: tiles, testID: 'browser-home-tiles' },
    xRecentDownloads: { onPress: () => update('homeRecentDownloads', !recent), selected: recent, testID: 'browser-home-recent-chip' },
  };

  const topBar = <GuideTopBar screen={1} bindings={bindings} title={t('common.brand')} subtitle={t('lightHome.subtitle')} />;
  const sheets = (
    <>
      <ChoiceSheet
        visible={sheet === 'engine'}
        title={t('browserSettings.search.engine')}
        options={SEARCH_ENGINE_IDS.map((id) => ({ value: id, label: SEARCH_ENGINES[id].name, leading: <EngineBadge engine={id} /> }))}
        value={engine.id}
        onSelect={(next) => update('searchEngine', next)}
        onClose={closeSheet}
        testID="browser-home-engine-sheet"
      />
      <SectionSheet visible={sheet === 'cards'} title={t('guide.hWidgets')} onClose={closeSheet} testID="browser-home-cards-sheet">
        <StartCardsSection />
      </SectionSheet>
    </>
  );

  if (lightHome) {
    return (
      <View style={{ flex: 1 }}>
        {topBar}
        <LightweightHome onOpen={openUrl} footer={<GuideGroups screen={1} bindings={bindings} />} />
        {sheets}
      </View>
    );
  }

  const page = (
    <ScrollView
      testID={testID}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingTop: 14, paddingBottom: 24, gap: 16 }}
      style={{ flex: 1, backgroundColor: custom ? 'transparent' : theme.colors.background }}
      accessibilityLabel={t('browser.home.startPageA11y')}>
      <GuestModeCard />
      <View ref={startSearchRef} collapsable={false}>
        <DsSearchField
          testID="browser-home-search"
          leading={<EngineBadge engine={engine.id} size={22} />}
          placeholder={t('lightHome.searchPlaceholder')}
          accessibilityLabel={t('lightHome.searchA11y')}
          onPress={openSearch}
        />
      </View>
      <DetectedLinkLine />
      {tiles ? (
        <View ref={quickAccessRef} collapsable={false} accessibilityLabel={t('lightHome.quickAccessA11y')} style={{ gap: 8 }}>
          <GuideHeading>{t('lightHome.quickAccess')}</GuideHeading>
          <DsTileGrid testID="browser-quick-access-grid">
            {START_PAGE_QUICK_SITES.map((site) => (
              <DsTile
                key={site.id}
                icon={site.dsIcon}
                label={site.name}
                accessibilityLabel={t('lightHome.openSiteA11y', { site: site.name })}
                onPress={() => openUrl(site.url)}
                testID={`quick-site-${site.id}`}
              />
            ))}
          </DsTileGrid>
        </View>
      ) : null}
      {recent ? <RecentDownloadCard /> : null}
      {/* B24 #269 / #270: dates and prayer times (each only when switched on). */}
      <StartPageCards />
      <GuideGroups screen={1} bindings={bindings} />
    </ScrollView>
  );

  return (
    <View style={{ flex: 1 }}>
      {topBar}
      {custom ? (
        <View style={{ flex: 1 }}>
          <StartPageBackdrop background={background} />
          <ThemeModeOverrideContext.Provider value="dark">{page}</ThemeModeOverrideContext.Provider>
        </View>
      ) : (
        page
      )}
      {sheets}
    </View>
  );
});
