import { persist } from 'zustand/middleware';

import { isSupportedLanguage, normalizeLanguageCode, storageKeys } from '@/constants';
import { normalizeConnectionsPerFile, normalizeLiveRecordingMaxMinutes } from '@/downloads/v2/settings';
import { normalizeDownloadHours } from '@/downloads/v2/conditions';
import { normalizeSpeedLimit } from '@/downloads/v2/speed-limit';
import { normalizeFileExtensionChoice } from '@/downloads/v2/file-extension';
import { normalizeFilenameTemplate } from '@/downloads/v2/filename-template';
import { bindLanguageReader } from '@/localization/translate';
import { createStore } from '@/store/shared/create-store';
import { normalizeAfterDownloadAction } from '@/downloads/v2/after-download';
import { createPersistStorage } from '@/store/shared/persist-storage';

import {
  normalizeBufferKb,
  normalizeCooldownSeconds,
  normalizeLowMemoryMode,
  normalizeWriteCacheKb,
} from '@/downloads/v2/settings';

import { normalizeLinkRules } from '@/downloads/bulk/link-rules';

import { liveRecordingMigration, tabSleepMigration } from './migrations';
import { settingsViewMigration } from './settings-view';
import { normalizeDefaultTab } from '@/navigation/helpers/default-tab';
import { normalizeTabSortOrder } from '@/browser/tabs/tab-list-ops';
import { normalizeAddressBarPosition } from '@/browser/address-bar/address-bar-settings';
import { normalizeScrollSpeed } from '@/browser/scroll/scroll-speed';
import { normalizePreloadPages } from '@/browser/preload/preload-policy';
import {
  bindSearchShortcutsReader,
  parseSearchShortcuts,
  serializeSearchShortcuts,
  type SearchShortcut,
} from '@/browser/search/search-shortcuts';
import {
  bindSearchSettingsReader,
  normalizeSafeSearch,
  normalizeSearchEngineId,
  normalizeSearchLanguage,
  normalizeSearchRegion,
} from '@/browser/search/search-engines';

import {
  normalizeCookiePolicy,
  parseJavaScriptExceptions,
  serializeJavaScriptExceptions,
} from '@/browser/privacy/privacy-settings';

import { createSettingsActions } from './actions';
import { initialSettingsState } from './state';
import type { SettingsState, SettingsStore } from './types';
import { normalizeLimitMb } from '@/downloads/v2/data-usage';
// B21 (Hamza)
import { normalizeStartupOption, readHomepage } from '@/browser/startup/startup-settings';
import { parseToolbarButtons, serializeToolbarButtons } from '@/browser/startup/toolbar-buttons';
import {
  colorPreset,
  gradientPreset,
  normalizeStartPageBackground,
  readStartPagePhoto,
} from '@/browser/startup/start-page-background';
// B3 (Hamza)
import { normalizeTabSleepAfter } from '@/browser/tab-sound/tab-sleep';
// B13 (Hamza)
import { parseSitePermissions, serializeSitePermissions } from '@/browser/site-permissions/site-permissions';
// B15 (Hamza)
import {
  normalizeReaderFontFamily,
  normalizeReaderFontSize,
  normalizeReaderLineSpacing,
  normalizeReaderSpeechRate,
  normalizeReaderTheme,
} from '@/browser/reader/reader-settings';
// B16 (Hamza)
import {
  normalizeColorFilter,
  normalizeForceDark,
  normalizeNightLightStrength,
  normalizePageBrightness,
  normalizePageFontStyle,
  normalizeTextZoom,
  parseSiteDisplays,
  serializeSiteDisplays,
} from '@/browser/page-display/page-display-settings';
// B18 (Hamza)
import {
  normalizeBatterySaver,
  normalizeCacheLimit,
  parseImageExceptions,
  serializeImageExceptions,
} from '@/browser/data-saver/data-saver-settings';
// B14 (Hamza)
import {
  normalizeAutoplay,
  parseAutoplaySites,
  parseSiteList,
  serializeAutoplaySites,
  serializeSiteList,
} from '@/browser/blocking/blocking-settings';
import { normalizeFocusMinutesChoice } from '@/browser/blocking/site-limits';
// B11 (Hamza)
import { normalizeIncognitoSearchEngine, searchEngineFor } from '@/browser/incognito/incognito-settings';
import { isIncognitoInFront } from '@/browser/incognito/incognito-state';
// B22 (Hamza)
import { parseNeverSites, serializeNeverSites } from '@/browser/open-in-app/open-in-app';
import { parseSnippets, serializeSnippets } from '@/browser/form-snippets/form-snippets';
import { clampAlertHours } from '@/browser/page-alerts/page-alerts-core';
import { parseStringList } from '@/browser/language/language-detect';
import { clampHijriAdjust } from '@/browser/calendar/hijri';
import { cityById } from '@/browser/prayer/prayer-times';
import { isPdfChoice } from '@/browser/capture/capture-core';

