import { EMPTY_LINK_RULES } from '@/downloads/bulk/link-rules';
import { DEFAULT_DOWNLOAD_SETTINGS } from '@/downloads/settings/types';
import { DEFAULT_DOWNLOAD_HOURS } from '@/downloads/v2/conditions';
import { DEFAULT_CONNECTIONS_PER_FILE, DEFAULT_LIVE_RECORDING_MAX_MINUTES } from '@/downloads/v2/settings';
import { DEFAULT_SPEED_LIMIT } from '@/downloads/v2/speed-limit';
import { DEFAULT_FILE_EXTENSION } from '@/downloads/v2/file-extension';
import { DEFAULT_FILENAME_TEMPLATE } from '@/downloads/v2/filename-template';

import {
  DEFAULT_SAFE_SEARCH,
  DEFAULT_SEARCH_ENGINE,
  DEFAULT_SEARCH_LANGUAGE,
  DEFAULT_SEARCH_REGION,
} from '@/browser/search/search-engines';
import { DEFAULT_ADDRESS_BAR_POSITION } from '@/browser/address-bar/address-bar-settings';
import { DEFAULT_SEARCH_SHORTCUTS_JSON } from '@/browser/search/search-shortcuts';
import { DEFAULT_TAB_SORT_ORDER } from '@/browser/tabs/tab-list-ops';
import { DEFAULT_SCROLL_SPEED } from '@/browser/scroll/scroll-speed';
import { DEFAULT_PRELOAD_PAGES } from '@/browser/preload/preload-policy';
import { DEFAULT_COOKIE_POLICY, DEFAULT_JAVASCRIPT_EXCEPTIONS_JSON } from '@/browser/privacy/privacy-settings';

import type { SettingsState } from './types';
import { DEFAULT_SETTINGS_VIEW } from './settings-view';
import { DEFAULT_AFTER_DOWNLOAD_ACTION } from '@/downloads/v2/after-download';
// B21 (Hamza)
import { DEFAULT_STARTUP_OPTION } from '@/browser/startup/startup-settings';
import { DEFAULT_TOOLBAR_BUTTONS_VALUE } from '@/browser/startup/toolbar-buttons';
import { START_PAGE_COLORS, START_PAGE_GRADIENTS } from '@/browser/startup/start-page-background';
// B3 (Hamza)
import { DEFAULT_TAB_SLEEP_AFTER } from '@/browser/tab-sound/tab-sleep';
// B13 (Hamza)
import { DEFAULT_SITE_PERMISSIONS_JSON } from '@/browser/site-permissions/site-permissions';
// B15 (Hamza)
import {
  DEFAULT_READER_FONT_FAMILY,
  DEFAULT_READER_FONT_SIZE,
  DEFAULT_READER_LINE_SPACING,
  DEFAULT_READER_SPEECH_RATE,
  DEFAULT_READER_THEME,
} from '@/browser/reader/reader-settings';
// B16 (Hamza)
import {
  BRIGHTNESS_SYSTEM,
  DEFAULT_COLOR_FILTER,
  DEFAULT_FORCE_DARK,
  DEFAULT_NIGHT_LIGHT_STRENGTH,
  DEFAULT_PAGE_DISPLAY_SITES_JSON,
  DEFAULT_PAGE_FONT_STYLE,
  DEFAULT_TEXT_ZOOM,
} from '@/browser/page-display/page-display-settings';
// B18 (Hamza)
import {
  DEFAULT_BATTERY_SAVER,
  DEFAULT_CACHE_LIMIT,
  DEFAULT_IMAGE_EXCEPTIONS_JSON,
} from '@/browser/data-saver/data-saver-settings';
// B14 (Hamza)
import {
  DEFAULT_AD_ALLOWED_SITES_JSON,
  DEFAULT_AUTOPLAY,
  DEFAULT_AUTOPLAY_SITES_JSON,
} from '@/browser/blocking/blocking-settings';
import { DEFAULT_FOCUS_MINUTES_CHOICE } from '@/browser/blocking/site-limits';
// B11 (Hamza)
import { DEFAULT_INCOGNITO_SEARCH_ENGINE } from '@/browser/incognito/incognito-settings';
// B22 (Hamza)
import { DEFAULT_OPEN_IN_APP_NEVER_JSON } from '@/browser/open-in-app/open-in-app';
import { DEFAULT_FORM_SNIPPETS_JSON } from '@/browser/form-snippets/form-snippets';

