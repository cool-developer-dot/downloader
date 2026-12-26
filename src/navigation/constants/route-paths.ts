/**
 * Every path the app navigates to. The Browser and Downloads modules are nested stacks inside their tabs (the
 * design keeps the bottom bar on every one of their screens), so their screens live under `/browser/…` and
 * `/downloads/…`. `/downloads/:id` and `/downloads` are unchanged: notifications deep-link to them.
 */
export const routePaths = {
  /**
   * Legacy Home path (`/`). Phase 1 redirects this to Browser.
   * Prefer `routePaths.browser` for new navigation.
   */
  home: '/',
  splash: '/splash',
  onboarding: '/onboarding',
  /** Default landing tab after splash / onboarding / App Lock. */
  browser: '/browser',
  downloads: '/downloads',
  downloadQueue: '/downloads/queue',
  player: '/player',
  library: '/library',
  files: '/files',
  settings: '/settings',
  /** The "Paste link" app shortcut (`vidorax://paste-link`). */
  pasteLink: '/paste-link',

  // ── Browser module (design screens 2–9, 34–39) ────────────────────────────────────────────────────────────────
  /** Design 2: the tabs screen (groups, incognito, sleeping, group history). */
  browserTabs: '/browser/tabs',
  /** Design 3: the page tools of the page in front. */
  browserPageTools: '/browser/page-tools',
  /** Design 4 (B9 bookmark manager). */
  bookmarks: '/browser/bookmarks',
  /** Design 36: browsing history. */
  history: '/browser/history',
  /** Design 5: privacy & security. */
  browserPrivacy: '/browser/privacy',
  /** Design 6: incognito. */
  browserIncognito: '/browser/incognito',
  /** Design 7: passwords & autofill. */
  browserPasswords: '/browser/passwords',
  /** Design 8: developer tools. */
  browserDeveloper: '/browser/developer',
  /** Design 9: browser settings. */
  browserSettings: '/browser/settings',
  /** Design 34: search. */
  browserSearch: '/browser/search',
  /** Design 35: a tab's options (`?tabId=`). */
  browserTabOptions: '/browser/tab-options',
  /** Design 37: focus & site blocker. */
  browserFocus: '/browser/focus',
  /** Design 38: utilities. */
  browserUtilities: '/browser/utilities',
  /** Design 39: display & Urdu. */
  browserDisplay: '/browser/display',
  /** B22 #252: the user's notes (per browser profile). */
  notes: '/browser/notes',
  /** B23 #261: every highlight (per browser profile). */
  highlights: '/browser/highlights',
  /** B17 #178: pages saved for reading offline (per browser profile). */
  savedPages: '/browser/saved-pages',

  // ── Downloads module (design screens 10–17, 33, 40–47) ─────────────────────────────────────────────────────────
  /** Design 11: add download (link, batch, torrent / magnet, playlist). */
  downloadsAdd: '/downloads/add',
  /** Batch Add (#292): several links at once, also opened by the Page Link Grabber (#484). */
  batchAdd: '/downloads/batch-add',
  /** Design 13: queues & schedule. */
  downloadsQueues: '/downloads/queues',
  /** Design 14: torrent. */
  downloadsTorrent: '/downloads/torrent',
  /** Design 15: statistics. */
  downloadsStatistics: '/downloads/statistics',
  /** Design 16: download settings. */
  downloadSettings: '/downloads/settings',
  /** Design 17: alerts & sync. */
  downloadsAlerts: '/downloads/alerts',
  /** Design 40: playlist download. */
  downloadsPlaylist: '/downloads/playlist',
  /** Design 41: live & convert. */
  downloadsLiveConvert: '/downloads/live-convert',
  /** Design 42: auto organize. */
  downloadsOrganize: '/downloads/organize',
  /** Design 43: link grabber. */
  downloadsLinkGrabber: '/downloads/link-grabber',
  /** Design 44: network & remote. */
  downloadsNetwork: '/downloads/network',
  /** Design 45: file actions (`?id=`). */
  downloadsFileActions: '/downloads/file-actions',
  /** Design 46: failed · retry. */
  downloadsFailed: '/downloads/failed',
  /** Design 47: notifications & widgets. */
  downloadsNotifications: '/downloads/notifications',
  /** Download history (H13). */
  downloadHistory: '/downloads/history',
  favorites: '/downloads/favorites',

  // ── Player module (guide screens 18, 20–25, 48–55; 19 is the Player itself, `playerPath`) ─────────────────────────
  /** Guide 20: gestures. */
  playerGestures: '/library/gestures',
  /** Guide 21: subtitles. */
  playerSubtitles: '/library/subtitles',
  /** Guide 22: audio & equalizer. */
  playerAudio: '/library/audio',
  /** Guide 23: music. */
  playerMusic: '/library/music',
  /** Guide 24: video tools. */
  playerVideoTools: '/library/video-tools',
  /** Guide 25: Player settings (also Settings → Player). */
  playerSettings: '/library/settings',
  /** Guide 48, P7 #617 / #618: the user's playlists of local videos (Playlist Download is `downloadsPlaylist`). */
  playlists: '/library/playlists',
  /** Guide 49: music library. */
  playerMusicLibrary: '/library/music-library',
  /** Guide 50: lyrics & tags. */
  playerLyricsTags: '/library/lyrics-tags',
  /** Guide 51: sleep & alarm. */
  playerSleepAlarm: '/library/sleep-alarm',
  /** Guide 52, P14 #663: play a typed or pasted video link without downloading it. */
  networkStream: '/library/network-stream',
  /** Guide 53: trim editor (`?id=`; without one it asks which video). Other tabs open `/edit-trim`, which stays over them. */
  playerTrim: '/library/trim',
  /** Guide 54: converter. */
  playerConverter: '/library/converter',
  /** Guide 55: recorder & GIF. */
  playerRecorder: '/library/recorder',

  // ── App-level stack (outside the tabs) ─────────────────────────────────────────────────────────────────────────
  appLockSetup: '/app-lock-setup',
  appLockDisable: '/app-lock-disable',
  appLockChangePin: '/app-lock-change-pin',
  appLockRotateRecovery: '/app-lock-rotate-recovery',
  storage: '/files/storage',
  private: '/private',
  dataUsage: '/data-usage',
  /** Guide #688: Kids mode, over everything else until the parental PIN. */
  kids: '/kids',

  // ── Settings module (guide screens 61–65) ───────────────────────────────────────────────────────────────────────
  /** Guide 61: profiles and guest mode. */
  profiles: '/settings/profiles',
  /** Guide 63: language. */
  language: '/settings/language',
  /** Guide 65: about & help, and the pages it opens. */
  about: '/settings/about',
  support: '/settings/support',
  reportProblem: '/settings/report-problem',
  privacy: '/settings/privacy',
  terms: '/settings/terms',
  /** Playback / watch history (distinct from browser history). */
  watchHistory: '/watch-history',
  /** B17 #264: the in-app PDF viewer (?path=<cache file>&title=). */
  pdfViewer: '/pdf-viewer',
  /** Videos already on the device, played in VidoraX. */
  deviceVideos: '/device-videos',
  /** F15: the folders picked in Android's folder picker (design 27 "Folders VidoraX can open"; `?only=sd` = SD card). */
  addedFolders: '/files/added-folders',
  /** F15: inside one picked folder (`?tree=&doc=&name=`). */
  addedFolder: '/files/added-folder',

  // ── Files (Hamza's F1–F11): the Files tab's own screens are `filesTypePath` / `filesFolderPath` below ──
  // F2 · File manager settings (design 27)
  /** Files F2: File manager settings (Settings → File manager, and the ⚙ of every Files screen but the tab). */
  filesSettings: '/files/settings',
  // F3 · File details and checksum: `fileDetailsPath` / `fileChecksumPath` below
  // F5 · Batch rename
  /** Files F5 #793: rename the selected files at once (`?ids=` the files, comma-separated). */
  filesBatchRename: '/files/batch-rename',
  // F6 · Search
  /** Files F6: search VidoraX's files (the Files tab's 🔍). */
  filesSearch: '/files/search',
  // F7 · Organize
  /** Files F7 #750: the favourite files (the Files tab's "Favorites · {n}" row). */
  filesFavorites: '/files/favorites',
  // Placement guide, screens 28, 29, 57 and 60, and what they open
  filesLock: '/files/lock',
  filesArchives: '/files/archives',
  filesViewers: '/files/viewers',
  filesTwoFolders: '/files/two-folders',
  filesLog: '/files/log',
  // F10 · Security (design 64)
  /** Files F10: the Security page (Settings → Privacy → Security, and the ⚙ of Private's PIN pad). */
  security: '/settings/security',
  // F8 · Recycle bin (design 58)
  /** Files F8: the Recycle bin (the Files tab's "Recycle bin · {n}" row, once F13's bin is live). */
  filesRecycleBin: '/files/recycle-bin',
  // F9 · Storage & cleaning (design 59)
  /** Files F9: F14's duplicate groups, each keeping one copy (Storage → Duplicates, once F14 is live). */
  filesDuplicates: '/files/duplicates',
  /** Files F9 #856: clear downloads by rule, after a preview (Storage → Clean downloads). */
  filesCleanDownloads: '/files/clean-downloads',
  // F11 · Backup & reset (design 62)
  /** Files F11: the Backup page (Settings → Backup & reset). */
  backup: '/settings/backup',
} as const;