const MIN_CONCURRENT = 1;
const MAX_CONCURRENT = 4;

function unwrapPersistedSettings(persisted: unknown): Partial<SettingsState> {
  if (!persisted || typeof persisted !== 'object') {
    return {};
  }

  const record = persisted as Record<string, unknown>;
  if (record.state && typeof record.state === 'object') {
    return record.state as Partial<SettingsState>;
  }

  return record as Partial<SettingsState>;
}

function parseMaxConcurrentDownloads(
  value: unknown,
  fallback: number,
): number {
  if (typeof value === 'number' && Number.isInteger(value)) {
    if (value >= MIN_CONCURRENT && value <= MAX_CONCURRENT) {
      return value;
    }
    return fallback;
  }

  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (
      Number.isInteger(parsed) &&
      parsed >= MIN_CONCURRENT &&
      parsed <= MAX_CONCURRENT
    ) {
      return parsed;
    }
  }

  return fallback;
}

export const useSettingsStore = createStore<SettingsStore>()(
  persist(
    (set) => ({
      ...initialSettingsState,
      ...createSettingsActions(set),
    }),
    {
      name: storageKeys.userPreferences,
      storage: createPersistStorage<SettingsState>(),
      partialize: (state): SettingsState => ({
        clipboardMonitor: state.clipboardMonitor,
        downloadDirectory: state.downloadDirectory,
        afterDownloadAction: state.afterDownloadAction,
        wifiOnly: state.wifiOnly,
        filenameTemplate: state.filenameTemplate,
        fileExtension: state.fileExtension,
        confirmBeforeStart: state.confirmBeforeStart,
        autoResume: state.autoResume,
        multiNetwork: state.multiNetwork,
        debugLogs: state.debugLogs,
        notifications: state.notifications,
        notificationSound: state.notificationSound,
        notificationVibrate: state.notificationVibrate,
        notificationSilent: state.notificationSilent,
        language: state.language,
        defaultTab: state.defaultTab,
        maxConcurrentDownloads: state.maxConcurrentDownloads,
        dataLimitDailyMb: state.dataLimitDailyMb,
        dataLimitMonthlyMb: state.dataLimitMonthlyMb,
        saveToGallery: state.saveToGallery,
        connectionsPerFile: state.connectionsPerFile,
        backgroundPlayback: state.backgroundPlayback,
        downloadSpeedLimit: state.downloadSpeedLimit,
        downloadHours: state.downloadHours,
        notOnRoaming: state.notOnRoaming,
        pauseOnLowBattery: state.pauseOnLowBattery,
        onlyWhileCharging: state.onlyWhileCharging,
        liveRecording: state.liveRecording,
        compressAfterDownload: state.compressAfterDownload,
        askWhereToSave: state.askWhereToSave,
        liveRecordingApproved: state.liveRecordingApproved,
        bufferKb: state.bufferKb,
        writeCacheKb: state.writeCacheKb,
        lowMemoryMode: state.lowMemoryMode,
        cooldownSeconds: state.cooldownSeconds,
        exitWhenDone: state.exitWhenDone,
        linkRules: state.linkRules,
        liveRecordingMaxMinutes: state.liveRecordingMaxMinutes,
        tapToToggle: state.tapToToggle,
        tabSortOrder: state.tabSortOrder,
        searchEngine: state.searchEngine,
        safeSearch: state.safeSearch,
        searchLanguage: state.searchLanguage,
        searchRegion: state.searchRegion,
        searchSuggestions: state.searchSuggestions,
        addressBarPosition: state.addressBarPosition,
        addressBarAutoHide: state.addressBarAutoHide,
        searchShortcuts: state.searchShortcuts,
        swipeNavigation: state.swipeNavigation,
        scrollSpeed: state.scrollSpeed,
        volumeKeyScroll: state.volumeKeyScroll,
        popupBlocker: state.popupBlocker,
        urlAutocomplete: state.urlAutocomplete,
        domainHighlight: state.domainHighlight,
        tabPreviews: state.tabPreviews,
        tabAudioIndicator: state.tabAudioIndicator,
        homeQuickAccess: state.homeQuickAccess,
        homeRecentDownloads: state.homeRecentDownloads,
        cardSpeed: state.cardSpeed,
        cardAverageSpeed: state.cardAverageSpeed,
        cardRemaining: state.cardRemaining,
        cardElapsed: state.cardElapsed,
        cardGraph: state.cardGraph,
        downloadsTotalSpeed: state.downloadsTotalSpeed,
        showInFolderButton: state.showInFolderButton,
        autoOrganizeFiles: state.autoOrganizeFiles,
        autoOrganizeBy: state.autoOrganizeBy,
        pageHighlights: state.pageHighlights,
        preloadPages: state.preloadPages,
        cookiePolicy: state.cookiePolicy,
        doNotTrack: state.doNotTrack,
        antiFingerprint: state.antiFingerprint,
        httpsOnly: state.httpsOnly,
        insecurePageWarning: state.insecurePageWarning,
        javaScript: state.javaScript,
        javaScriptExceptions: state.javaScriptExceptions,
        saveHistory: state.saveHistory,
        clearHistoryOnExit: state.clearHistoryOnExit,
        homepageUrl: state.homepageUrl,
        startupOption: state.startupOption,
        spellCheck: state.spellCheck,
        toolbarButtons: state.toolbarButtons,
        startPageBackground: state.startPageBackground,
        startPageBackgroundColor: state.startPageBackgroundColor,
        startPageBackgroundGradient: state.startPageBackgroundGradient,
        startPageBackgroundPhoto: state.startPageBackgroundPhoto,
        tabSleepAfter: state.tabSleepAfter,
        tabSleepDefaultOn: state.tabSleepDefaultOn,
        sitePermissions: state.sitePermissions,
        bookmarksBar: state.bookmarksBar,
        linkCheckWifiOnly: state.linkCheckWifiOnly,
        readerTheme: state.readerTheme,
        readerFontSize: state.readerFontSize,
        readerFontFamily: state.readerFontFamily,
        readerLineSpacing: state.readerLineSpacing,
        readerImages: state.readerImages,
        readerSpeechRate: state.readerSpeechRate,
        pageForceDark: state.pageForceDark,
        pageTextZoom: state.pageTextZoom,
        pageForceZoom: state.pageForceZoom,
        pageTextReflow: state.pageTextReflow,
        pageFontStyle: state.pageFontStyle,
        pageUrduNastaliq: state.pageUrduNastaliq,
        pageColorFilter: state.pageColorFilter,
        pageNightLight: state.pageNightLight,
        pageNightLightStrength: state.pageNightLightStrength,
        pageBrightness: state.pageBrightness,
        pageDisplaySites: state.pageDisplaySites,
        blockImages: state.blockImages,
        imageExceptions: state.imageExceptions,
        imagesWifiOnly: state.imagesWifiOnly,
        dataSaver: state.dataSaver,
        liteMode: state.liteMode,
        lightweightHome: state.lightweightHome,
        batterySaver: state.batterySaver,
        hardwareAcceleration: state.hardwareAcceleration,
        cacheLimitMb: state.cacheLimitMb,
        adBlocker: state.adBlocker,
        trackerBlocker: state.trackerBlocker,
        adAllowedSites: state.adAllowedSites,
        autoplay: state.autoplay,
        autoplaySites: state.autoplaySites,
        focusMinutes: state.focusMinutes,
        incognitoSearchEngine: state.incognitoSearchEngine,
        openInAppPrompt: state.openInAppPrompt,
        openInAppNever: state.openInAppNever,
        formSnippets: state.formSnippets,
        devTools: state.devTools,
        pageAlertHours: state.pageAlertHours,
        pageAlertWifiOnly: state.pageAlertWifiOnly,
        offerTranslate: state.offerTranslate,
        translateNeverLanguages: state.translateNeverLanguages,
        translateNeverSites: state.translateNeverSites,
        showHijriCalendar: state.showHijriCalendar,
        hijriAdjust: state.hijriAdjust,
        showPrayerTimes: state.showPrayerTimes,
        prayerCity: state.prayerCity,
        prayerCoords: state.prayerCoords,
        prayerAsr: state.prayerAsr,
        pdfOpenChoice: state.pdfOpenChoice,
        groupTabsFromOpener: state.groupTabsFromOpener,
        settingsView: state.settingsView,
      }),
      merge: (persisted, current) => {
        const raw = unwrapPersistedSettings(persisted);

        return {
          ...current,
          ...raw,
          dataLimitDailyMb:
            raw.dataLimitDailyMb === undefined ? current.dataLimitDailyMb : normalizeLimitMb(raw.dataLimitDailyMb),
          dataLimitMonthlyMb:
            raw.dataLimitMonthlyMb === undefined ? current.dataLimitMonthlyMb : normalizeLimitMb(raw.dataLimitMonthlyMb),
          maxConcurrentDownloads: parseMaxConcurrentDownloads(
            raw.maxConcurrentDownloads,
            current.maxConcurrentDownloads,
          ),
          afterDownloadAction:
            raw.afterDownloadAction === undefined
              ? current.afterDownloadAction
              : normalizeAfterDownloadAction(raw.afterDownloadAction),
          wifiOnly: typeof raw.wifiOnly === 'boolean' ? raw.wifiOnly : current.wifiOnly,
          ...liveRecordingMigration(raw),
          bufferKb: normalizeBufferKb(raw.bufferKb ?? current.bufferKb),
          writeCacheKb: normalizeWriteCacheKb(raw.writeCacheKb ?? current.writeCacheKb),
          lowMemoryMode: normalizeLowMemoryMode(raw.lowMemoryMode ?? current.lowMemoryMode),
          cooldownSeconds: normalizeCooldownSeconds(raw.cooldownSeconds ?? current.cooldownSeconds),
          exitWhenDone: typeof raw.exitWhenDone === 'boolean' ? raw.exitWhenDone : current.exitWhenDone,
          linkRules: raw.linkRules === undefined ? current.linkRules : normalizeLinkRules(raw.linkRules),
          settingsView: settingsViewMigration(raw as Record<string, unknown>),
          filenameTemplate:
            typeof raw.filenameTemplate === 'string'
              ? normalizeFilenameTemplate(raw.filenameTemplate)
              : current.filenameTemplate,
          fileExtension:
            raw.fileExtension === undefined ? current.fileExtension : normalizeFileExtensionChoice(raw.fileExtension),
          confirmBeforeStart:
            typeof raw.confirmBeforeStart === 'boolean' ? raw.confirmBeforeStart : current.confirmBeforeStart,
          saveToGallery:
            typeof raw.saveToGallery === 'boolean' ? raw.saveToGallery : current.saveToGallery,
          connectionsPerFile:
            raw.connectionsPerFile === undefined
              ? current.connectionsPerFile
              : normalizeConnectionsPerFile(raw.connectionsPerFile),
          downloadSpeedLimit:
            raw.downloadSpeedLimit === undefined
              ? current.downloadSpeedLimit
              : normalizeSpeedLimit(raw.downloadSpeedLimit),
          backgroundPlayback:
            typeof raw.backgroundPlayback === 'boolean'
              ? raw.backgroundPlayback
              : current.backgroundPlayback,
          downloadHours:
            raw.downloadHours === undefined ? current.downloadHours : normalizeDownloadHours(raw.downloadHours),
          notOnRoaming: typeof raw.notOnRoaming === 'boolean' ? raw.notOnRoaming : current.notOnRoaming,
          pauseOnLowBattery:
            typeof raw.pauseOnLowBattery === 'boolean' ? raw.pauseOnLowBattery : current.pauseOnLowBattery,
          onlyWhileCharging:
            typeof raw.onlyWhileCharging === 'boolean' ? raw.onlyWhileCharging : current.onlyWhileCharging,
          liveRecording: typeof raw.liveRecording === 'boolean' ? raw.liveRecording : current.liveRecording,
          compressAfterDownload:
            typeof raw.compressAfterDownload === 'boolean' ? raw.compressAfterDownload : current.compressAfterDownload,
          askWhereToSave: typeof raw.askWhereToSave === 'boolean' ? raw.askWhereToSave : current.askWhereToSave,
          liveRecordingMaxMinutes:
            raw.liveRecordingMaxMinutes === undefined
              ? current.liveRecordingMaxMinutes
              : normalizeLiveRecordingMaxMinutes(raw.liveRecordingMaxMinutes),
          tapToToggle:
            typeof raw.tapToToggle === 'boolean' ? raw.tapToToggle : current.tapToToggle,
          autoResume:
            typeof raw.autoResume === 'boolean' ? raw.autoResume : current.autoResume,
          multiNetwork:
            typeof raw.multiNetwork === 'boolean' ? raw.multiNetwork : current.multiNetwork,
          debugLogs: typeof raw.debugLogs === 'boolean' ? raw.debugLogs : current.debugLogs,
          notifications:
            typeof raw.notifications === 'boolean'
              ? raw.notifications
              : current.notifications,
          notificationSound:
            typeof raw.notificationSound === 'boolean' ? raw.notificationSound : current.notificationSound,
          notificationVibrate:
            typeof raw.notificationVibrate === 'boolean' ? raw.notificationVibrate : current.notificationVibrate,
          notificationSilent:
            typeof raw.notificationSilent === 'boolean' ? raw.notificationSilent : current.notificationSilent,
          language:
            typeof raw.language === 'string' &&
            isSupportedLanguage(normalizeLanguageCode(raw.language))
              ? normalizeLanguageCode(raw.language)
              : current.language,
          defaultTab:
            raw.defaultTab === undefined ? current.defaultTab : normalizeDefaultTab(raw.defaultTab),
          downloadDirectory:
            raw.downloadDirectory === null || typeof raw.downloadDirectory === 'string'
              ? raw.downloadDirectory
              : current.downloadDirectory,
          clipboardMonitor:
            typeof raw.clipboardMonitor === 'boolean' ? raw.clipboardMonitor : current.clipboardMonitor,
          tabSortOrder: raw.tabSortOrder === undefined ? current.tabSortOrder : normalizeTabSortOrder(raw.tabSortOrder),
          searchEngine: raw.searchEngine === undefined ? current.searchEngine : normalizeSearchEngineId(raw.searchEngine),
          safeSearch: raw.safeSearch === undefined ? current.safeSearch : normalizeSafeSearch(raw.safeSearch),
          searchLanguage:
            raw.searchLanguage === undefined ? current.searchLanguage : normalizeSearchLanguage(raw.searchLanguage),
          searchRegion: raw.searchRegion === undefined ? current.searchRegion : normalizeSearchRegion(raw.searchRegion),
          searchSuggestions:
            typeof raw.searchSuggestions === 'boolean' ? raw.searchSuggestions : current.searchSuggestions,
          addressBarPosition:
            raw.addressBarPosition === undefined
              ? current.addressBarPosition
              : normalizeAddressBarPosition(raw.addressBarPosition),
          addressBarAutoHide:
            typeof raw.addressBarAutoHide === 'boolean' ? raw.addressBarAutoHide : current.addressBarAutoHide,
          searchShortcuts:
            typeof raw.searchShortcuts === 'string'
              ? serializeSearchShortcuts(parseSearchShortcuts(raw.searchShortcuts))
              : current.searchShortcuts,
          swipeNavigation:
            typeof raw.swipeNavigation === 'boolean' ? raw.swipeNavigation : current.swipeNavigation,
          scrollSpeed: raw.scrollSpeed === undefined ? current.scrollSpeed : normalizeScrollSpeed(raw.scrollSpeed),
          urlAutocomplete: typeof raw.urlAutocomplete === 'boolean' ? raw.urlAutocomplete : current.urlAutocomplete,
          domainHighlight: typeof raw.domainHighlight === 'boolean' ? raw.domainHighlight : current.domainHighlight,
          tabPreviews: typeof raw.tabPreviews === 'boolean' ? raw.tabPreviews : current.tabPreviews,
          tabAudioIndicator: typeof raw.tabAudioIndicator === 'boolean' ? raw.tabAudioIndicator : current.tabAudioIndicator,
          homeQuickAccess: typeof raw.homeQuickAccess === 'boolean' ? raw.homeQuickAccess : current.homeQuickAccess,
          homeRecentDownloads: typeof raw.homeRecentDownloads === 'boolean' ? raw.homeRecentDownloads : current.homeRecentDownloads,
          cardSpeed: typeof raw.cardSpeed === 'boolean' ? raw.cardSpeed : current.cardSpeed,
          cardAverageSpeed: typeof raw.cardAverageSpeed === 'boolean' ? raw.cardAverageSpeed : current.cardAverageSpeed,
          cardRemaining: typeof raw.cardRemaining === 'boolean' ? raw.cardRemaining : current.cardRemaining,
          cardElapsed: typeof raw.cardElapsed === 'boolean' ? raw.cardElapsed : current.cardElapsed,
          cardGraph: typeof raw.cardGraph === 'boolean' ? raw.cardGraph : current.cardGraph,
          downloadsTotalSpeed: typeof raw.downloadsTotalSpeed === 'boolean' ? raw.downloadsTotalSpeed : current.downloadsTotalSpeed,
          showInFolderButton: typeof raw.showInFolderButton === 'boolean' ? raw.showInFolderButton : current.showInFolderButton,
          autoOrganizeFiles: typeof raw.autoOrganizeFiles === 'boolean' ? raw.autoOrganizeFiles : current.autoOrganizeFiles,
          autoOrganizeBy: raw.autoOrganizeBy === 'site' || raw.autoOrganizeBy === 'month' ? raw.autoOrganizeBy : 'type',
          pageHighlights: typeof raw.pageHighlights === 'boolean' ? raw.pageHighlights : current.pageHighlights,
          popupBlocker: typeof raw.popupBlocker === 'boolean' ? raw.popupBlocker : current.popupBlocker,
          volumeKeyScroll:
            typeof raw.volumeKeyScroll === 'boolean' ? raw.volumeKeyScroll : current.volumeKeyScroll,
          preloadPages: raw.preloadPages === undefined ? current.preloadPages : normalizePreloadPages(raw.preloadPages),
          cookiePolicy: raw.cookiePolicy === undefined ? current.cookiePolicy : normalizeCookiePolicy(raw.cookiePolicy),
          doNotTrack: typeof raw.doNotTrack === 'boolean' ? raw.doNotTrack : current.doNotTrack,
          antiFingerprint: typeof raw.antiFingerprint === 'boolean' ? raw.antiFingerprint : current.antiFingerprint,
          httpsOnly: typeof raw.httpsOnly === 'boolean' ? raw.httpsOnly : current.httpsOnly,
          insecurePageWarning:
            typeof raw.insecurePageWarning === 'boolean' ? raw.insecurePageWarning : current.insecurePageWarning,
          javaScript: typeof raw.javaScript === 'boolean' ? raw.javaScript : current.javaScript,
          javaScriptExceptions:
            typeof raw.javaScriptExceptions === 'string'
              ? serializeJavaScriptExceptions(parseJavaScriptExceptions(raw.javaScriptExceptions))
              : current.javaScriptExceptions,
          saveHistory: typeof raw.saveHistory === 'boolean' ? raw.saveHistory : current.saveHistory,
          clearHistoryOnExit:
            typeof raw.clearHistoryOnExit === 'boolean' ? raw.clearHistoryOnExit : current.clearHistoryOnExit,
          homepageUrl: typeof raw.homepageUrl === 'string' ? readHomepage(raw.homepageUrl) : current.homepageUrl,
          startupOption:
            raw.startupOption === undefined ? current.startupOption : normalizeStartupOption(raw.startupOption),
          spellCheck: typeof raw.spellCheck === 'boolean' ? raw.spellCheck : current.spellCheck,
          toolbarButtons:
            typeof raw.toolbarButtons === 'string'
              ? serializeToolbarButtons(parseToolbarButtons(raw.toolbarButtons))
              : current.toolbarButtons,
          startPageBackground:
            raw.startPageBackground === undefined
              ? current.startPageBackground
              : normalizeStartPageBackground(raw.startPageBackground),
          startPageBackgroundColor:
            typeof raw.startPageBackgroundColor === 'string'
              ? colorPreset(raw.startPageBackgroundColor).id
              : current.startPageBackgroundColor,
          startPageBackgroundGradient:
            typeof raw.startPageBackgroundGradient === 'string'
              ? gradientPreset(raw.startPageBackgroundGradient).id
              : current.startPageBackgroundGradient,
          startPageBackgroundPhoto:
            typeof raw.startPageBackgroundPhoto === 'string'
              ? (readStartPagePhoto(raw.startPageBackgroundPhoto) ?? '')
              : current.startPageBackgroundPhoto,
          tabSleepAfter:
            raw.tabSleepAfter === undefined ? current.tabSleepAfter : normalizeTabSleepAfter(raw.tabSleepAfter),
          ...tabSleepMigration(raw),
          sitePermissions:
            typeof raw.sitePermissions === 'string'
              ? serializeSitePermissions(parseSitePermissions(raw.sitePermissions))
              : current.sitePermissions,
          bookmarksBar: typeof raw.bookmarksBar === 'boolean' ? raw.bookmarksBar : current.bookmarksBar,
          linkCheckWifiOnly:
            typeof raw.linkCheckWifiOnly === 'boolean' ? raw.linkCheckWifiOnly : current.linkCheckWifiOnly,
          readerTheme:
            raw.readerTheme === undefined ? current.readerTheme : normalizeReaderTheme(raw.readerTheme),
          readerFontSize:
            raw.readerFontSize === undefined ? current.readerFontSize : normalizeReaderFontSize(raw.readerFontSize),
          readerFontFamily:
            raw.readerFontFamily === undefined ? current.readerFontFamily : normalizeReaderFontFamily(raw.readerFontFamily),
          readerLineSpacing:
            raw.readerLineSpacing === undefined ? current.readerLineSpacing : normalizeReaderLineSpacing(raw.readerLineSpacing),
          readerImages: typeof raw.readerImages === 'boolean' ? raw.readerImages : current.readerImages,
          readerSpeechRate:
            raw.readerSpeechRate === undefined ? current.readerSpeechRate : normalizeReaderSpeechRate(raw.readerSpeechRate),
          pageForceDark:
            raw.pageForceDark === undefined ? current.pageForceDark : normalizeForceDark(raw.pageForceDark),
          pageTextZoom:
            raw.pageTextZoom === undefined ? current.pageTextZoom : normalizeTextZoom(raw.pageTextZoom),
          pageForceZoom: typeof raw.pageForceZoom === 'boolean' ? raw.pageForceZoom : current.pageForceZoom,
          pageTextReflow: typeof raw.pageTextReflow === 'boolean' ? raw.pageTextReflow : current.pageTextReflow,
          pageFontStyle:
            raw.pageFontStyle === undefined ? current.pageFontStyle : normalizePageFontStyle(raw.pageFontStyle),
          pageUrduNastaliq: typeof raw.pageUrduNastaliq === 'boolean' ? raw.pageUrduNastaliq : current.pageUrduNastaliq,
          pageColorFilter:
            raw.pageColorFilter === undefined ? current.pageColorFilter : normalizeColorFilter(raw.pageColorFilter),
          pageNightLight: typeof raw.pageNightLight === 'boolean' ? raw.pageNightLight : current.pageNightLight,
          pageNightLightStrength:
            raw.pageNightLightStrength === undefined
              ? current.pageNightLightStrength
              : normalizeNightLightStrength(raw.pageNightLightStrength),
          pageBrightness:
            raw.pageBrightness === undefined ? current.pageBrightness : normalizePageBrightness(raw.pageBrightness),
          pageDisplaySites:
            typeof raw.pageDisplaySites === 'string'
              ? serializeSiteDisplays(parseSiteDisplays(raw.pageDisplaySites))
              : current.pageDisplaySites,
          blockImages: typeof raw.blockImages === 'boolean' ? raw.blockImages : current.blockImages,
          imageExceptions:
            typeof raw.imageExceptions === 'string'
              ? serializeImageExceptions(parseImageExceptions(raw.imageExceptions))
              : current.imageExceptions,
          imagesWifiOnly: typeof raw.imagesWifiOnly === 'boolean' ? raw.imagesWifiOnly : current.imagesWifiOnly,
          dataSaver: typeof raw.dataSaver === 'boolean' ? raw.dataSaver : current.dataSaver,
          liteMode: typeof raw.liteMode === 'boolean' ? raw.liteMode : current.liteMode,
          lightweightHome: typeof raw.lightweightHome === 'boolean' ? raw.lightweightHome : current.lightweightHome,
          batterySaver:
            raw.batterySaver === undefined ? current.batterySaver : normalizeBatterySaver(raw.batterySaver),
          hardwareAcceleration:
            typeof raw.hardwareAcceleration === 'boolean' ? raw.hardwareAcceleration : current.hardwareAcceleration,
          cacheLimitMb:
            raw.cacheLimitMb === undefined ? current.cacheLimitMb : normalizeCacheLimit(raw.cacheLimitMb),
          adBlocker: typeof raw.adBlocker === 'boolean' ? raw.adBlocker : current.adBlocker,
          trackerBlocker: typeof raw.trackerBlocker === 'boolean' ? raw.trackerBlocker : current.trackerBlocker,
          adAllowedSites:
            typeof raw.adAllowedSites === 'string'
              ? serializeSiteList(parseSiteList(raw.adAllowedSites))
              : current.adAllowedSites,
          autoplay: raw.autoplay === undefined ? current.autoplay : normalizeAutoplay(raw.autoplay),
          autoplaySites:
            typeof raw.autoplaySites === 'string'
              ? serializeAutoplaySites(parseAutoplaySites(raw.autoplaySites))
              : current.autoplaySites,
          focusMinutes:
            raw.focusMinutes === undefined ? current.focusMinutes : normalizeFocusMinutesChoice(raw.focusMinutes),
          incognitoSearchEngine:
            raw.incognitoSearchEngine === undefined
              ? current.incognitoSearchEngine
              : normalizeIncognitoSearchEngine(raw.incognitoSearchEngine),
          openInAppPrompt: typeof raw.openInAppPrompt === 'boolean' ? raw.openInAppPrompt : current.openInAppPrompt,
          openInAppNever:
            typeof raw.openInAppNever === 'string'
              ? serializeNeverSites(parseNeverSites(raw.openInAppNever))
              : current.openInAppNever,
          formSnippets:
            typeof raw.formSnippets === 'string' ? serializeSnippets(parseSnippets(raw.formSnippets)) : current.formSnippets,
          devTools: typeof raw.devTools === 'boolean' ? raw.devTools : current.devTools,
          pageAlertHours: raw.pageAlertHours !== undefined ? clampAlertHours(raw.pageAlertHours) : current.pageAlertHours,
          pageAlertWifiOnly: typeof raw.pageAlertWifiOnly === 'boolean' ? raw.pageAlertWifiOnly : current.pageAlertWifiOnly,
          offerTranslate: typeof raw.offerTranslate === 'boolean' ? raw.offerTranslate : current.offerTranslate,
          translateNeverLanguages:
            typeof raw.translateNeverLanguages === 'string'
              ? JSON.stringify(parseStringList(raw.translateNeverLanguages))
              : current.translateNeverLanguages,
          translateNeverSites:
            typeof raw.translateNeverSites === 'string'
              ? JSON.stringify(parseStringList(raw.translateNeverSites))
              : current.translateNeverSites,
          showHijriCalendar: typeof raw.showHijriCalendar === 'boolean' ? raw.showHijriCalendar : current.showHijriCalendar,
          hijriAdjust: raw.hijriAdjust !== undefined ? clampHijriAdjust(raw.hijriAdjust) : current.hijriAdjust,
          showPrayerTimes: typeof raw.showPrayerTimes === 'boolean' ? raw.showPrayerTimes : current.showPrayerTimes,
          prayerCity: typeof raw.prayerCity === 'string' && cityById(raw.prayerCity) ? raw.prayerCity : current.prayerCity,
          prayerCoords: typeof raw.prayerCoords === 'string' ? raw.prayerCoords.slice(0, 60) : current.prayerCoords,
          prayerAsr: raw.prayerAsr === 'shafi' || raw.prayerAsr === 'hanafi' ? raw.prayerAsr : current.prayerAsr,
          groupTabsFromOpener: typeof raw.groupTabsFromOpener === 'boolean' ? raw.groupTabsFromOpener : current.groupTabsFromOpener,
          pdfOpenChoice: raw.pdfOpenChoice !== undefined && isPdfChoice(raw.pdfOpenChoice) ? raw.pdfOpenChoice : current.pdfOpenChoice,
        };
      },
    },
  ),
);