export const initialSettingsState: SettingsState = {
  clipboardMonitor: false,
  downloadDirectory: null,
  afterDownloadAction: DEFAULT_AFTER_DOWNLOAD_ACTION,
  wifiOnly: DEFAULT_DOWNLOAD_SETTINGS.wifiOnly,
  filenameTemplate: DEFAULT_FILENAME_TEMPLATE,
  fileExtension: DEFAULT_FILE_EXTENSION,
  confirmBeforeStart: false,
  autoResume: true,
  debugLogs: false,
  notifications: true,
  notificationSound: true,
  notificationVibrate: false,
  notificationSilent: false,
  language: 'en',
  defaultTab: 'browser',
  maxConcurrentDownloads: 2,
  dataLimitDailyMb: 0,
  dataLimitMonthlyMb: 0,
  saveToGallery: true,
  connectionsPerFile: DEFAULT_CONNECTIONS_PER_FILE,
  multiNetwork: false,
  backgroundPlayback: false,
  downloadSpeedLimit: DEFAULT_SPEED_LIMIT,
  downloadHours: { ...DEFAULT_DOWNLOAD_HOURS, days: [...DEFAULT_DOWNLOAD_HOURS.days] },
  notOnRoaming: false,
  pauseOnLowBattery: false,
  onlyWhileCharging: false,
  liveRecording: true,
  compressAfterDownload: false,
  askWhereToSave: false,
  liveRecordingApproved: true,
  bufferKb: 64,
  writeCacheKb: 0,
  lowMemoryMode: 'auto',
  cooldownSeconds: 0,
  exitWhenDone: false,
  linkRules: { ...EMPTY_LINK_RULES },
  liveRecordingMaxMinutes: DEFAULT_LIVE_RECORDING_MAX_MINUTES,
  tapToToggle: false,
  tabSortOrder: DEFAULT_TAB_SORT_ORDER,
  searchEngine: DEFAULT_SEARCH_ENGINE,
  safeSearch: DEFAULT_SAFE_SEARCH,
  searchLanguage: DEFAULT_SEARCH_LANGUAGE,
  searchRegion: DEFAULT_SEARCH_REGION,
  searchSuggestions: true,
  addressBarPosition: DEFAULT_ADDRESS_BAR_POSITION,
  addressBarAutoHide: false,
  searchShortcuts: DEFAULT_SEARCH_SHORTCUTS_JSON,
  swipeNavigation: true,
  scrollSpeed: DEFAULT_SCROLL_SPEED,
  volumeKeyScroll: false,
  popupBlocker: true,
  urlAutocomplete: true,
  domainHighlight: true,
  tabPreviews: true,
  tabAudioIndicator: true,
  homeQuickAccess: true,
  homeRecentDownloads: true,
  cardSpeed: true,
  cardAverageSpeed: true,
  cardRemaining: true,
  cardElapsed: true,
  cardGraph: true,
  downloadsTotalSpeed: true,
  showInFolderButton: true,
  autoOrganizeFiles: false,
  autoOrganizeBy: 'type',
  pageHighlights: true,
  preloadPages: DEFAULT_PRELOAD_PAGES,
  cookiePolicy: DEFAULT_COOKIE_POLICY,
  doNotTrack: false,
  antiFingerprint: false,
  httpsOnly: false,
  insecurePageWarning: true,
  javaScript: true,
  javaScriptExceptions: DEFAULT_JAVASCRIPT_EXCEPTIONS_JSON,
  saveHistory: true,
  clearHistoryOnExit: false,
  homepageUrl: '',
  startupOption: DEFAULT_STARTUP_OPTION,
  spellCheck: true,
  toolbarButtons: DEFAULT_TOOLBAR_BUTTONS_VALUE,
  startPageBackground: 'theme',
  startPageBackgroundColor: START_PAGE_COLORS[0].id,
  startPageBackgroundGradient: START_PAGE_GRADIENTS[0].id,
  startPageBackgroundPhoto: '',
  tabSleepAfter: DEFAULT_TAB_SLEEP_AFTER,
  tabSleepDefaultOn: true,
  sitePermissions: DEFAULT_SITE_PERMISSIONS_JSON,
  bookmarksBar: false,
  linkCheckWifiOnly: true,
  readerTheme: DEFAULT_READER_THEME,
  readerFontSize: DEFAULT_READER_FONT_SIZE,
  readerFontFamily: DEFAULT_READER_FONT_FAMILY,
  readerLineSpacing: DEFAULT_READER_LINE_SPACING,
  readerImages: true,
  readerSpeechRate: DEFAULT_READER_SPEECH_RATE,
  pageForceDark: DEFAULT_FORCE_DARK,
  pageTextZoom: DEFAULT_TEXT_ZOOM,
  pageForceZoom: false,
  pageTextReflow: false,
  pageFontStyle: DEFAULT_PAGE_FONT_STYLE,
  pageUrduNastaliq: true,
  pageColorFilter: DEFAULT_COLOR_FILTER,
  pageNightLight: false,
  pageNightLightStrength: DEFAULT_NIGHT_LIGHT_STRENGTH,
  pageBrightness: BRIGHTNESS_SYSTEM,
  pageDisplaySites: DEFAULT_PAGE_DISPLAY_SITES_JSON,
  blockImages: false,
  imageExceptions: DEFAULT_IMAGE_EXCEPTIONS_JSON,
  imagesWifiOnly: false,
  dataSaver: false,
  liteMode: false,
  lightweightHome: false,
  batterySaver: DEFAULT_BATTERY_SAVER,
  hardwareAcceleration: true,
  cacheLimitMb: DEFAULT_CACHE_LIMIT,
  adBlocker: false,
  trackerBlocker: false,
  adAllowedSites: DEFAULT_AD_ALLOWED_SITES_JSON,
  autoplay: DEFAULT_AUTOPLAY,
  autoplaySites: DEFAULT_AUTOPLAY_SITES_JSON,
  focusMinutes: DEFAULT_FOCUS_MINUTES_CHOICE,
  incognitoSearchEngine: DEFAULT_INCOGNITO_SEARCH_ENGINE,
  openInAppPrompt: true,
  openInAppNever: DEFAULT_OPEN_IN_APP_NEVER_JSON,
  formSnippets: DEFAULT_FORM_SNIPPETS_JSON,
  devTools: false,
  pageAlertHours: 6,
  pageAlertWifiOnly: true,
  offerTranslate: true,
  translateNeverLanguages: '[]',
  translateNeverSites: '[]',
  showHijriCalendar: false,
  hijriAdjust: 0,
  showPrayerTimes: false,
  prayerCity: 'lahore',
  prayerCoords: '',
  prayerAsr: 'hanafi',
  pdfOpenChoice: 'ask',
  groupTabsFromOpener: false,
  settingsView: DEFAULT_SETTINGS_VIEW,
};
