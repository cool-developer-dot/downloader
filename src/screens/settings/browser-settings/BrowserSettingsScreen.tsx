import { memo, useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { ToastAndroid } from 'react-native';

import { ADDRESS_BAR_POSITIONS, normalizeAddressBarPosition, type AddressBarPosition } from '@/browser/address-bar/address-bar-settings';
import { useBrowserMenuActions } from '@/browser/components/BrowserOverflowMenu/browser-menu-actions';
import { EngineBadge } from '@/browser/components/EngineBadge';
import { useWebViewCacheSize } from '@/browser/data-saver/cache-limit.service';
import {
  BATTERY_SAVER_MODES,
  CACHE_LIMITS,
  normalizeBatterySaver,
  normalizeCacheLimit,
  parseImageExceptions,
  type BatterySaverMode,
  type CacheLimit,
} from '@/browser/data-saver/data-saver-settings';
import { normalizePreloadPages, PRELOAD_PAGES_CHOICES, type PreloadPages } from '@/browser/preload/preload-policy';
import { pageActivity } from '@/browser/scroll/page-activity';
import { normalizeScrollSpeed, SCROLL_SPEEDS, type ScrollSpeed } from '@/browser/scroll/scroll-speed';
import { normalizeSearchEngineId, SEARCH_ENGINE_IDS, SEARCH_ENGINES, type SearchEngineId } from '@/browser/search/search-engines';
import { notify } from '@/browser/settings-screens/not-available';
import { SectionSheet } from '@/browser/settings-screens/SectionSheet';
import { HomepageSheet } from '@/browser/startup/components/HomepageSheet';
import { ToolbarCustomizeSheet } from '@/browser/startup/components/ToolbarCustomizeSheet';
import { readHomepage } from '@/browser/startup/startup-settings';
import { addQrWidget, canAddQrWidget } from '@/browser/urdu/search-widget.service';
import { GuideScreen, useGuideInfo, type GuideBindings, type GuideExtra } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { formatDownloadFileSize } from '@/screens/downloads/utils/download-format';
import { useSettingsStore } from '@/store/settings';

import { CaptureSettingsSection } from './CaptureSettingsSection';
import { ChoiceSheet, type ChoiceOption } from './ChoiceSheet';
import { ImageExceptionsSheet } from './DataSaverSettingsSection';
import { TabsSettingsSection } from './TabsSettingsSection';

type Sheet =
  | 'engine'
  | 'homepage'
  | 'position'
  | 'toolbar'
  | 'speed'
  | 'preload'
  | 'memory'
  | 'battery'
  | 'cache'
  | 'wifiImages'
  | 'imageSites'
  | 'capture'
  | null;

const SPEED_LABELS: Record<ScrollSpeed, TranslationKey> = {
  slow: 'browserNav.speedSlow',
  normal: 'browserNav.speedNormal',
  fast: 'browserNav.speedFast',
};

const PRELOAD_LABELS: Record<PreloadPages, TranslationKey> = {
  off: 'browserNav.preloadOff',
  wifi: 'browserNav.preloadWifi',
  always: 'browserNav.preloadAlways',
};

const BATTERY_LABELS: Record<BatterySaverMode, TranslationKey> = {
  off: 'browserDataSaver.batteryOff',
  phone: 'browserDataSaver.batteryPhone',
  on: 'browserDataSaver.batteryOn',
};

/**
 * Guide screen 9 "Browser · Settings": General, Navigation & scrolling, Performance and Uploads as the guide has them;
 * what the guide leaves out (preloading, PDF links, the QR widget…) under Other options. Startup, profiles, language,
 * backup and reset are in the Settings tab. The browser's other settings are on the screen they belong to (Privacy,
 * Search, Tabs, Display & Urdu…), reached from the ⋮.
 */
export const BrowserSettingsScreen = memo(function BrowserSettingsScreen() {
  const { t } = useTranslation();
  const update = useSettingsStore((s) => s.updateSetting);
  const engineId = normalizeSearchEngineId(useSettingsStore((s) => s.searchEngine));
  const homepage = readHomepage(useSettingsStore((s) => s.homepageUrl));
  const position = normalizeAddressBarPosition(useSettingsStore((s) => s.addressBarPosition));
  const autoHide = useSettingsStore((s) => s.addressBarAutoHide === true);
  const swipe = useSettingsStore((s) => s.swipeNavigation !== false);
  const speed = normalizeScrollSpeed(useSettingsStore((s) => s.scrollSpeed));
  const volumeKeys = useSettingsStore((s) => s.volumeKeyScroll === true);
  const preload = normalizePreloadPages(useSettingsStore((s) => s.preloadPages));
  const dataSaver = useSettingsStore((s) => s.dataSaver === true);
  const lite = useSettingsStore((s) => s.liteMode === true);
  const hardware = useSettingsStore((s) => s.hardwareAcceleration !== false);
  const battery = normalizeBatterySaver(useSettingsStore((s) => s.batterySaver));
  const cacheLimit = normalizeCacheLimit(useSettingsStore((s) => s.cacheLimitMb));
  const wifiImages = useSettingsStore((s) => s.imagesWifiOnly === true);
  const blockImages = useSettingsStore((s) => s.blockImages === true);
  const imageSites = parseImageExceptions(useSettingsStore((s) => s.imageExceptions));
  const autoScroll = useSyncExternalStore(pageActivity.subscribe, pageActivity.getSnapshot, pageActivity.getSnapshot).autoScroll;
  const cache = useWebViewCacheSize();
  const [sheet, setSheet] = useState<Sheet>(null);
  const close = useCallback(() => setSheet(null), []);
  const { info, sheet: infoSheet } = useGuideInfo();
  // Hard reload, the two scroll jumps and Auto scroll act on the page in front: back to it, then the browser menu's action.
  const { handleItemPress } = useBrowserMenuActions({ onClose: navigation.returnToBrowser, onFeedback: (feedback) => notify(feedback.message) });

  const engineOptions = useMemo(
    (): ChoiceOption<SearchEngineId>[] =>
      SEARCH_ENGINE_IDS.map((id) => ({ value: id, label: SEARCH_ENGINES[id].name, leading: <EngineBadge engine={id} /> })),
    [],
  );
  const speedOptions = useMemo((): ChoiceOption<ScrollSpeed>[] => SCROLL_SPEEDS.map((value) => ({ value, label: t(SPEED_LABELS[value]) })), [t]);
  const preloadOptions = useMemo(
    (): ChoiceOption<PreloadPages>[] =>
      PRELOAD_PAGES_CHOICES.map((value) => ({
        value,
        label: t(PRELOAD_LABELS[value]),
        description: value === 'off' ? undefined : t('browserNav.preloadSaverNote'),
      })),
    [t],
  );
  const batteryOptions = useMemo((): ChoiceOption<BatterySaverMode>[] => BATTERY_SAVER_MODES.map((value) => ({ value, label: t(BATTERY_LABELS[value]) })), [t]);
  const cacheLabel = (value: CacheLimit) => (value === '0' ? t('browserDataSaver.cacheOff') : t('browserDataSaver.cacheMb', { value }));
  const positionLabel = (value: AddressBarPosition) => t(value === 'top' ? 'browserAddress.positionTop' : 'browserAddress.positionBottom');
  const cacheSize = cache.size == null ? t('browserDataSaver.cacheUnknown') : (formatDownloadFileSize(String(Math.max(0, Math.round(cache.size)))) ?? '0 B');
  // #30: Android's own dialog puts the widget on the home screen (not every launcher can).
  const [qrWidget] = useState(canAddQrWidget);
  const addScanner = () => {
    void addQrWidget().then((asked) => {
      if (!asked) ToastAndroid.show(t('lightBrowserSettings.addQrWidgetFailed'), ToastAndroid.LONG);
    });
  };
  const open = (next: Sheet) => () => setSheet(next);

  const bindings: GuideBindings<9> = {
    f56: { onPress: open('engine'), value: SEARCH_ENGINES[engineId].name },
    f232: { onPress: open('homepage'), value: homepage || t('browserStartup.homepageStartPage') },
    f28: { onPress: open('position'), value: positionLabel(position) },
    f29: { value: autoHide, onChange: (next) => update('addressBarAutoHide', next) },
    f238: { onPress: open('toolbar') },
    f42: { onPress: () => handleItemPress('hard_reload') },
    f45: { onPress: () => update('swipeNavigation', !swipe), selected: swipe, hint: t('browserNav.swipeNavigationHint') },
    f46: { onPress: () => handleItemPress('scroll_top') },
    f47: { onPress: () => handleItemPress('scroll_bottom') },
    f53: { onPress: open('speed'), value: t(SPEED_LABELS[speed]) },
    f54: { value: autoScroll.status !== 'off', onChange: () => handleItemPress('auto_scroll') },
    f55: { value: preload !== 'off', onChange: (next) => update('preloadPages', next ? 'wifi' : 'off') },
    f240: { onPress: () => update('volumeKeyScroll', !volumeKeys), selected: volumeKeys, hint: t('browserNav.volumeKeyScrollHint') },
    f184: { value: dataSaver, onChange: (next) => update('dataSaver', next), note: t('browserDataSaver.dataSaverHint') },
    f188: { value: lite, onChange: (next) => update('liteMode', next), note: t('browserDataSaver.liteHint') },
    f185: { onPress: () => navigation.push(routePaths.dataUsage) },
    f189: { value: hardware, onChange: (next) => update('hardwareAcceleration', next) },
    f190: { onPress: open('memory') },
    f191: { value: battery !== 'off', onChange: (next) => update('batterySaver', next ? 'on' : 'off'), note: t('browserDataSaver.batteryHint') },
    f192: { onPress: open('cache'), value: cacheLabel(cacheLimit) },
    f193: { onPress: open('wifiImages'), value: wifiImages ? t('common.on') : t('common.off') },
    f183: { value: blockImages, onChange: (next) => update('blockImages', next) },
    f254: { onPress: info('f254', 'guideInfo.fileUpload') },
    f255: { onPress: info('f255', 'guideInfo.cameraUpload') },
  };

  const other: GuideExtra[] = [
    { id: 'browser-settings-preload', label: t('browserNav.preloadPages'), value: t(PRELOAD_LABELS[preload]), onPress: open('preload') },
    { id: 'browser-settings-battery', label: t('browserDataSaver.battery'), value: t(BATTERY_LABELS[battery]), onPress: open('battery') },
    { id: 'browser-settings-clear-cache', label: t('browserDataSaver.clearCache'), note: t('browserDataSaver.clearCacheHint'), value: cacheSize, control: 'button', disabled: cache.clearing, onPress: () => void cache.clear() },
    { id: 'browser-settings-image-exceptions', label: t('browserDataSaver.exceptions'), value: String(imageSites.length), onPress: open('imageSites') },
    { id: 'browser-settings-capture', label: t('browserCapture.pdfSetting'), onPress: open('capture') },
    ...(qrWidget ? [{ id: 'browser-settings-qr-widget', label: t('lightBrowserSettings.addQrWidget'), control: 'button' as const, onPress: addScanner }] : []),
  ];

  return (
    <GuideScreen screen={9} bindings={bindings} other={other} testID="browser-settings-screen">
      <ChoiceSheet visible={sheet === 'engine'} title={t('browserSettings.search.engine')} options={engineOptions} value={engineId} onSelect={(next) => update('searchEngine', next)} onClose={close} testID="browser-settings-engine-sheet" />
      <HomepageSheet visible={sheet === 'homepage'} value={homepage} onSave={(next) => update('homepageUrl', next)} onClose={close} />
      <ChoiceSheet
        visible={sheet === 'position'}
        title={t('browserAddress.position')}
        options={ADDRESS_BAR_POSITIONS.map((value) => ({ value, label: positionLabel(value) }))}
        value={position}
        onSelect={(next) => update('addressBarPosition', next)}
        onClose={close}
        testID="browser-settings-position-sheet"
      />
      <ToolbarCustomizeSheet visible={sheet === 'toolbar'} onClose={close} />
      <ChoiceSheet visible={sheet === 'speed'} title={t('browserNav.scrollSpeed')} options={speedOptions} value={speed} onSelect={(next) => update('scrollSpeed', next)} onClose={close} testID="browser-settings-speed-sheet" />
      <ChoiceSheet visible={sheet === 'preload'} title={t('browserNav.preloadPages')} options={preloadOptions} value={preload} onSelect={(next) => update('preloadPages', next)} onClose={close} testID="browser-settings-preload-sheet" />
      <ChoiceSheet visible={sheet === 'battery'} title={t('browserDataSaver.battery')} options={batteryOptions} value={battery} onSelect={(next) => update('batterySaver', next)} onClose={close} testID="browser-settings-battery-sheet" />
      <ChoiceSheet
        visible={sheet === 'cache'}
        title={t('browserDataSaver.cacheLimit')}
        options={CACHE_LIMITS.map((value) => ({ value, label: cacheLabel(value) }))}
        value={cacheLimit}
        onSelect={(next) => update('cacheLimitMb', next)}
        onClose={close}
        testID="browser-settings-cache-sheet"
      />
      <ChoiceSheet
        visible={sheet === 'wifiImages'}
        title={t('browserDataSaver.imagesWifi')}
        options={[
          { value: 'off', label: t('common.off') },
          { value: 'on', label: t('common.on'), description: t('browserDataSaver.imagesWifiHint') },
        ]}
        value={wifiImages ? 'on' : 'off'}
        onSelect={(next) => update('imagesWifiOnly', next === 'on')}
        onClose={close}
        testID="browser-settings-wifi-images-sheet"
      />
      <ImageExceptionsSheet visible={sheet === 'imageSites'} onClose={close} />
      <SectionSheet visible={sheet === 'memory'} title={t('lightBrowserSettings.memory')} onClose={close} testID="browser-settings-memory-sheet">
        <TabsSettingsSection />
      </SectionSheet>
      <SectionSheet visible={sheet === 'capture'} title={t('browserCapture.section')} onClose={close} testID="browser-settings-capture-sheet">
        <CaptureSettingsSection />
      </SectionSheet>
      {infoSheet}
    </GuideScreen>
  );
});
