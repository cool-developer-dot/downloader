import type { DsIconName } from '@/design';

import type { GUIDE_SCREENS } from './placement';

type Groups = (typeof GUIDE_SCREENS)[keyof typeof GUIDE_SCREENS]['groups'][number];
/** Every feature the guide draws as a row somewhere. */
type RowId = Extract<Groups, { draw: 'rows' }>['items'][number]['id'];

/** The icon on a row's tile, like the app's other lists. A row without one here does not compile. */
export const GUIDE_ICONS: Readonly<Record<RowId, DsIconName>> = {
  // Browser
  f161: 'book-open', f172: 'palette', f173: 'volume-2', f261: 'highlighter', f279: 'pencil',
  f78: 'pencil', f80: 'arrow-up-down', f81: 'bookmark', f92: 'tags', f93: 'notebook-pen', f89: 'list-checks', f91: 'link',
  f121: 'ban', f114: 'eye-off', f120: 'app-window', f126: 'alert-triangle', xPhishingSafeBrowsing: 'shield-check',
  f124: 'lock', f125: 'shield', f134: 'network', f135: 'code',
  f112: 'cookie', f113: 'cookie', f115: 'hand', xAntiFingerprinting: 'fingerprint',
  f116: 'list-checks', f117: 'globe', f118: 'camera', f119: 'bell', f130: 'database',
  f106: 'smartphone', f109: 'eraser', f107: 'download', f108: 'palette', f111: 'search', xExtensionsInIncognito: 'layers',
  f138: 'key', f140: 'key', f141: 'sparkles', xPasswordCheckup: 'shield-check', f143: 'arrow-up-down', f150: 'ban',
  f145: 'house', f147: 'user', xPaymentAutofill: 'square', f274: 'square-pen',
  f225: 'code', f230: 'database', f231: 'shield', xPerformanceProfiler: 'gauge', f199: 'terminal',
  f226: 'user', f227: 'smartphone', f228: 'bug',
  f56: 'search', f232: 'house', f28: 'arrow-up-down', f29: 'chevron-up', f238: 'sliders-horizontal',
  f184: 'arrow-down-to-line', f188: 'zap', f185: 'gauge', f189: 'cpu', f190: 'monitor', f191: 'battery', f192: 'hard-drive', f193: 'wifi', f183: 'image',
  f24: 'text-cursor-input', xVoiceSearch: 'mic', f65: 'layout-grid', f61: 'eye-off', f62: 'shield-check', f63: 'languages', f64: 'globe',
  f5: 'pin', f7: 'copy', f8: 'volume-x', f220: 'volume-2', f16: 'external-link', f9: 'x', f10: 'trash-2', f51: 'layers', f52: 'venetian-mask', f44: 'history',
  f98: 'clock', f99: 'log-out', f101: 'eye-off', f103: 'upload', f278: 'circle-dot', f276: 'ban', f277: 'timer', f187: 'ban', f218: 'circle-play',
  f164: 'type', f170: 'type', f272: 'languages', f271: 'keyboard', f237: 'check-check', f165: 'maximize', f169: 'scroll-text',
  f163: 'moon', f179: 'palette', f180: 'moon', f181: 'sun', f245: 'image',
  // Downloader
  f299: 'user', f487: 'key', f515: 'plus', f479: 'circle-check', f315: 'layers', f305: 'arrow-up-to-line', f337: 'network', f340: 'gauge', f347: 'copy',
  f480: 'settings', f495: 'notebook-pen', f351: 'calendar', f352: 'clock', f360: 'calendar',
  f354: 'globe', f355: 'battery-medium', f356: 'power', f358: 'log-out', f361: 'check-check', f346: 'arrow-up-to-line',
  xSeedsLeechers: 'users', xShareRatio: 'share-2', xSequentialDownload: 'list', xDht: 'network', xPort: 'server', xIpFilter: 'shield', xProtocolEncryption: 'lock', xBindToVpn: 'shield-check', xUploadLimit: 'upload',
  f422: 'bell', f421: 'bug', f415: 'eraser', f423: 'upload', f465: 'folder', f395: 'save', f155: 'folder-open',
  f339: 'gauge', f344: 'hard-drive', f350: 'database', f348: 'cpu',
  xCrossDeviceSync: 'refresh-cw', xSendToDevice: 'cast', xSaveAutoUploadToCloud: 'cloud', xBatteryExemption: 'battery',
  f296: 'pencil', f297: 'folder', f381: 'eye', f370: 'captions', f368: 'list', f369: 'list-checks', f488: 'gauge', f506: 'timer',
  f377: 'radio', f374: 'scissors', f375: 'tag', xConvertTo: 'repeat', xCompress: 'package',
  f382: 'folder', f383: 'file', f384: 'globe', f379: 'type', f386: 'copy', f396: 'sliders-horizontal', f387: 'tags', f494: 'file-text',
  f937: 'sparkles', f938: 'list-checks', f943: 'calendar', f944: 'eye', f505: 'sliders-horizontal', f441: 'network', f442: 'network',
  f443: 'user', f444: 'code', f301: 'link', f445: 'lock', f447: 'globe', f499: 'terminal', xMultiNetworkDownload: 'wifi', xRemoteControlWebUi: 'monitor', xExtensionBridge: 'layers', xCli: 'terminal',
  f398: 'folder-open', f407: 'file-archive', f409: 'shield-check', f413: 'lock', f156: 'external-link', xShare: 'share-2', xSaveToCloud: 'cloud',
  f332: 'refresh-cw', f345: 'server', f349: 'timer', xAutoResume: 'play', f412: 'rotate-cw',
  f452: 'bell', f453: 'smartphone', f457: 'bell-off', f456: 'layout-grid', f660: 'music', xFloatingWidget: 'app-window',
  // Player
  f582: 'fast-forward', f585: 'hand', f545: 'fast-forward', f586: 'sliders-horizontal', f587: 'ban', f548: 'volume-2', f575: 'sun', f562: 'keyboard', f710: 'hand',
  f590: 'scan', f598: 'layers', f599: 'captions', f603: 'file-text', f601: 'languages', f592: 'type', f593: 'palette', f594: 'type', f595: 'square', f596: 'arrow-up-down', f597: 'timer', f600: 'languages', f604: 'pencil',
  f553: 'languages', f554: 'timer', f555: 'headphones', f556: 'sliders-horizontal', f557: 'moon', f558: 'sliders-vertical', f559: 'volume-2', f646: 'gauge',
  f561: 'headphones', f717: 'user', f718: 'cast', f716: 'alert-triangle', f642: 'music', f654: 'book-open', f655: 'bookmark', f736: 'gauge',
  xTrim: 'scissors', xMerge: 'layers', xConvert: 'repeat', xExtractAudio: 'music', xChangeSpeed: 'gauge', xWatermark: 'type', xScreenshot: 'camera', xScreenRec: 'monitor', xGif: 'images',
  f608: 'cpu', f610: 'refresh-cw', f738: 'cpu', f576: 'smartphone', f578: 'book-open', f579: 'tv', f662: 'skip-forward', f699: 'battery', f701: 'radio', f704: 'eye-off', f687: 'history',
  f618: 'pencil', f629: 'arrow-up-down', f728: 'share-2', f619: 'list', f620: 'step-forward', f639: 'scroll-text', f640: 'clock', f638: 'tag', f637: 'image', f650: 'sliders-vertical', xVisualizer: 'sparkles',
  f644: 'moon', xMusicAlarm: 'bell', f652: 'scissors', f653: 'bell', f661: 'headphones', f560: 'headphones', f670: 'gauge', f669: 'database', f672: 'download',
  f677: 'scissors', f682: 'layers', f680: 'package', f678: 'music', f684: 'gauge', f683: 'type', f681: 'monitor', f676: 'images', f675: 'camera',
  // Files
  f761: 'list', f762: 'layout-grid', f763: 'image', f764: 'folder', f769: 'sliders-vertical', f770: 'file-text', f771: 'hard-drive', f772: 'list-checks', f773: 'calendar',
  f765: 'arrow-up-down', f766: 'arrow-up-to-line', f767: 'folder', f768: 'eye',
  f686: 'lock', f459: 'lock', f908: 'shield', f910: 'folder', f912: 'fingerprint', f913: 'camera', f984: 'key', f909: 'shield-check', f463: 'shield-check', f460: 'history', f911: 'eye-off', f915: 'hand', f983: 'ban',
  f826: 'info', f833: 'calendar', f834: 'folder-open', f835: 'file', f827: 'shield-check', f828: 'camera', f829: 'film', f831: 'key', f939: 'tags', f941: 'notebook-pen', f977: 'palette', f958: 'history', f959: 'layers', f957: 'scroll-text', f968: 'clock',
  f841: 'archive', f842: 'list-checks', f837: 'folder-open', f838: 'file-archive', f839: 'file-archive', f847: 'folder', f836: 'archive', f846: 'plus', f843: 'gauge', f844: 'layers', f840: 'lock', f848: 'trash-2', f965: 'scissors', f966: 'link',
  f830: 'package', xInstallApk: 'download', xMalwareWarning: 'shield', f157: 'alert-triangle', f784: 'trash-2', f800: 'circle-check', f802: 'x', f801: 'trash-2', f804: 'undo-2', f264: 'file-text', f265: 'external-link',
  // Settings and first run
  xTheme: 'palette', xLanguage: 'languages', f233: 'power', f474: 'layout-grid', xAppLock: 'lock', xNotifications: 'bell', xBackupRestore: 'cloud', f241: 'rotate-cw', f470: 'rotate-cw', f950: 'rotate-cw',
  f516: 'sparkles', f517: 'sliders-horizontal', xStorageAccess: 'folder', xClipboardMonitor: 'clipboard', xCamera: 'camera',
  f206: 'users', f207: 'circle-user-round', f208: 'venetian-mask', f982: 'user', f930: 'save', f931: 'calendar', f932: 'undo-2', f933: 'layers', f934: 'save', f936: 'settings', f471: 'settings', f462: 'list', f209: 'cloud', f210: 'upload', f700: 'refresh-cw',
  f502: 'upload', f503: 'download', f956: 'refresh-cw', xAutoUpload: 'cloud', xLanguageList: 'languages', f263: 'scan', f493: 'file-text', xRtlLayout: 'arrow-left',
  xLockAfter: 'clock', xChangePin: 'key', f916: 'smartphone', f689: 'ban', f688: 'user', f690: 'key', f712: 'lock', f730: 'timer',
  xHelpTips: 'book-open', xSendFeedback: 'pencil', xPrivacyPolicy: 'shield', f246: 'keyboard', f702: 'keyboard', f963: 'keyboard', f504: 'refresh-cw', f518: 'bug',
};