bindLanguageReader(() => useSettingsStore.getState().language);

// Search shortcuts (B4): parsed once per stored value, not on every keystroke.
let shortcutsCache: { raw: string; list: readonly SearchShortcut[] } | null = null;
bindSearchShortcutsReader(() => {
  const raw = useSettingsStore.getState().searchShortcuts;
  if (!shortcutsCache || shortcutsCache.raw !== raw) {
    shortcutsCache = { raw, list: parseSearchShortcuts(raw) };
  }
  return shortcutsCache.list;
});

// Every search URL reads the user's search settings at the moment it is built (B5).
bindSearchSettingsReader(() => {
  const state = useSettingsStore.getState();
  return {
    // B11 #111: a search typed in an incognito tab uses the incognito engine when one is chosen.
    engine: searchEngineFor(
      normalizeSearchEngineId(state.searchEngine),
      normalizeIncognitoSearchEngine(state.incognitoSearchEngine),
      isIncognitoInFront(),
    ),
    safeSearch: normalizeSafeSearch(state.safeSearch),
    language: normalizeSearchLanguage(state.searchLanguage),
    region: normalizeSearchRegion(state.searchRegion),
    appLanguage: state.language,
  };
});

export * from './selectors';
export type { SettingsActions, SettingsKey, SettingsState, SettingsStore } from './types';