export type RoutePath = (typeof routePaths)[keyof typeof routePaths];

/** Downloads-stack path for a single download details screen. */
export function downloadDetailsPath(id: string, options?: { from?: 'browser' }): `/downloads/${string}` {
  const path = `/downloads/${encodeURIComponent(id)}` as const;
  // Opened from the Browser start page (Recent → Details): Back returns to the Browser, not the Downloads list.
  return options?.from === 'browser' ? `${path}?from=browser` : path;
}

/** App-stack route for internal Player handoff. */
export type PlayerRoute = `/player/${string}`;

/** App-stack path for internal Player handoff. */
export function playerPath(id: string): PlayerRoute {
  return `/player/${encodeURIComponent(id)}`;
}

/** P7 #618: one playlist, inside the Player tab. */
export function playlistPath(id: string): `/library/playlists/${string}` {
  return `/library/playlists/${encodeURIComponent(id)}`;
}

/** Files F1 #753: the files of one type (`video`, `audio`, `image`, `doc`, `archive`, `apk`). */
export function filesTypePath(type: string): `/files/type/${string}` {
  return `/files/type/${encodeURIComponent(type)}`;
}

/** Files F1 #741–#743: one VidoraX folder (the folder screen walks up and down by changing its id). */
export function filesFolderPath(id: string): `/files/folder/${string}` {
  return `/files/folder/${encodeURIComponent(id)}`;
}

