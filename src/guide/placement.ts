/**
 * Where every feature sits — the client's "65-screen placement guide" (2026-12-25) as data: for each of the 65 screens
 * its top-bar buttons, its headings in order, and under each heading the features with their control. `draw` is how the
 * guide draws the group: wrapping pills or one card per row.
 *
 * `f<n>` is the feature with number n in the client's list; `x<Name>` is one the guide shows without a number. Labels
 * are `guide.<id>` in the catalogs. The screens are built from this file (`GuideScreen`), and TypeScript refuses a
 * screen that leaves out a feature or gives it the wrong control. Change a placement here, never in a screen.
 */
export type GuideControl = 'button' | 'chip' | 'toggle' | 'row';
export type GuideDraw = 'chips' | 'rows';

export const GUIDE_SCREENS = {
  1: {
    tab: 'browser',
    top: [{ id: 'f35', control: 'button' }, { id: 'f30', control: 'button' }, { id: 'xVoiceSearch', control: 'button' }],
    groups: [
      {
        head: 'hQuickTools',
        draw: 'chips',
        items: [
          { id: 'f291', control: 'chip' },
          { id: 'f36', control: 'chip' },
          { id: 'f37', control: 'chip' },
          { id: 'f285', control: 'chip' },
        ],
      },
      {
        head: 'hWidgets',
        draw: 'chips',
        items: [
          { id: 'f270', control: 'chip' },
          { id: 'f269', control: 'chip' },
        ],
      },
      {
        head: 'hStartPage',
        draw: 'chips',
        items: [
          { id: 'xQuickAccessTiles', control: 'chip' },
          { id: 'xRecentDownloads', control: 'chip' },
        ],
      },
    ],
  },
  2: {
    tab: 'browser',
    top: [{ id: 'f13', control: 'button' }, { id: 'f3', control: 'button' }],
    groups: [
      {
        head: 'hTabStrip',
        draw: 'chips',
        items: [
          { id: 'f6', control: 'chip' },
          { id: 'f14', control: 'chip' },
          { id: 'f15', control: 'toggle' },
          { id: 'f17', control: 'toggle' },
          { id: 'f11', control: 'chip' },
          { id: 'f283', control: 'toggle' },
        ],
      },
      {
        head: 'hSmartTabs',
        draw: 'chips',
        items: [
          { id: 'f258', control: 'chip' },
          { id: 'f259', control: 'chip' },
          { id: 'f288', control: 'chip' },
        ],
      },
    ],
  },
  3: {
    tab: 'browser',
    top: [{ id: 'f66', control: 'button' }],
    groups: [
      {
        head: 'hFindInPage',
        draw: 'chips',
        items: [
          { id: 'f67', control: 'chip' },
          { id: 'f68', control: 'chip' },
          { id: 'f69', control: 'toggle' },
          { id: 'f70', control: 'toggle' },
          { id: 'f71', control: 'toggle' },
        ],
      },
      {
        head: 'hReading',
        draw: 'rows',
        items: [
          { id: 'f161', control: 'row' },
          { id: 'f172', control: 'row' },
          { id: 'f173', control: 'row' },
          { id: 'f261', control: 'toggle' },
          { id: 'f279', control: 'row' },
        ],
      },
      {
        head: 'hCaptureSave',
        draw: 'chips',
        items: [
          { id: 'f174', control: 'button' },
          { id: 'f175', control: 'button' },
          { id: 'f176', control: 'button' },
          { id: 'f177', control: 'button' },
          { id: 'f178', control: 'button' },
          { id: 'f280', control: 'chip' },
        ],
      },
      {
        head: 'hSelectedText',
        draw: 'chips',
        items: [
          { id: 'f72', control: 'chip' },
          { id: 'f73', control: 'button' },
          { id: 'f74', control: 'button' },
          { id: 'xTranslateSelection', control: 'chip' },
          { id: 'xCopyFromImage', control: 'chip' },
        ],
      },
    ],
  },
  4: {
    tab: 'browser',
    top: [{ id: 'f77', control: 'button' }, { id: 'f84', control: 'button' }, { id: 'f85', control: 'button' }],
    groups: [
      {
        head: 'hOrganise',
        draw: 'rows',
        items: [
          { id: 'f78', control: 'row' },
          { id: 'f80', control: 'row' },
          { id: 'f81', control: 'row' },
          { id: 'f92', control: 'row' },
          { id: 'f93', control: 'row' },
        ],
      },
      {
        head: 'hLists',
        draw: 'rows',
        items: [
          { id: 'f89', control: 'row' },
          { id: 'f91', control: 'row' },
        ],
      },
      {
        head: 'hManage',
        draw: 'chips',
        items: [
          { id: 'f83', control: 'button' },
          { id: 'f87', control: 'button' },
        ],
      },
    ],
  },
  5: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hBlockers',
        draw: 'rows',
        items: [
          { id: 'f121', control: 'toggle' },
          { id: 'f114', control: 'toggle' },
          { id: 'f120', control: 'toggle' },
          { id: 'f126', control: 'toggle' },
          { id: 'xPhishingSafeBrowsing', control: 'row' },
        ],
      },
      {
        head: 'hConnection',
        draw: 'rows',
        items: [
          { id: 'f124', control: 'toggle' },
          { id: 'f125', control: 'row' },
          { id: 'f134', control: 'row' },
          { id: 'f135', control: 'toggle' },
        ],
      },
      {
        head: 'hCookiesTracking',
        draw: 'rows',
        items: [
          { id: 'f112', control: 'toggle' },
          { id: 'f113', control: 'toggle' },
          { id: 'f115', control: 'toggle' },
          { id: 'xAntiFingerprinting', control: 'row' },
        ],
      },
      {
        head: 'hPerSite',
        draw: 'rows',
        items: [
          { id: 'f116', control: 'row' },
          { id: 'f117', control: 'row' },
          { id: 'f118', control: 'row' },
          { id: 'f119', control: 'row' },
          { id: 'f130', control: 'row' },
        ],
      },
    ],
  },
  6: {
    tab: 'browser',
    top: [{ id: 'f104', control: 'button' }, { id: 'f105', control: 'button' }],
    groups: [
      {
        head: 'hPrivacy',
        draw: 'rows',
        items: [
          { id: 'f106', control: 'toggle' },
          { id: 'f109', control: 'toggle' },
          { id: 'f107', control: 'row' },
        ],
      },
      {
        head: 'hLookSearch',
        draw: 'rows',
        items: [
          { id: 'f108', control: 'row' },
          { id: 'f111', control: 'row' },
          { id: 'xExtensionsInIncognito', control: 'row' },
        ],
      },
    ],
  },
  7: {
    tab: 'browser',
    top: [{ id: 'f139', control: 'button' }, { id: 'f142', control: 'button' }],
    groups: [
      {
        head: 'hPasswords',
        draw: 'rows',
        items: [
          { id: 'f138', control: 'button' },
          { id: 'f140', control: 'row' },
          { id: 'f141', control: 'row' },
          { id: 'xPasswordCheckup', control: 'row' },
          { id: 'f143', control: 'button' },
          { id: 'f150', control: 'row' },
        ],
      },
      {
        head: 'hAutofill',
        draw: 'rows',
        items: [
          { id: 'f145', control: 'row' },
          { id: 'f147', control: 'row' },
          { id: 'xPaymentAutofill', control: 'row' },
          { id: 'f274', control: 'row' },
        ],
      },
    ],
  },
  8: {
    tab: 'browser',
    top: [{ id: 'f222', control: 'button' }, { id: 'f223', control: 'button' }, { id: 'f224', control: 'button' }],
    groups: [
      {
        head: 'hInspect',
        draw: 'rows',
        items: [
          { id: 'f225', control: 'row' },
          { id: 'f230', control: 'row' },
          { id: 'f231', control: 'row' },
          { id: 'xPerformanceProfiler', control: 'row' },
          { id: 'f199', control: 'row' },
        ],
      },
      {
        head: 'hDevice',
        draw: 'rows',
        items: [
          { id: 'f226', control: 'row' },
          { id: 'f227', control: 'row' },
          { id: 'f228', control: 'row' },
        ],
      },
    ],
  },
  9: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hGeneral',
        draw: 'rows',
        items: [
          { id: 'f56', control: 'row' },
          { id: 'f232', control: 'row' },
          { id: 'f28', control: 'row' },
          { id: 'f29', control: 'toggle' },
          { id: 'f238', control: 'row' },
        ],
      },
      {
        head: 'hNavigationScrolling',
        draw: 'chips',
        items: [
          { id: 'f42', control: 'chip' },
          { id: 'f45', control: 'chip' },
          { id: 'f46', control: 'chip' },
          { id: 'f47', control: 'chip' },
          { id: 'f53', control: 'chip' },
          { id: 'f54', control: 'toggle' },
          { id: 'f55', control: 'toggle' },
          { id: 'f240', control: 'chip' },
        ],
      },
      {
        head: 'hPerformance',
        draw: 'rows',
        items: [
          { id: 'f184', control: 'toggle' },
          { id: 'f188', control: 'toggle' },
          { id: 'f185', control: 'row' },
          { id: 'f189', control: 'toggle' },
          { id: 'f190', control: 'row' },
          { id: 'f191', control: 'toggle' },
          { id: 'f192', control: 'row' },
          { id: 'f193', control: 'row' },
          { id: 'f183', control: 'toggle' },
        ],
      },
      {
        head: 'hUploads',
        draw: 'chips',
        items: [
          { id: 'f254', control: 'chip' },
          { id: 'f255', control: 'chip' },
        ],
      },
    ],
  },
  10: {
    tab: 'downloads',
    top: [{ id: 'f322', control: 'button' }, { id: 'f327', control: 'button' }, { id: 'f328', control: 'button' }, { id: 'f329', control: 'button' }],
    groups: [
      {
        head: 'hEachDownloadShows',
        draw: 'chips',
        items: [
          { id: 'f311', control: 'chip' },
          { id: 'f312', control: 'chip' },
          { id: 'f308', control: 'chip' },
          { id: 'f314', control: 'chip' },
          { id: 'f316', control: 'chip' },
        ],
      },
      {
        head: 'hPerDownloadControls',
        draw: 'chips',
        items: [
          { id: 'f335', control: 'chip' },
          { id: 'f334', control: 'button' },
          { id: 'f411', control: 'chip' },
        ],
      },
    ],
  },
  11: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hAddBy',
        draw: 'chips',
        items: [
          { id: 'f292', control: 'button' },
          { id: 'f293', control: 'button' },
          { id: 'xMagnet', control: 'chip' },
          { id: 'xTorrent', control: 'chip' },
          { id: 'xFtp', control: 'chip' },
        ],
      },
      {
        head: 'hAccess',
        draw: 'rows',
        items: [
          { id: 'f299', control: 'row' },
          { id: 'f487', control: 'button' },
        ],
      },
      {
        head: 'hQuick',
        draw: 'rows',
        items: [
          { id: 'f515', control: 'button' },
          { id: 'f479', control: 'toggle' },
        ],
      },
    ],
  },
  12: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hProgress',
        draw: 'rows',
        items: [
          { id: 'f315', control: 'row' },
          { id: 'f305', control: 'row' },
          { id: 'f337', control: 'row' },
          { id: 'f340', control: 'row' },
          { id: 'f347', control: 'row' },
        ],
      },
      {
        head: 'hNotes',
        draw: 'rows',
        items: [
          { id: 'f480', control: 'row' },
          { id: 'f495', control: 'row' },
        ],
      },
    ],
  },
  13: {
    tab: 'downloads',
    top: [{ id: 'f343', control: 'button' }],
    groups: [
      {
        head: 'hSchedule',
        draw: 'rows',
        items: [
          { id: 'f351', control: 'toggle' },
          { id: 'f352', control: 'row' },
          { id: 'f360', control: 'row' },
        ],
      },
      {
        head: 'hSmartRules',
        draw: 'rows',
        items: [
          { id: 'f354', control: 'toggle' },
          { id: 'f355', control: 'toggle' },
          { id: 'f356', control: 'toggle' },
          { id: 'f358', control: 'row' },
          { id: 'f361', control: 'row' },
          { id: 'f346', control: 'row' },
        ],
      },
    ],
  },
  14: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hTabs',
        draw: 'chips',
        items: [
          { id: 'xFiles', control: 'chip' },
          { id: 'xPeers', control: 'chip' },
          { id: 'xTrackers', control: 'chip' },
          { id: 'xInfo', control: 'chip' },
        ],
      },
      {
        head: 'hTransfer',
        draw: 'rows',
        items: [
          { id: 'xSeedsLeechers', control: 'row' },
          { id: 'xShareRatio', control: 'row' },
          { id: 'xSequentialDownload', control: 'row' },
        ],
      },
      {
        head: 'hNetwork',
        draw: 'rows',
        items: [
          { id: 'xDht', control: 'row' },
          { id: 'xPort', control: 'row' },
          { id: 'xIpFilter', control: 'row' },
          { id: 'xProtocolEncryption', control: 'row' },
          { id: 'xBindToVpn', control: 'row' },
          { id: 'xUploadLimit', control: 'row' },
        ],
      },
    ],
  },
  15: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hUsage',
        draw: 'chips',
        items: [
          { id: 'f416', control: 'chip' },
          { id: 'f417', control: 'chip' },
          { id: 'f418', control: 'chip' },
          { id: 'f419', control: 'chip' },
        ],
      },
      {
        head: 'hAlertsLogs',
        draw: 'rows',
        items: [
          { id: 'f422', control: 'row' },
          { id: 'f421', control: 'row' },
          { id: 'f415', control: 'button' },
          { id: 'f423', control: 'button' },
        ],
      },
    ],
  },
  16: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hStorage',
        draw: 'rows',
        items: [
          { id: 'f465', control: 'row' },
          { id: 'f395', control: 'row' },
          { id: 'f155', control: 'row' },
        ],
      },
      {
        head: 'hSpeed',
        draw: 'rows',
        items: [
          { id: 'f339', control: 'row' },
          { id: 'f344', control: 'row' },
          { id: 'f350', control: 'row' },
          { id: 'f348', control: 'toggle' },
        ],
      },
    ],
  },
  17: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hCloudDevices',
        draw: 'rows',
        items: [
          { id: 'xCrossDeviceSync', control: 'row' },
          { id: 'xSendToDevice', control: 'row' },
          { id: 'xSaveAutoUploadToCloud', control: 'row' },
        ],
      },
      {
        head: 'hBattery',
        draw: 'rows',
        items: [
          { id: 'xBatteryExemption', control: 'row' },
        ],
      },
    ],
  },
  18: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hLibraryViews',
        draw: 'chips',
        items: [
          { id: 'f628', control: 'chip' },
          { id: 'f708', control: 'chip' },
          { id: 'f711', control: 'chip' },
          { id: 'f732', control: 'chip' },
        ],
      },
      {
        head: 'hActions',
        draw: 'chips',
        items: [
          { id: 'f726', control: 'chip' },
          { id: 'f725', control: 'chip' },
          { id: 'xPlaylists', control: 'chip' },
          { id: 'xNetworkStream', control: 'chip' },
        ],
      },
    ],
  },
  19: {
    tab: 'player',
    top: [{ id: 'f564', control: 'button' }, { id: 'f574', control: 'button' }, { id: 'f697', control: 'button' }],
    groups: [
      {
        head: 'hPlayback',
        draw: 'chips',
        items: [
          { id: 'f520', control: 'button' },
          { id: 'f527', control: 'chip' },
          { id: 'f531', control: 'chip' },
          { id: 'f532', control: 'chip' },
          { id: 'f534', control: 'toggle' },
          { id: 'f537', control: 'chip' },
          { id: 'f538', control: 'chip' },
          { id: 'f541', control: 'chip' },
          { id: 'f543', control: 'chip' },
          { id: 'f544', control: 'chip' },
          { id: 'f722', control: 'button' },
        ],
      },
      {
        head: 'hPicture',
        draw: 'chips',
        items: [
          { id: 'f565', control: 'chip' },
          { id: 'f566', control: 'chip' },
          { id: 'f571', control: 'chip' },
          { id: 'f572', control: 'chip' },
          { id: 'f573', control: 'chip' },
          { id: 'f723', control: 'chip' },
          { id: 'f721', control: 'chip' },
        ],
      },
      {
        head: 'hMore',
        draw: 'chips',
        items: [
          { id: 'f739', control: 'chip' },
          { id: 'f705', control: 'chip' },
          { id: 'f706', control: 'chip' },
          { id: 'f727', control: 'chip' },
          { id: 'f733', control: 'chip' },
          { id: 'f734', control: 'toggle' },
          { id: 'f692', control: 'chip' },
        ],
      },
    ],
  },
  20: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hTouchGestures',
        draw: 'rows',
        items: [
          { id: 'f582', control: 'row' },
          { id: 'f585', control: 'row' },
          { id: 'f545', control: 'row' },
          { id: 'f586', control: 'row' },
          { id: 'f587', control: 'toggle' },
        ],
      },
      {
        head: 'hSoundScreen',
        draw: 'rows',
        items: [
          { id: 'f548', control: 'row' },
          { id: 'f575', control: 'toggle' },
          { id: 'f562', control: 'toggle' },
          { id: 'f710', control: 'row' },
        ],
      },
    ],
  },
  21: {
    tab: 'player',
    top: [{ id: 'f589', control: 'button' }, { id: 'f602', control: 'button' }],
    groups: [
      {
        head: 'hTracks',
        draw: 'rows',
        items: [
          { id: 'f590', control: 'toggle' },
          { id: 'f598', control: 'row' },
          { id: 'f599', control: 'row' },
          { id: 'f603', control: 'row' },
          { id: 'f601', control: 'row' },
        ],
      },
      {
        head: 'hStyle',
        draw: 'rows',
        items: [
          { id: 'f592', control: 'row' },
          { id: 'f593', control: 'row' },
          { id: 'f594', control: 'row' },
          { id: 'f595', control: 'row' },
          { id: 'f596', control: 'row' },
        ],
      },
      {
        head: 'hTiming',
        draw: 'rows',
        items: [
          { id: 'f597', control: 'row' },
          { id: 'f600', control: 'row' },
          { id: 'f604', control: 'row' },
        ],
      },
    ],
  },
  22: {
    tab: 'player',
    top: [{ id: 'f549', control: 'button' }],
    groups: [
      {
        head: 'hEqualizer',
        draw: 'chips',
        items: [
          { id: 'f550', control: 'chip' },
          { id: 'f729', control: 'button' },
          { id: 'f551', control: 'chip' },
          { id: 'f552', control: 'chip' },
        ],
      },
      {
        head: 'hSound',
        draw: 'rows',
        items: [
          { id: 'f553', control: 'row' },
          { id: 'f554', control: 'row' },
          { id: 'f555', control: 'row' },
          { id: 'f556', control: 'row' },
          { id: 'f557', control: 'toggle' },
          { id: 'f558', control: 'toggle' },
          { id: 'f559', control: 'row' },
          { id: 'f646', control: 'row' },
        ],
      },
      {
        head: 'hOutput',
        draw: 'rows',
        items: [
          { id: 'f561', control: 'row' },
          { id: 'f717', control: 'row' },
          { id: 'f718', control: 'row' },
          { id: 'f716', control: 'row' },
        ],
      },
    ],
  },
  23: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hNowPlaying',
        draw: 'rows',
        items: [
          { id: 'f642', control: 'toggle' },
          { id: 'f654', control: 'row' },
          { id: 'f655', control: 'row' },
          { id: 'f736', control: 'row' },
        ],
      },
      {
        head: 'hShow',
        draw: 'chips',
        items: [
          { id: 'f703', control: 'toggle' },
        ],
      },
    ],
  },
  24: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hEdit',
        draw: 'rows',
        items: [
          { id: 'xTrim', control: 'chip' },
          { id: 'xMerge', control: 'chip' },
          { id: 'xCompress', control: 'chip' },
          { id: 'xConvert', control: 'chip' },
          { id: 'xExtractAudio', control: 'chip' },
          { id: 'xChangeSpeed', control: 'chip' },
          { id: 'xWatermark', control: 'chip' },
        ],
      },
      {
        head: 'hCapture',
        draw: 'rows',
        items: [
          { id: 'xScreenshot', control: 'chip' },
          { id: 'xScreenRec', control: 'chip' },
          { id: 'xGif', control: 'chip' },
        ],
      },
      {
        head: 'hCast',
        draw: 'chips',
        items: [
          { id: 'xChromecast', control: 'chip' },
          { id: 'xMirroring', control: 'chip' },
        ],
      },
    ],
  },
  25: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hVideo',
        draw: 'rows',
        items: [
          { id: 'f608', control: 'row' },
          { id: 'f610', control: 'toggle' },
          { id: 'f738', control: 'row' },
          { id: 'f576', control: 'row' },
          { id: 'f578', control: 'row' },
          { id: 'f579', control: 'row' },
        ],
      },
      {
        head: 'hAudioBattery',
        draw: 'rows',
        items: [
          { id: 'f662', control: 'toggle' },
          { id: 'f699', control: 'toggle' },
        ],
      },
      {
        head: 'hRemotePrivacy',
        draw: 'rows',
        items: [
          { id: 'f701', control: 'row' },
          { id: 'f704', control: 'toggle' },
          { id: 'f687', control: 'toggle' },
        ],
      },
    ],
  },
  26: {
    tab: 'files',
    top: [{ id: 'f757', control: 'button' }, { id: 'f754', control: 'button' }],
    groups: [
      {
        head: 'hStorage',
        draw: 'chips',
        items: [
          { id: 'f745', control: 'chip' },
          { id: 'f746', control: 'chip' },
          { id: 'f747', control: 'chip' },
          { id: 'f748', control: 'chip' },
          { id: 'f926', control: 'toggle' },
          { id: 'f929', control: 'chip' },
          { id: 'f928', control: 'chip' },
        ],
      },
      {
        head: 'hQuickAccess',
        draw: 'chips',
        items: [
          { id: 'f750', control: 'chip' },
          { id: 'f751', control: 'chip' },
          { id: 'f752', control: 'chip' },
          { id: 'f753', control: 'chip' },
          { id: 'f940', control: 'chip' },
          { id: 'f942', control: 'chip' },
        ],
      },
      {
        head: 'hNavigate',
        draw: 'chips',
        items: [
          { id: 'f741', control: 'chip' },
          { id: 'f742', control: 'chip' },
          { id: 'f743', control: 'chip' },
          { id: 'f744', control: 'chip' },
          { id: 'f755', control: 'chip' },
          { id: 'f756', control: 'chip' },
          { id: 'f758', control: 'chip' },
          { id: 'f759', control: 'chip' },
          { id: 'f760', control: 'chip' },
        ],
      },
      {
        head: 'hSelectingFiles',
        draw: 'chips',
        items: [
          { id: 'f788', control: 'chip' },
          { id: 'f789', control: 'button' },
          { id: 'f790', control: 'button' },
          { id: 'f791', control: 'chip' },
          { id: 'f792', control: 'chip' },
        ],
      },
      {
        head: 'hPlusMenu',
        draw: 'chips',
        items: [
          { id: 'f786', control: 'button' },
          { id: 'f787', control: 'button' },
          { id: 'f805', control: 'button' },
          { id: 'f962', control: 'chip' },
        ],
      },
    ],
  },
  27: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hView',
        draw: 'rows',
        items: [
          { id: 'f761', control: 'row' },
          { id: 'f762', control: 'row' },
          { id: 'f763', control: 'row' },
          { id: 'f764', control: 'row' },
          { id: 'f769', control: 'row' },
          { id: 'f770', control: 'toggle' },
          { id: 'f771', control: 'row' },
          { id: 'f772', control: 'row' },
          { id: 'f773', control: 'row' },
        ],
      },
      {
        head: 'hSort',
        draw: 'rows',
        items: [
          { id: 'f765', control: 'row' },
          { id: 'f766', control: 'row' },
          { id: 'f767', control: 'toggle' },
          { id: 'f768', control: 'toggle' },
        ],
      },
      {
        head: 'hLook',
        draw: 'chips',
        items: [
          { id: 'f775', control: 'chip' },
          { id: 'f776', control: 'chip' },
          { id: 'f778', control: 'chip' },
          { id: 'f779', control: 'chip' },
          { id: 'f780', control: 'chip' },
          { id: 'f978', control: 'chip' },
        ],
      },
      {
        head: 'hBehaviour',
        draw: 'chips',
        items: [
          { id: 'f946', control: 'chip' },
          { id: 'f947', control: 'chip' },
          { id: 'f873', control: 'chip' },
          { id: 'f964', control: 'chip' },
          { id: 'f954', control: 'chip' },
          { id: 'f972', control: 'chip' },
          { id: 'f973', control: 'chip' },
          { id: 'f975', control: 'chip' },
        ],
      },
    ],
  },
  28: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hLock',
        draw: 'rows',
        items: [
          { id: 'f686', control: 'row' },
          { id: 'f459', control: 'row' },
          { id: 'f908', control: 'row' },
          { id: 'f910', control: 'row' },
          { id: 'f912', control: 'row' },
          { id: 'f913', control: 'row' },
          { id: 'f984', control: 'row' },
        ],
      },
    ],
  },
  29: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hVault',
        draw: 'rows',
        items: [
          { id: 'f909', control: 'row' },
          { id: 'f463', control: 'row' },
          { id: 'f460', control: 'toggle' },
          { id: 'f911', control: 'toggle' },
          { id: 'f915', control: 'row' },
          { id: 'f983', control: 'toggle' },
        ],
      },
    ],
  },
  30: {
    tab: 'settings',
    top: [],
    groups: [
      {
        head: 'hAppearance',
        draw: 'rows',
        items: [
          { id: 'xTheme', control: 'row' },
          { id: 'xLanguage', control: 'row' },
        ],
      },
      {
        head: 'hStartup',
        draw: 'rows',
        items: [
          { id: 'f233', control: 'row' },
          { id: 'f474', control: 'row' },
        ],
      },
      {
        head: 'hSecurity',
        draw: 'rows',
        items: [
          { id: 'xAppLock', control: 'row' },
          { id: 'xNotifications', control: 'row' },
        ],
      },
      {
        head: 'hData',
        draw: 'rows',
        items: [
          { id: 'xBackupRestore', control: 'row' },
        ],
      },
      {
        head: 'hReset',
        draw: 'rows',
        items: [
          { id: 'f241', control: 'row' },
          { id: 'f470', control: 'row' },
          { id: 'f950', control: 'row' },
        ],
      },
    ],
  },
  31: {
    tab: 'none',
    top: [],
    groups: [
      {
        head: 'hChooseYourMode',
        draw: 'rows',
        items: [
          { id: 'f516', control: 'toggle' },
          { id: 'f517', control: 'row' },
        ],
      },
    ],
  },
  32: {
    tab: 'none',
    top: [],
    groups: [
      {
        head: 'hAllowAccess',
        draw: 'rows',
        items: [
          { id: 'xStorageAccess', control: 'row' },
          { id: 'xNotifications', control: 'row' },
          { id: 'xBatteryExemption', control: 'row' },
          { id: 'xClipboardMonitor', control: 'row' },
          { id: 'xCamera', control: 'row' },
        ],
      },
    ],
  },
  33: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hChoose',
        draw: 'rows',
        items: [
          { id: 'f296', control: 'button' },
          { id: 'f297', control: 'row' },
          { id: 'f381', control: 'row' },
          { id: 'f370', control: 'row' },
        ],
      },
    ],
  },
  34: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hSearchBox',
        draw: 'rows',
        items: [
          { id: 'f24', control: 'row' },
          { id: 'xVoiceSearch', control: 'row' },
          { id: 'f65', control: 'row' },
        ],
      },
      {
        head: 'hShortcuts',
        draw: 'chips',
        items: [
          { id: 'f33', control: 'chip' },
          { id: 'f57', control: 'chip' },
        ],
      },
      {
        head: 'hSearchSettings',
        draw: 'rows',
        items: [
          { id: 'f61', control: 'toggle' },
          { id: 'f62', control: 'toggle' },
          { id: 'f63', control: 'row' },
          { id: 'f64', control: 'row' },
        ],
      },
    ],
  },
  35: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hThisTab',
        draw: 'rows',
        items: [
          { id: 'f5', control: 'toggle' },
          { id: 'f7', control: 'row' },
          { id: 'f8', control: 'toggle' },
          { id: 'f220', control: 'row' },
          { id: 'f16', control: 'button' },
        ],
      },
      {
        head: 'hClose',
        draw: 'rows',
        items: [
          { id: 'f9', control: 'button' },
          { id: 'f10', control: 'button' },
        ],
      },
      {
        head: 'hOpenLink',
        draw: 'rows',
        items: [
          { id: 'f51', control: 'row' },
          { id: 'f52', control: 'row' },
        ],
      },
      {
        head: 'hBackButton',
        draw: 'rows',
        items: [
          { id: 'f44', control: 'row' },
        ],
      },
    ],
  },
  36: {
    tab: 'browser',
    top: [{ id: 'f95', control: 'button' }],
    groups: [
      {
        head: 'hClear',
        draw: 'rows',
        items: [
          { id: 'f98', control: 'button' },
          { id: 'f99', control: 'toggle' },
          { id: 'f101', control: 'toggle' },
        ],
      },
      {
        head: 'hExport',
        draw: 'rows',
        items: [
          { id: 'f103', control: 'button' },
        ],
      },
    ],
  },
  37: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hFocus',
        draw: 'rows',
        items: [
          { id: 'f278', control: 'row' },
          { id: 'f276', control: 'row' },
          { id: 'f277', control: 'row' },
        ],
      },
      {
        head: 'hMedia',
        draw: 'rows',
        items: [
          { id: 'f187', control: 'toggle' },
          { id: 'f218', control: 'toggle' },
        ],
      },
    ],
  },
  38: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hDailyTools',
        draw: 'chips',
        items: [
          { id: 'f268', control: 'chip' },
          { id: 'f249', control: 'button' },
          { id: 'f252', control: 'button' },
          { id: 'f273', control: 'chip' },
          { id: 'f289', control: 'chip' },
        ],
      },
      {
        head: 'hMore',
        draw: 'chips',
        items: [
          { id: 'xQuickConverter', control: 'chip' },
          { id: 'xInstallWebApp', control: 'chip' },
          { id: 'xVoiceCommands', control: 'chip' },
          { id: 'xCopyTextFromImage', control: 'chip' },
        ],
      },
    ],
  },
  39: {
    tab: 'browser',
    top: [],
    groups: [
      {
        head: 'hText',
        draw: 'rows',
        items: [
          { id: 'f164', control: 'row' },
          { id: 'f170', control: 'row' },
          { id: 'f272', control: 'row' },
          { id: 'f271', control: 'row' },
          { id: 'f237', control: 'row' },
        ],
      },
      {
        head: 'hPage',
        draw: 'rows',
        items: [
          { id: 'f165', control: 'row' },
          { id: 'f169', control: 'row' },
        ],
      },
      {
        head: 'hScreenComfort',
        draw: 'rows',
        items: [
          { id: 'f163', control: 'toggle' },
          { id: 'f179', control: 'row' },
          { id: 'f180', control: 'toggle' },
          { id: 'f181', control: 'row' },
          { id: 'f245', control: 'row' },
        ],
      },
    ],
  },
  40: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hSelect',
        draw: 'rows',
        items: [
          { id: 'f368', control: 'row' },
          { id: 'f369', control: 'row' },
        ],
      },
      {
        head: 'hDownload',
        draw: 'rows',
        items: [
          { id: 'f488', control: 'row' },
          { id: 'f506', control: 'row' },
        ],
      },
    ],
  },
  41: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hRecord',
        draw: 'rows',
        items: [
          { id: 'f377', control: 'row' },
        ],
      },
      {
        head: 'hAfterDownload',
        draw: 'rows',
        items: [
          { id: 'f374', control: 'button' },
          { id: 'f375', control: 'row' },
          { id: 'xConvertTo', control: 'row' },
          { id: 'xCompress', control: 'row' },
        ],
      },
    ],
  },
  42: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hSortDownloads',
        draw: 'rows',
        items: [
          { id: 'f382', control: 'toggle' },
          { id: 'f383', control: 'row' },
          { id: 'f384', control: 'row' },
          { id: 'f379', control: 'row' },
          { id: 'f386', control: 'row' },
          { id: 'f396', control: 'row' },
          { id: 'f387', control: 'row' },
          { id: 'f494', control: 'row' },
        ],
      },
      {
        head: 'hAutoOrganizeFiles',
        draw: 'rows',
        items: [
          { id: 'f937', control: 'toggle' },
          { id: 'f938', control: 'row' },
          { id: 'f943', control: 'toggle' },
          { id: 'f944', control: 'toggle' },
        ],
      },
    ],
  },
  43: {
    tab: 'downloads',
    top: [{ id: 'f484', control: 'button' }],
    groups: [
      {
        head: 'hFind',
        draw: 'chips',
        items: [
          { id: 'f485', control: 'chip' },
          { id: 'f486', control: 'chip' },
          { id: 'f363', control: 'chip' },
          { id: 'f362', control: 'chip' },
        ],
      },
      {
        head: 'hRules',
        draw: 'rows',
        items: [
          { id: 'f505', control: 'row' },
        ],
      },
    ],
  },
  44: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hProxy',
        draw: 'rows',
        items: [
          { id: 'f441', control: 'row' },
          { id: 'f442', control: 'row' },
        ],
      },
      {
        head: 'hRequests',
        draw: 'rows',
        items: [
          { id: 'f443', control: 'row' },
          { id: 'f444', control: 'row' },
          { id: 'f301', control: 'row' },
          { id: 'f445', control: 'row' },
          { id: 'f447', control: 'row' },
        ],
      },
      {
        head: 'hRemote',
        draw: 'rows',
        items: [
          { id: 'f499', control: 'row' },
          { id: 'xMultiNetworkDownload', control: 'row' },
          { id: 'xRemoteControlWebUi', control: 'row' },
          { id: 'xExtensionBridge', control: 'row' },
          { id: 'xCli', control: 'row' },
        ],
      },
    ],
  },
  45: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hActions',
        draw: 'rows',
        items: [
          { id: 'f398', control: 'toggle' },
          { id: 'f407', control: 'button' },
          { id: 'f409', control: 'row' },
          { id: 'f413', control: 'row' },
          { id: 'f156', control: 'row' },
          { id: 'xShare', control: 'row' },
          { id: 'xSendToDevice', control: 'row' },
          { id: 'xSaveToCloud', control: 'row' },
        ],
      },
    ],
  },
  46: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hRetry',
        draw: 'rows',
        items: [
          { id: 'f332', control: 'button' },
          { id: 'f345', control: 'row' },
          { id: 'f349', control: 'row' },
          { id: 'xAutoResume', control: 'row' },
        ],
      },
      {
        head: 'hRepair',
        draw: 'rows',
        items: [
          { id: 'f412', control: 'button' },
        ],
      },
    ],
  },
  47: {
    tab: 'downloads',
    top: [],
    groups: [
      {
        head: 'hSound',
        draw: 'rows',
        items: [
          { id: 'f452', control: 'row' },
          { id: 'f453', control: 'toggle' },
          { id: 'f457', control: 'toggle' },
        ],
      },
      {
        head: 'hWidgets',
        draw: 'rows',
        items: [
          { id: 'f456', control: 'row' },
          { id: 'f660', control: 'row' },
          { id: 'xFloatingWidget', control: 'row' },
        ],
      },
    ],
  },
  48: {
    tab: 'player',
    top: [{ id: 'f617', control: 'button' }],
    groups: [
      {
        head: 'hPlaylist',
        draw: 'rows',
        items: [
          { id: 'f618', control: 'row' },
          { id: 'f629', control: 'row' },
          { id: 'f728', control: 'button' },
        ],
      },
      {
        head: 'hQueue',
        draw: 'rows',
        items: [
          { id: 'f619', control: 'row' },
          { id: 'f620', control: 'row' },
        ],
      },
      {
        head: 'hPlayOrder',
        draw: 'chips',
        items: [
          { id: 'f542', control: 'chip' },
          { id: 'f539', control: 'chip' },
          { id: 'f540', control: 'chip' },
        ],
      },
    ],
  },
  49: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hBrowseBy',
        draw: 'chips',
        items: [
          { id: 'f623', control: 'chip' },
          { id: 'f626', control: 'chip' },
          { id: 'f976', control: 'chip' },
        ],
      },
      {
        head: 'hFormats',
        draw: 'chips',
        items: [
          { id: 'f647', control: 'chip' },
          { id: 'f648', control: 'chip' },
          { id: 'f649', control: 'chip' },
        ],
      },
    ],
  },
  50: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hLyrics',
        draw: 'rows',
        items: [
          { id: 'f639', control: 'row' },
          { id: 'f640', control: 'row' },
        ],
      },
      {
        head: 'hTagsArt',
        draw: 'rows',
        items: [
          { id: 'f638', control: 'row' },
          { id: 'f637', control: 'row' },
        ],
      },
      {
        head: 'hVisual',
        draw: 'rows',
        items: [
          { id: 'f650', control: 'row' },
          { id: 'xVisualizer', control: 'row' },
        ],
      },
    ],
  },
  51: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hTimers',
        draw: 'rows',
        items: [
          { id: 'f644', control: 'row' },
          { id: 'xMusicAlarm', control: 'row' },
        ],
      },
      {
        head: 'hTools',
        draw: 'rows',
        items: [
          { id: 'f652', control: 'row' },
          { id: 'f653', control: 'button' },
        ],
      },
      {
        head: 'hHeadset',
        draw: 'rows',
        items: [
          { id: 'f661', control: 'row' },
          { id: 'f560', control: 'toggle' },
        ],
      },
    ],
  },
  52: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hOpen',
        draw: 'chips',
        items: [
          { id: 'f663', control: 'chip' },
          { id: 'f674', control: 'chip' },
          { id: 'f666', control: 'chip' },
          { id: 'xDlna', control: 'chip' },
        ],
      },
      {
        head: 'hQuality',
        draw: 'rows',
        items: [
          { id: 'f670', control: 'row' },
          { id: 'f669', control: 'row' },
          { id: 'f672', control: 'row' },
        ],
      },
    ],
  },
  53: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hEdit',
        draw: 'rows',
        items: [
          { id: 'f677', control: 'button' },
          { id: 'f682', control: 'button' },
        ],
      },
    ],
  },
  54: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hConvert',
        draw: 'rows',
        items: [
          { id: 'f680', control: 'button' },
          { id: 'f678', control: 'button' },
          { id: 'f684', control: 'row' },
          { id: 'f683', control: 'row' },
        ],
      },
    ],
  },
  55: {
    tab: 'player',
    top: [],
    groups: [
      {
        head: 'hCapture',
        draw: 'rows',
        items: [
          { id: 'f681', control: 'row' },
          { id: 'f676', control: 'button' },
          { id: 'f675', control: 'button' },
        ],
      },
    ],
  },
  56: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hInfo',
        draw: 'rows',
        items: [
          { id: 'f826', control: 'row' },
          { id: 'f833', control: 'button' },
          { id: 'f834', control: 'row' },
          { id: 'f835', control: 'row' },
          { id: 'f827', control: 'row' },
          { id: 'f828', control: 'row' },
          { id: 'f829', control: 'row' },
          { id: 'f831', control: 'row' },
        ],
      },
      {
        head: 'hActions',
        draw: 'chips',
        items: [
          { id: 'f785', control: 'button' },
          { id: 'f781', control: 'button' },
          { id: 'f782', control: 'button' },
          { id: 'f783', control: 'button' },
          { id: 'f793', control: 'button' },
          { id: 'f794', control: 'toggle' },
        ],
      },
      {
        head: 'hCopyProgress',
        draw: 'chips',
        items: [
          { id: 'f795', control: 'button' },
          { id: 'f796', control: 'button' },
          { id: 'f797', control: 'chip' },
          { id: 'f798', control: 'chip' },
          { id: 'f799', control: 'chip' },
        ],
      },
      {
        head: 'hNotesHistory',
        draw: 'rows',
        items: [
          { id: 'f939', control: 'row' },
          { id: 'f941', control: 'row' },
          { id: 'f977', control: 'row' },
          { id: 'f958', control: 'row' },
          { id: 'f959', control: 'row' },
          { id: 'f957', control: 'row' },
          { id: 'f968', control: 'toggle' },
        ],
      },
    ],
  },
  57: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hOpen',
        draw: 'rows',
        items: [
          { id: 'f841', control: 'row' },
          { id: 'f842', control: 'row' },
          { id: 'f837', control: 'button' },
          { id: 'f838', control: 'button' },
          { id: 'f839', control: 'row' },
          { id: 'f847', control: 'button' },
        ],
      },
      {
        head: 'hCreate',
        draw: 'rows',
        items: [
          { id: 'f836', control: 'button' },
          { id: 'f846', control: 'button' },
          { id: 'f843', control: 'button' },
          { id: 'f844', control: 'row' },
          { id: 'f840', control: 'row' },
          { id: 'f848', control: 'button' },
          { id: 'f965', control: 'row' },
          { id: 'f966', control: 'row' },
        ],
      },
      {
        head: 'hApk',
        draw: 'rows',
        items: [
          { id: 'f830', control: 'row' },
          { id: 'xInstallApk', control: 'row' },
          { id: 'xMalwareWarning', control: 'row' },
          { id: 'f157', control: 'toggle' },
        ],
      },
    ],
  },
  58: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hDelete',
        draw: 'rows',
        items: [
          { id: 'f784', control: 'button' },
          { id: 'f800', control: 'toggle' },
          { id: 'f802', control: 'row' },
          { id: 'f801', control: 'toggle' },
          { id: 'f804', control: 'row' },
        ],
      },
    ],
  },
  59: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hSearch',
        draw: 'chips',
        items: [
          { id: 'f807', control: 'chip' },
          { id: 'f808', control: 'toggle' },
          { id: 'f809', control: 'chip' },
          { id: 'f810', control: 'chip' },
          { id: 'f811', control: 'chip' },
          { id: 'f812', control: 'chip' },
          { id: 'f813', control: 'chip' },
          { id: 'f814', control: 'chip' },
          { id: 'f815', control: 'chip' },
          { id: 'f816', control: 'button' },
          { id: 'f817', control: 'chip' },
          { id: 'f818', control: 'toggle' },
          { id: 'f825', control: 'chip' },
        ],
      },
      {
        head: 'hFind',
        draw: 'chips',
        items: [
          { id: 'f819', control: 'button' },
          { id: 'f820', control: 'button' },
          { id: 'f821', control: 'chip' },
          { id: 'f822', control: 'chip' },
          { id: 'f823', control: 'chip' },
          { id: 'f824', control: 'chip' },
          { id: 'f971', control: 'button' },
          { id: 'f955', control: 'chip' },
        ],
      },
      {
        head: 'hClean',
        draw: 'chips',
        items: [
          { id: 'f856', control: 'chip' },
          { id: 'f858', control: 'button' },
          { id: 'f859', control: 'button' },
          { id: 'f863', control: 'toggle' },
          { id: 'f981', control: 'chip' },
          { id: 'f855', control: 'toggle' },
        ],
      },
      {
        head: 'hCardCheck',
        draw: 'chips',
        items: [
          { id: 'f969', control: 'chip' },
          { id: 'f970', control: 'chip' },
        ],
      },
    ],
  },
  60: {
    tab: 'files',
    top: [],
    groups: [
      {
        head: 'hViewers',
        draw: 'chips',
        items: [
          { id: 'f864', control: 'chip' },
          { id: 'f865', control: 'chip' },
          { id: 'f866', control: 'chip' },
          { id: 'f867', control: 'chip' },
          { id: 'f868', control: 'chip' },
          { id: 'f869', control: 'chip' },
          { id: 'f870', control: 'chip' },
          { id: 'f967', control: 'chip' },
          { id: 'f960', control: 'chip' },
        ],
      },
      {
        head: 'hEditScan',
        draw: 'chips',
        items: [
          { id: 'f874', control: 'chip' },
          { id: 'f875', control: 'chip' },
          { id: 'f876', control: 'chip' },
          { id: 'f877', control: 'chip' },
          { id: 'f880', control: 'button' },
        ],
      },
      {
        head: 'hPdf',
        draw: 'rows',
        items: [
          { id: 'f264', control: 'row' },
          { id: 'f265', control: 'row' },
        ],
      },
    ],
  },
  61: {
    tab: 'settings',
    top: [],
    groups: [
      {
        head: 'hProfiles',
        draw: 'rows',
        items: [
          { id: 'f206', control: 'row' },
          { id: 'f207', control: 'row' },
          { id: 'f208', control: 'toggle' },
          { id: 'f982', control: 'toggle' },
        ],
      },
    ],
  },
  62: {
    tab: 'settings',
    top: [],
    groups: [
      {
        head: 'hBackup',
        draw: 'rows',
        items: [
          { id: 'f930', control: 'button' },
          { id: 'f931', control: 'toggle' },
          { id: 'f932', control: 'button' },
          { id: 'f933', control: 'row' },
          { id: 'f934', control: 'button' },
          { id: 'f936', control: 'row' },
          { id: 'f471', control: 'row' },
          { id: 'f462', control: 'button' },
          { id: 'f209', control: 'button' },
          { id: 'f210', control: 'button' },
          { id: 'f700', control: 'button' },
        ],
      },
      {
        head: 'hQueue',
        draw: 'rows',
        items: [
          { id: 'f502', control: 'button' },
          { id: 'f503', control: 'button' },
        ],
      },
      {
        head: 'hSync',
        draw: 'rows',
        items: [
          { id: 'f956', control: 'row' },
          { id: 'xCrossDeviceSync', control: 'row' },
          { id: 'xAutoUpload', control: 'row' },
        ],
      },
      {
        head: 'hSendTransfer',
        draw: 'chips',
        items: [
          { id: 'f883', control: 'chip' },
          { id: 'f884', control: 'chip' },
          { id: 'f885', control: 'chip' },
          { id: 'f886', control: 'chip' },
          { id: 'f887', control: 'chip' },
          { id: 'f888', control: 'chip' },
          { id: 'f889', control: 'chip' },
          { id: 'f890', control: 'chip' },
          { id: 'f892', control: 'chip' },
          { id: 'f893', control: 'button' },
          { id: 'f894', control: 'chip' },
        ],
      },
    ],
  },
  63: {
    tab: 'settings',
    top: [],
    groups: [
      {
        head: 'hLanguage',
        draw: 'rows',
        items: [
          { id: 'xLanguageList', control: 'row' },
          { id: 'f263', control: 'row' },
          { id: 'f493', control: 'row' },
          { id: 'xRtlLayout', control: 'row' },
        ],
      },
    ],
  },
  64: {
    tab: 'settings',
    top: [],
    groups: [
      {
        head: 'hApp',
        draw: 'rows',
        items: [
          { id: 'xAppLock', control: 'row' },
          { id: 'xLockAfter', control: 'row' },
          { id: 'xChangePin', control: 'row' },
        ],
      },
      {
        head: 'hScreen',
        draw: 'rows',
        items: [
          { id: 'f916', control: 'toggle' },
          { id: 'f689', control: 'toggle' },
        ],
      },
      {
        head: 'hKidsParental',
        draw: 'rows',
        items: [
          { id: 'f688', control: 'row' },
          { id: 'f690', control: 'row' },
          { id: 'f712', control: 'row' },
          { id: 'f730', control: 'row' },
        ],
      },
    ],
  },
  65: {
    tab: 'settings',
    top: [],
    groups: [
      {
        head: 'hHelp',
        draw: 'rows',
        items: [
          { id: 'xHelpTips', control: 'row' },
          { id: 'xSendFeedback', control: 'row' },
          { id: 'xPrivacyPolicy', control: 'row' },
        ],
      },
      {
        head: 'hShortcuts',
        draw: 'rows',
        items: [
          { id: 'f246', control: 'row' },
          { id: 'f702', control: 'row' },
          { id: 'f963', control: 'row' },
        ],
      },
      {
        head: 'hInfo',
        draw: 'rows',
        items: [
          { id: 'f504', control: 'row' },
          { id: 'f518', control: 'row' },
        ],
      },
    ],
  },
} as const;