/** Rows the app has and the guide doesn't place ("Other options"), by their id. */
const EXTRA_ICONS: Readonly<Record<string, DsIconName>> = {
  'about-rate': 'star', 'send-to-computer': 'monitor', 'network-reset': 'rotate-cw',
  'add-download-clipboard-monitor': 'clipboard', 'add-download-playlist': 'list',
  'audio-reset': 'rotate-cw', 'gestures-reset': 'rotate-cw', 'subtitles-reset': 'rotate-cw',
  'bookmark-manager-clear': 'trash-2', 'bookmark-manager-search-button': 'search',
  'browser-developer-enable': 'code', 'browser-privacy-allowed-sites': 'shield-check', 'browser-privacy-js-sites': 'code',
  'browser-search-engine': 'search',
  'browser-settings-battery': 'battery', 'browser-settings-capture': 'file-text', 'browser-settings-clear-cache': 'eraser',
  'browser-settings-image-exceptions': 'image', 'browser-settings-preload': 'zap', 'browser-settings-qr-widget': 'qr-code',
  'browser-tab-option-close': 'x', 'browser-tab-option-group': 'layers', 'browser-tab-option-move-down': 'chevron-down', 'browser-tab-option-move-up': 'chevron-up', 'browser-tab-option-sleep': 'moon',
  'browser-tabs-close-all': 'x', 'browser-tabs-group-by-site': 'layers', 'browser-tabs-new-incognito': 'venetian-mask', 'browser-tabs-sleep': 'moon', 'browser-tabs-sort': 'arrow-up-down',
  'browser-utilities-open-in-app-never': 'external-link', 'browser-utilities-saved-notes': 'notebook-pen',
  'display-force-dark-app': 'moon', 'display-sites': 'globe',
  'download-details-comments-row': 'scroll-text', 'download-details-edit-row': 'scissors', 'download-details-favorite': 'heart', 'download-details-file-actions': 'folder-open',
  'download-details-info-row': 'info', 'download-details-integrity-row': 'shield-check', 'download-details-links-row': 'link', 'download-details-save-location-row': 'folder',
  'download-details-save-thumbnail': 'image', 'download-details-subtitles-row': 'captions', 'download-details-watch-row': 'eye',
  'download-settings-connections-per-file': 'network', 'download-settings-low-memory-auto': 'cpu', 'download-settings-save-to-gallery': 'images', 'download-settings-subtitles': 'captions', 'download-settings-subtitles-mode': 'captions',
  'downloads-alerts-mode-beginner': 'sparkles', 'downloads-alerts-notifications': 'bell', 'downloads-alerts-permission': 'bell',
  'downloads-queues-concurrent': 'layers', 'downloads-queues-wifi-only': 'wifi', 'downloads-statistics-queue-backup': 'arrow-up-down',
  'file-actions-delete': 'trash-2', 'file-actions-folder': 'folder-open', 'file-actions-play': 'play', 'file-actions-rename': 'pencil',
  'focus-autoplay-sites': 'globe', 'focus-quiet-downloads': 'bell-off', 'history-clear-searches': 'eraser',
  'library-device-videos': 'smartphone', 'library-private': 'lock',
  'page-tools-desktop': 'monitor', 'page-tools-highlights-page': 'highlighter', 'page-tools-text-size': 'type',
  'player-settings-auto-next': 'skip-forward', 'player-settings-background': 'headphones', 'player-settings-info': 'info', 'player-settings-next-episode': 'step-forward',
  'player-settings-orientation': 'rotate-cw', 'player-settings-resume': 'play', 'player-settings-seek': 'fast-forward', 'player-settings-volume-keys': 'volume-2',
};

export const guideIcon = (id: string): DsIconName => (GUIDE_ICONS as Record<string, DsIconName>)[id] ?? EXTRA_ICONS[id] ?? 'settings';