// ── Files F3–F7 route helpers, one block per package ──
// F3 · File details and checksum
/** Files F3 · design 56: one file's details. */
export function fileDetailsPath(id: string): `/files/details/${string}` {
  return `/files/details/${encodeURIComponent(id)}`;
}
/** A file in VidoraX's own viewer (`as`: a viewer, or `picture` for the picture editor); by its type when left out. */
export function fileViewPath(id: string, as?: 'image' | 'text' | 'code' | 'epub' | 'hex' | 'picture'): `/files/view/${string}` {
  return `/files/view/${encodeURIComponent(id)}${as ? `?as=${as}` : ''}`;
}
/** Files F3 #827: one file's SHA-256, and a check against a pasted one. */
export function fileChecksumPath(id: string): `/files/checksum/${string}` {
  return `/files/checksum/${encodeURIComponent(id)}`;
}
// F5 · Batch rename
// F6 · Search
// F7 · Organize
// F8 · Recycle bin
// F9 · Storage & cleaning
/** Files F9: a type's list, biggest file first (Storage's rows). */
export function filesTypeBySizePath(type: string): string {
  return `${filesTypePath(type)}?sort=size`;
}
/** Files F9: the search with filters set (Storage's rows and FILTERS chips). */
export function filesSearchWithPath(options: { types?: readonly string[]; minMb?: number; oldMonths?: number; sort?: string }): string {
  const query: string[] = [];
  if (options.types && options.types.length > 0) query.push(`types=${encodeURIComponent(options.types.join(','))}`);
  if (options.minMb) query.push(`minMb=${options.minMb}`);
  if (options.oldMonths) query.push(`old=${options.oldMonths}`);
  if (options.sort) query.push(`sort=${encodeURIComponent(options.sort)}`);
  return query.length > 0 ? `${routePaths.filesSearch}?${query.join('&')}` : routePaths.filesSearch;
}
// F11 · Backup & reset
