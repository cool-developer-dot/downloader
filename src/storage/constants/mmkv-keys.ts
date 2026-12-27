export const MMKV_INSTANCE_ID = 'vidorax';

export const mmkvKeys = {
  themeMode: 'vidorax.mmkv.theme.mode',
  language: 'vidorax.mmkv.language',
  wifiOnly: 'vidorax.mmkv.preferences.wifiOnly',
  autoResume: 'vidorax.mmkv.preferences.autoResume',
  notifications: 'vidorax.mmkv.preferences.notifications',
  downloadDirectory: 'vidorax.mmkv.preferences.downloadDirectory',
  maxConcurrentDownloads: 'vidorax.mmkv.preferences.maxConcurrentDownloads',
  /** Versioned envelope for Week 7 download settings (additive). */
  downloadSettings: 'vidorax.mmkv.preferences.downloadSettings.v1',
  /** Bounded terminal notification dedupe map (local only). */
  downloadNotificationEvents: 'vidorax.mmkv.downloads.notificationEvents.v1',
  /** Library grid/list preference (local only). */
  libraryViewMode: 'vidorax.mmkv.library.viewMode.v1',
  /** Player timeline's right label: total length or time left (local only). */
  playerDurationLabelMode: 'vidorax.mmkv.player.durationLabelMode.v1',
  /** P1 #527: the Player's seek interval in seconds (5, 10, 15, 20, 30 or 60; local only). */
  playerSeekStepSeconds: 'vidorax.mmkv.player.seekStepSeconds.v1',
  /** P2 #564–#566: the fit chosen per video, `[mediaId, fit][]`, last 500, oldest first (local only). */
  playerVideoFits: 'vidorax.mmkv.player.videoFits.v1',
  /** P2 #576: full screen lets the picture fill the camera cutout (true) or keeps it clear (false, the default). */
  playerFillCutout: 'vidorax.mmkv.player.fillCutout.v1',
  /** P2 #721: the info overlay (codec, size, frame rate, bit rate, speed) is on. */
  playerInfoOverlay: 'vidorax.mmkv.player.infoOverlay.v1',
  /** P3: per video, `[mediaId, record][]` (chosen subtitle track, subtitle files, sync offset), last 300 (local only). */
  playerSubtitles: 'vidorax.mmkv.player.subtitles.v1',
  /** P3 #590: look for subtitle files named like the video next to it (default on). */
  playerSubtitleAutoDetect: 'vidorax.mmkv.player.subtitleAutoDetect.v1',
  /** P4 #592–#596, #599: the subtitle style (size, colour, font, edge, position, second subtitle's place), app-wide. */
  playerSubtitleStyle: 'vidorax.mmkv.player.subtitleStyle.v1',
  /** P5 #535: what a finished video does — 'stop' (the default, as before P5), 'repeatOne' (#539), 'repeatAll' (#540). */
  playerEndOfPlayback: 'vidorax.mmkv.player.endOfPlayback.v1',
  /** P5 #722: saved A-B loops per video, `[mediaId, loops][]`, last 300 videos, oldest first (local only). */
  playerSavedLoops: 'vidorax.mmkv.player.savedLoops.v1',
  /** P6 #619: the play queue (ids, the order before Shuffle, the video playing), so it survives a restart. */
  playerQueue: 'vidorax.mmkv.player.queue.v1',
  /** P6 #534: Auto Play Next (default off). */
  playerAutoPlayNext: 'vidorax.mmkv.player.autoPlayNext.v1',
  /** Design 25 "Resume playback": a video opens where it was left (on by default). */
  playerResumePlayback: 'vidorax.mmkv.player.resumePlayback.v1',
  /** Design 25 "Default orientation": the orientation each video opens in. */
  playerDefaultOrientation: 'vidorax.mmkv.player.defaultOrientation.v1',
  /** P6 #733: the Next Episode Prompt (default on; shows only when the next episode is about to play). */
  playerNextEpisodePrompt: 'vidorax.mmkv.player.nextEpisodePrompt.v1',
  firstLaunch: 'vidorax.mmkv.flags.firstLaunch',
  onboardingComplete: 'vidorax.mmkv.flags.onboardingComplete',
  analyticsEnabled: 'vidorax.mmkv.flags.analyticsEnabled',
  hasSeenBrowserTip: 'vidorax.mmkv.flags.hasSeenBrowserTip',
  browserSession: 'vidorax.mmkv.browser.session',
  /** Phase 3B — open browser tabs metadata (local only). */
  browserTabs: 'vidorax.mmkv.browser.tabs.v1',
  /** B2 #288: the last 10 closed tab groups (per browser profile). */
  browserClosedGroups: 'vidorax.mmkv.browser.closedGroups.v1',
  /** B1 — the last 10 closed tabs (URL, title, position, pinned), for Reopen closed tab and Undo (local only). */
  browserClosedTabs: 'vidorax.mmkv.browser.closedTabs.v1',
  /** #44 — the earlier pages of each open or reopenable tab (address, title), for Back after a restart (local only). */
  browserTabTrails: 'vidorax.mmkv.browser.tabTrails.v1',
  /** B20 — the browser profiles (id, name, colour) and which one is in use; see src/storage/profile. */
  browserProfiles: 'vidorax.mmkv.browser.profiles.v1',
  browserProfileActive: 'vidorax.mmkv.browser.profiles.active.v1',
  /** B20 — the profile guest mode returns to, and guest data still to wipe (the app closed during guest mode). */
  browserProfileGuestReturn: 'vidorax.mmkv.browser.profiles.guestReturn.v1',
  browserProfileGuestCleanup: 'vidorax.mmkv.browser.profiles.guestCleanup.v1',
  /** B20 — WebView profiles of deleted profiles (and ended guest sessions) not removed yet (a WebView still used them). */
  browserProfilePendingDeletes: 'vidorax.mmkv.browser.profiles.pendingDeletes.v2',
  /** B20 — the current guest session's WebView profile suffix: every guest session starts with a new, empty one. */
  browserProfileGuestSession: 'vidorax.mmkv.browser.profiles.guestSession.v1',
  /** B20 — each profile's browser settings while another profile is in use (`@<id>`). */
  browserProfileSettings: 'vidorax.mmkv.browser.profiles.settings.v1',
  browserDesktopMode: 'vidorax.mmkv.browser.desktopMode',
  /** True when the user explicitly toggled Desktop Site (overrides platform recommendation). */
  browserDesktopModeUserExplicit: 'vidorax.mmkv.browser.desktopModeUserExplicit',
  /** One-time Phase 1A catalog seed from engine + store metadata. */
  catalogSeededV1: 'vidorax.mmkv.flags.catalogSeeded.v1',
  /** One-time playback key migration onto the local namespace. */
  playbackMigratedLocalV1: 'vidorax.mmkv.flags.playbackMigratedLocal.v1',
  /** One-time SecureStore cleanup of obsolete auth/session keys. */
  authSecretsClearedV1: 'vidorax.mmkv.flags.authSecretsCleared.v1',
  /** Google Play in-app review: successful-download count and last request time (local only). */
  inAppReview: 'vidorax.mmkv.review.inApp.v1',
  /** One-time move of legacy page/v1 favorites onto library items' own favorites. */
  favoritesPerItemMigratedV1: 'vidorax.mmkv.flags.favoritesPerItemMigrated.v1',
  /** P8 #586 / #587: the Player's gesture settings (master switch, one switch per gesture, sensitivity), app-wide. */
  playerGestures: 'vidorax.mmkv.player.gestures.v1',
  /** P8 #692: the Player's customized controls, `{ [group]: { order, hidden } }`, app-wide. */
  playerControlsLayout: 'vidorax.mmkv.player.controlsLayout.v1',
  /** P9 #687: Disable History — while true nothing is added to watch history, Continue watching or play counts. */
  playerDisableHistory: 'vidorax.mmkv.player.disableHistory.v1',
  /** P9 #628: library folders hidden from the Library (folder ids; `unfiled` for videos in no folder). */
  libraryExcludedFolders: 'vidorax.mmkv.library.excludedFolders.v1',
  /** P11 #689: Block screenshots and screen recording inside Private (default off). */
  privacyBlockScreenCapture: 'vidorax.mmkv.privacy.blockScreenCapture.v1',
  /** Faran's P14 #670: the stream quality cap (`auto`, `saver`, `720`, `1080`), app-wide. */
  playerStreamQuality: 'vidorax.mmkv.player.streamQuality.v1',
  /** Faran's P15: headphones, headset buttons, volume and remote keys, showing over the lock screen (app-wide). */
  playerHeadsetKeys: 'vidorax.mmkv.player.headsetKeys.v1',
  /** Placement guide, Player: screen on, picture colours, blue light, one-hand, intro, fade, buffer… (app-wide). */
  playerExtras: 'vidorax.mmkv.player.extras.v1',
  /** Placement guide #727: the user's note on a video. */
  playerVideoNotes: 'vidorax.mmkv.player.videoNotes.v1',
  /** Placement guide, screen 51: the music alarm's time and song. */
  playerMusicAlarm: 'vidorax.mmkv.player.musicAlarm.v1',
  /** Placement guide #639 / #640: lyrics the user added to a song (plain or .lrc). */
  playerLyrics: 'vidorax.mmkv.player.lyrics.v1',
  /** Faran's P16: pitch correction, remembering each video's speed, the speed button's one-tap shortcut (app-wide). */
  playerSpeedSettings: 'vidorax.mmkv.player.speedSettings.v1',
  /** Faran's P16 #736: each video's (or book's) own speed, `{ [mediaId]: { rate, at } }`, the most recent 300. */
  playerSpeedPerVideo: 'vidorax.mmkv.player.speedPerVideo.v1',
  /** Faran's P17 #554: each video's own audio delay in ms, `{ [mediaId]: { ms, at } }`, the most recent 300. */
  playerAudioDelayPerVideo: 'vidorax.mmkv.player.audioDelayPerVideo.v1',
  /** Faran's P18 #730: the daily watching limit and today's count, `{ dailyMinutes, usedSeconds, day }`. */
  playerDailyLimit: 'vidorax.mmkv.player.dailyLimit.v1',
  /** Faran's P19: the equalizer, its presets (built-in and the user's), the effects, mono, balance (app-wide). */
  playerAudioEffects: 'vidorax.mmkv.player.audioEffects.v1',
  /** Faran's F13: the recycle bin, `{ settings: { enabled, keepDays }, entries: { [id]: BinEntry } }`. */
  filesBin: 'vidorax.files.bin.v1',
  /** Faran's F14: the low space alert, `{ enabled, thresholdBytes, lastAlertDay }`. */
  filesLowSpace: 'vidorax.files.lowSpace.v1',
  /** Faran's F15: the folders added through Android's folder picker, `{ folders: [{ treeUri, label, addedAt }] }`. */
  filesAddedFolders: 'vidorax.files.addedFolders.v1',
  // ── Files (Hamza's F1–F11) ──
  // F2 · File manager settings (design 27)
  /** Files F2: how the Files lists look (view, thumbnails, sort, folders first, extensions) and Confirm before delete. */
  filesViewSettings: 'vidorax.files.viewSettings.v1',
  // F10 · Private folder & Security (designs 28, 29, 64)
  /** Files F10 #910: the folders locked with Folder lock (ids); opening one asks for the App Lock PIN. */
  filesLockedFolders: 'vidorax.files.lockedFolders.v1',
  /** Files F10 #916: Block screenshots for the whole app (Security page; default off). Private keeps its own switch. */
  privacyBlockScreenshotsApp: 'vidorax.mmkv.privacy.blockScreenshotsApp.v1',
  // F7 · Organize (the ⋮ of design 45)
  /** Files F7 #911: the ids of hidden files (they leave Files, the Player tab, Downloads and search). */
  filesHidden: 'vidorax.files.hidden.v1',
  /** Files F7 #977: each tag's colour (`{ [tag]: swatch }`). */
  filesTagColors: 'vidorax.files.tagColors.v1',
  /** Files F7 #778: each folder's icon colour (`{ [folderId]: swatch }`); Faran's folders.ts is never touched. */
  filesFolderColors: 'vidorax.files.folderColors.v1',
  /** Files F7 #954: each folder's own order (`{ [folderId]: { enabled, ids } }`). */
  filesCustomOrder: 'vidorax.files.customOrder.v1',
  // F8 · Recycle bin & Undo (design 58)
  // F9 · Storage & cleaning (design 59)
  // F11 · Backup & reset (design 62)
  /** Files F11: this phone's last backup (when, its size, the folder it went to); device-only, never itself backed up. */
  filesLastBackup: 'vidorax.files.lastBackup.v1',
  /**
   * Files F10/F11: the Security page's stored settings (`{ blockScreenshots }`), backed up through F17. Before it, Block
   * screenshots was only `privacyBlockScreenshotsApp` (still written, and read once to move a phone's setting over).
   */
  filesSecuritySettings: 'vidorax.files.securitySettings.v1',
  // Placement guide, screens 26–29 and 56–60
  /** The files made in VidoraX itself (copies, archives, unpacked and edited files), kept in `my-files/`. */
  filesLocal: 'vidorax.files.local.v1',
  /** The last listing of the files the browser saved to Android's Downloads. */
  filesSystemDownloads: 'vidorax.files.systemDownloads.v1',
  /** Artist, album and genre of the songs the browser downloaded: each is read through a copy, so only once. */
  musicTagsRead: 'vidorax.player.musicTagsRead.v1',
  /** What was copied, moved, deleted… (#957) and when each file was opened (#958). */
  filesHistory: 'vidorax.files.history.v1',
  /** The Files screens' other choices: home folder, folder tabs, per-folder view, columns, archives, searches… */
  filesExtras: 'vidorax.files.extras.v1',
  /** Guide #688 / #690: Kids mode, its folder and the parental PIN's hash. Never in a backup. */
  kidsMode: 'vidorax.kidsMode.v1',
  /** Guide #931 / #933: the backup's weekly and changes-only choices, and what the last backup held. */
  backupPlan: 'vidorax.backupPlan.v1',
  /** When ads were shown and how long they are off (`ads/ad-policy.ts`). Never in a backup. */
  ads: 'vidorax.ads.v1',
} as const;

export type MmkvKey = (typeof mmkvKeys)[keyof typeof mmkvKeys];
