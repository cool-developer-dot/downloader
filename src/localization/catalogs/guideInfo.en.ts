/** What the guide's rows without a setting say when tapped (`useGuideInfo`), by feature. */
export const guideInfoEn = {
  phishing:
    'Always on. Android Safe Browsing checks every page before it opens, and VidoraX marks look-alike addresses in the address bar.',
  phishingValue: 'Always on',
  proxy:
    'VidoraX uses your phone’s connection. A VPN app you turn on covers VidoraX too, and DNS follows Android’s Private DNS setting (Android Settings → Network).',
  certificate: 'Open a website first. Then this shows who its certificate belongs to, who issued it and until when it is valid.',
  alwaysOn: 'Always on',
  incognitoNotice: 'A download you start in incognito stays in Downloads after you close incognito. VidoraX tells you so when it starts.',
  incognitoTheme: 'Incognito tabs always use dark colors, so you can tell them from your normal tabs. This can’t be turned off.',
  incognitoThemeValue: 'Dark',
  phoneManager:
    'VidoraX does not store the passwords of pages. Your phone’s password manager (for example Google Password Manager) fills, checks and saves sign-ins on pages you open in VidoraX. It asks for your fingerprint or PIN itself.',
  phoneManagerValue: 'Your phone',
  payment: 'Cards are filled by your phone’s autofill service (for example Google). VidoraX never sees or stores card numbers.',
  neverSave: 'There is nothing to leave out: VidoraX never saves the passwords of pages. Your phone’s password manager has its own list of sites it never saves for.',
  fileUpload: 'When a website asks for a file, VidoraX opens Android’s file picker. Choose one or more files and they are sent to that website only.',
  cameraUpload: 'When a website asks for a photo or video, choose Camera in the picker to take one on the spot and send it to that website.',
  searchWidget: 'A search box for your phone’s home screen: hold an empty place on the home screen, choose Widgets, find VidoraX and drag “Search” out. A tap on it opens a new tab ready to type.',
  urlAutocomplete: 'Completes the address while you type, from sites you have visited and bookmarked. Enter takes the completed address.',
  reorderBookmarks: 'Hold a bookmark or a folder in the list and drag it up or down. A long press also offers Move up, Move down and Move to another folder.',
  perSiteFolder: 'Each website gets its own folder in your save location, so videos from one site stay together.',
  cli: 'The vidorax-cli script on your computer pairs with the address and PIN that Remote control shows, then adds links and reads the queue from the command line.',
  extractArchive: 'Tap a .zip in Files: VidoraX shows what is inside and saves its videos and subtitles. RAR and 7z files are not supported.',
  ftpLinks: 'Paste an ftp:// link, for example ftp://example.com/video.mp4, and tap Download. It is saved like any other download.',
  quickAdd: 'Press and hold the VidoraX icon on your home screen and tap Paste link: the copied link is checked and its qualities are shown at once.',
  playWhileDownloading: 'While a video downloads, tap this to watch the part that is already saved. No download is running right now.',
  movePriority: 'Move waiting downloads up or down to choose which one starts first. No download is waiting right now.',
} as const;
