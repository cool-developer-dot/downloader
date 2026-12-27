# VidoraX 1.0.0 — Google Play submission sheet

Copy-paste answers for Play Console. Every claim below was checked against the release manifest and code
(2026-10-01). Do not add features that are not listed here.

## Release

| Field | Value |
| --- | --- |
| Package | `com.vidorax.fast.videodownloader` |
| versionCode / versionName | 1 / 1.0.0 |
| minSdk / targetSdk / compileSdk | 24 / 36 / 36 |
| Release name | `VidoraX 1.0.0` |
| Signing | Play App Signing (Google holds the app key); upload key `CN=VidoraX Upload Key, O=VidoraX Labs`, cert SHA-256 `36:B9:C6:22:D3:29:9D:01:46:F3:8A:32:74:3E:BD:53:19:58:5D:E5:3A:D2:89:57:0E:C8:F5:D2:9D:D7:B5:AF` |
| AAB | `VidoraX-1.0.0-release.aab`, 73,430,424 bytes, SHA-256 `757f3561958391fe8eafedf77c2b5caa160a1d54682c27d2658443e1f5133249` |

**Release notes (en-US)**

```
<en-US>
First release of VidoraX.
• Built-in browser with tabs, bookmarks and history
• Save videos you can already play on public web pages
• Downloads keep running in the background, with pause, resume and retry
• Private library with search, favorites, rename, share and save to Gallery
• Video player with gestures, speed control, Picture-in-Picture and resume
• Optional PIN App Lock, light/dark theme, English and Urdu
</en-US>
```

## Store listing

**App name** (≤ 30): `VidoraX`

**Short description** (≤ 80, this is 76):

```
Browse the web, save videos you can play, and watch them offline in one app.
```

**Full description:**

```
VidoraX is a private browser, video saver and player in one app.

BROWSE
• Fast built-in browser with tabs, bookmarks and history
• Paste a link or open links shared from other apps
• Can be set as your default browser

SAVE VIDEOS
• When a page is playing a video that can be saved, VidoraX shows a download button
• Choose the quality when several are available
• Supports common web video formats, including MP4, WebM and unencrypted HLS/DASH streams
• Downloads continue in the background with a progress notification
• Pause, resume, retry or cancel at any time

YOUR LIBRARY
• All saved videos in one place, with thumbnails, duration, size and source site
• Search, sort and mark favorites
• Rename, share, open with another app or save a copy to your Gallery
• Also plays videos already on your phone

PLAYER
• Clean controls with brightness, volume and seek gestures
• Playback speed, Picture-in-Picture and next / previous
• Resumes where you left off

PRIVATE BY DESIGN
• No account needed
• Your downloads, history, bookmarks and settings stay on your device
• Optional PIN App Lock

Light and dark themes. English and Urdu.

Please only download content you own or have permission to save. VidoraX does not download from YouTube, does not download DRM-protected or encrypted content, and does not bypass logins or paywalls.
```

**Category:** Video Players & Editors
**Tags (suggested):** Video player, Browser, Download manager
**Support email:** `Vidoraxlabs@gmail.com`
**Website:** `https://stalwart-elf-2d4d21.netlify.app/`
**Privacy policy URL:** `https://stalwart-elf-2d4d21.netlify.app/` (make sure the page shows the privacy policy text before you submit)

## App content

| Section | Answer |
| --- | --- |
| Privacy policy | `https://stalwart-elf-2d4d21.netlify.app/` |
| Ads | **Yes**, from the first version with AdMob (see "Ads" below). Up to 1.3.4: No |
| App access | **All functionality is available without special access** (no login; App Lock is optional and set by the user) |
| Target audience | **18 and over** only. Not designed for children; no appeal to children |
| Content rating | IARC questionnaire (see below) |
| Data safety | See below: no data collected, no data shared |
| Advertising ID | **Yes** from the first version with AdMob: *Advertising or marketing*, *Analytics*, *Fraud prevention* (Google's ads library adds `AD_ID`). Up to 1.3.4: No |
| Government app | No |
| Financial features | None |
| Health | None |
| News app | No |
| Account creation | No; the app has no accounts, so no account deletion URL is needed |

### Content rating (IARC) notes

- Category: **Utility, Productivity, Communication, or Other** (a browser plus video player).
- Violence, sexuality, language, controlled substances, gambling: **No**. The app itself contains none of these.
- User-generated content / chat / user-to-user communication: **No**.
- Shares the user's location: **No**.
- Digital purchases: **No**.
- **Unrestricted internet access: Yes.** VidoraX includes a general web browser, so users can open any website. Answer the browser/internet question truthfully; IARC may add an "Unrestricted internet" interactive element.

### Data safety — final answer: **No data collected, no data shared**

> Holds up to 1.2.0. **From 1.3.0 (Cast to TV) the answer changes** — see "1.3.0 (versionCode 6) changes" below.

In the form: *Does your app collect or share any of the required user data types?* → **No**. Everything else in the
form then drops away. **Device or other IDs: not collected.** If an earlier draft of the form says "Device or other IDs → Collected (App functionality)",
change it to No; nothing in the final build supports that entry.

Evidence (release AAB above, checked 2026-10-01):

| Question | Result | How it was verified |
| --- | --- | --- |
| Does FirebaseApp initialise? | **No** | Release APK has no `google_app_id` / `gcm_defaultSenderId` / `google_api_key` / `project_id` resources (aapt2 dump). Runtime logcat at app start: `W/FirebaseApp: Default FirebaseApp failed to initialize because no default options were found` → `I/FirebaseInitProvider: FirebaseApp initialization unsuccessful`. |
| Firebase Installations ID (FID) created/sent? | **No** | Installations requires a default FirebaseApp, and none exists. No Installations/FCM log lines from the app process. |
| FCM initialised / push token registered? | **No** | expo-notifications fetches a token only in `getDevicePushTokenAsync` (and topics only on subscribe); VidoraX never calls `getDevicePushTokenAsync`, `getExpoPushTokenAsync` or topic APIs. Notifications are local only. |
| Install referrer read/sent? | **No** | The library comes from expo-application and runs only in `getInstallReferrerAsync`, which the app never calls. |
| NetInfo reachability ping? | **No** | On Android NetInfo takes reachability from the OS (`useNativeReachability`), so its `clients3.google.com` probe never runs. |
| Any traffic without the user browsing? | **None** | Clean emulator, fresh install, cold start → onboarding → home → Downloads → Settings for ~2.5 min with no page opened: the kernel per-UID traffic map (`dumpsys netstats detail` → `mAppUidStatsMap`) has **no entry for VidoraX's UID** (0 bytes), while other apps' traffic is listed. |
| Favicons | First-party only | Fixed 2026-10-01: favicons used to come from `google.com/s2/favicons?domain=<host>`, which sent the hostnames of the user's history and bookmarks to Google. They now load from the site itself (`https://<host>/favicon.ico`), and the start page shows no favicons. |
| Analytics / crash / ads SDKs | None | No such SDK in the dependency tree; no ad classes in the dex; `AD_ID` absent. |

What does go over the network, all started by the user: pages and videos the user opens in the built-in browser,
searches typed into the address bar (sent to Google Search, the browser's search engine, as in any browser), and
the downloads the user starts. Google's Data safety guidance treats this as the user's own browsing, not collection by
the developer. Downloads, library, watch progress, history, bookmarks, App Lock PIN (one-way hash) and settings stay
on the device.

P6 Remote control (1.2.0) does not change the answer: the web server runs on the phone, only after the user turns it
on, and answers only devices on the user's own network that the user paired with a PIN shown on the phone. The queue,
links and files it serves go from the phone to the user's own computer; nothing reaches the developer or a third
party ("data transferred to a device the user controls is not collection"). The Automation API only acts on, and
announces titles to, apps on the same phone, and only once the user allows it.
Privacy policy: the "Remote control and other apps" section (`src/legal/privacy-content.ts`).

Next version (after 1.3.4), **the answers change** for Copy text from image (#281). It reads pictures on the phone with
Google's ML Kit (`com.google.mlkit:text-recognition`, model in the app); no picture and no text leaves the phone. The library
itself sends Google usage and performance logs, encrypted, not shared, with no switch
([Google's disclosure](https://developers.google.com/ml-kit/android-data-disclosure)). Add to the 1.3.1 answers below:

- **App info and performance → Diagnostics**: Collected, not shared, purpose **Analytics** (phone model and Android version,
  app version, how long a reading took, error codes).
- **Device or other IDs**: Collected, not shared, purpose **Analytics** (a number made for each installation; Google: "not
  intended to uniquely identify a user or physical device"). The QR scanner (`play-services-code-scanner`) is on the same
  page of Google's, so this answer covers it too.

The rest of the next version collects nothing. The FTP server is the same case as Remote control (the user's own computer on
their own Wi-Fi, with a password shown on the phone). Wrong-PIN photos (camera) and saved download logins stay on the phone
and are not in any backup. The privacy policy names all four; **the policy on the website must get the same
sentences before the release** (`remoteControl.privacyP4`, `filesGuide.selfiePrivacy`, `downloadSignIn.policy`,
`imageText.privacy`).

### Ads: the first version with AdMob (HANDOFF §4.64) — answers CHANGE

Google's ads library collects and **shares** data
([Google's disclosure](https://developers.google.com/admob/android/privacy/play-data-disclosure)). Submit these together
with the build that has ads, not before:

- **Ads** → Yes. **Advertising ID** → Yes: *Advertising or marketing*, *Analytics*, *Fraud prevention, security, and compliance*.
- **Data safety**: *collect or share* → Yes; encrypted in transit → Yes; a way to ask for deletion → No. Each type below:
  **Collected and shared**, required, purposes *Advertising or marketing*, *Analytics*, *Fraud prevention*:
  - Location → Approximate location (from the IP address)
  - App activity → App interactions (this also covers Cast's logs, above)
  - App info and performance → Crash logs, Diagnostics
  - Device or other IDs
- **Privacy policy on the website** → the same words as `privacy.sections.thirdParties.p4` / `p5` and `howUsed.itemAds`.
- **Store listing** (en and ur): the live text and screenshot 7 still say "no ads, no tracking". Replace both
  (`STORE_LISTING_v2.md`, `scripts/store/captions_pro.json` are already changed; the picture must be made again).
- **Content rating**: no new answer; ads are limited to rating PG in the code.

## Permission declarations

### A. Photo and video permissions (`READ_MEDIA_VIDEO`, `READ_MEDIA_VISUAL_USER_SELECTED`)

Where the code uses them: **Device videos** screen (`src/screens/device-videos`,
`modules/vidorax-media/.../library/DeviceVideos.kt`). It reads MediaStore videos (read-only) so the user can play
the videos already on their phone in the VidoraX player alongside their downloads. The permission is requested only
when the user opens that screen. If refused, the list stays empty with an explanation. Android 14's "Select photos
and videos" partial access is honoured: only the videos the user picked are listed. VidoraX never modifies, uploads
or deletes device videos. On Android 12 and below the same screen uses `READ_EXTERNAL_STORAGE` (maxSdk 32).

**Core-functionality text (READ_MEDIA_VIDEO):**

```
VidoraX is a video player. Its "Device videos" screen lists every video on the phone so the user can browse and play their own video collection in the VidoraX player, with resume position, speed and Picture-in-Picture. A full, continuously updated list of the user's videos is the core of a video player, and the system photo picker, which returns only one-off selections, cannot provide it. Access is read-only, is requested only when the user opens Device videos, and videos are never uploaded, modified or deleted.
```

**READ_MEDIA_VISUAL_USER_SELECTED:** this is not a separate core use. It is Android 14's partial-access grant for
the same screen; when the user chooses "Select photos and videos", VidoraX lists only the chosen videos. If the
form asks, use: `Used only to honour Android 14+ partial media access: when the user grants access to selected videos only, the Device videos screen lists just those videos.`

> Policy note: Google only allows broad video access for apps whose core purpose needs it (a video player qualifies).
> If Play rejects the declaration, the fallback is a code change to use the Android Photo Picker for Device videos
> and drop both permissions; that is a product change, not a store-listing edit.

### B. Foreground service (`FOREGROUND_SERVICE_DATA_SYNC`, type `dataSync`)

Where the code uses it: `DownloadForegroundService` (`modules/vidorax-media/.../runner/`). When the user taps Download,
the transfer must keep going while the app is in the background or the screen is off. On **Android 14+** VidoraX
uses a *user-initiated data transfer job* (`RUN_USER_INITIATED_JOBS`); the `dataSync` foreground service is used
on **Android 8–13**, and on 14+ only if the job cannot be scheduled. It shows a persistent notification with progress and
Pause / Resume / Cancel, and stops as soon as no download is active.

- **Task type:** Data sync → *Network transfer: upload or download*.
- **Description:**

```
VidoraX downloads videos the user explicitly chooses to save. After the user taps Download, the dataSync foreground service keeps that transfer running while the app is in the background or the screen is off, with an ongoing notification that shows progress and Pause / Resume / Cancel. It runs only while a user-started download is active and stops immediately when downloads finish, are paused or are cancelled.
```

- **Impact if deferred or interrupted:**

```
The user's download would stop part-way as soon as they leave the app, and the file they asked for would not be saved until they reopen the app and retry. The user expects it to finish immediately, so it cannot be deferred.
```

- **Video (required):** screen-record: open a page with a video, then tap Download, press Home, pull down the notification shade to show the progress notification, tap Pause/Resume, then open Downloads to show the finished file. Upload it (unlisted YouTube or Drive link) and paste the link.

### B2. Foreground service (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`, type `mediaPlayback`) — added with F16/F18, 2026-10

Where the code uses it: expo-video's `ExpoVideoPlaybackService` (a Media3 `MediaSessionService`, declared in the app
manifest). It runs **only** when the user has turned on Settings → Player → **"Keep playing in background"** (off by
default) and a video is playing in VidoraX's own player: leaving the app or locking the screen then keeps the sound
going with a media notification (title, artwork, play/pause, seek; the same controls on the lock screen). It stops
when the user pauses and dismisses it, closes the player, or the video reaches its end. With the setting off (the
default) it never starts — the player pauses in the background as before, and picture-in-picture needs no service.

- **Task type:** Media playback → *Media playback (audio or video)*.
- **Description:**

```
VidoraX has an optional setting, "Keep playing in background" (off by default). When the user turns it on and plays a video in the app's player, the mediaPlayback foreground service keeps the audio playing after the user leaves the app or locks the screen, with a media notification and lock-screen controls (play/pause, seek). It runs only while that user-started playback is active and stops when the user pauses and dismisses it, closes the player, or the video ends.
```

- **Impact if deferred or interrupted:**

```
Playback the user started and asked to continue in the background would stop as soon as they leave the app or the screen turns off. Media playback is immediate and continuous, so it cannot be deferred.
```

- **Video (required):** screen-record: Settings → Player → turn on "Keep playing in background"; open the Player tab
  and play a video; press Home — the media notification appears and the sound continues; pull down the shade and use
  play/pause and seek; lock the screen and show the lock-screen controls; unlock, open VidoraX and close the player —
  the notification disappears. Upload it (unlisted YouTube or Drive link) and paste the link.

### B3. Foreground service (`FOREGROUND_SERVICE_MEDIA_PROCESSING`, type `mediaProcessing`) — added with H23, 2026-10

Where the code uses it: `MediaEditService` (`modules/vidorax-media/.../library/`, declared in the app manifest with
`mediaProcessing|dataSync`). Download details → **Edit** → Trim or Convert (MP4 / audio only) makes a NEW file from a
video the user already downloaded, on the device, with Media3 Transformer. A long edit keeps running while the user
leaves the app, with a progress notification and Cancel: type `mediaProcessing` on **Android 15+**, `dataSync` (local
file processing) on Android 10–14. It starts only when the user taps Trim/Convert and stops when the edit finishes,
fails or is cancelled. Nothing is uploaded or downloaded.

- **Task type:** Media processing → *Processing media files (transcoding / editing)*.
- **Description:**

```
VidoraX lets the user trim or convert a video they already saved (for example, keep only part of it or save just the audio). After the user taps Trim or Convert, the mediaProcessing foreground service keeps that on-device edit running while the app is in the background, with an ongoing notification that shows progress and Cancel. It runs only while a user-started edit is active and stops as soon as the edit finishes, fails or is cancelled.
```

- **Impact if deferred or interrupted:**

```
The edit the user started would stop part-way when they leave the app, the partial output would be deleted, and the new file they asked for would not be created until they start the edit again. The user expects the result right away, so it cannot be deferred.
```

- **Video (required):** screen-record: Player tab → open a downloaded video's Download details → Edit → Trim, set a
  range, tap Save; press Home and pull down the shade to show the edit's progress notification with Cancel; open
  VidoraX again and show the new trimmed video in the Player tab. Upload it (unlisted YouTube or Drive link) and paste
  the link.

### 1.2.0 additions (HANDOFF §4.37) — Data safety answer unchanged

- **Background requests the user set up.** Watched links and feeds (an hourly JobScheduler job, only while at least
  one link is watched), "Save a site" and "Save comments" read the public pages the user chose, **without cookies**,
  and keep the results on the device. Like browsing, these go only to the third-party sites the user picked; nothing
  goes to a VidoraX server (there is none). Data safety stays **No data collected, no data shared**. The "traffic
  without browsing" check above holds for a fresh install (nothing is watched by default).
- **Cloud apps.** "Save a copy to…", folder import, Save Location into a cloud app's folder and "Send to another
  phone" use Android's own file and share screens; the user's cloud app does any upload under its own policy.
- **Permissions.** No new permission from these packages (the watch job reuses `RECEIVE_BOOT_COMPLETED`, notifications
  reuse `POST_NOTIFICATIONS`). P2 (multi-network) adds `CHANGE_NETWORK_STATE`, a normal permission with no form; P6
  (local web UI) adds no permission beyond `INTERNET`. No new foreground-service type.
- **Privacy policy.** `privacy.sections.backend.p4` describes the above (updated date 2026-11-20).

**1.2.0 release notes (en-US, under Play's 500 characters)**

```
<en-US>
New in VidoraX 1.2.0
• Watch links and video feeds, and get new videos automatically
• Add many links at once: patterns, playlists, RSS and rules
• Save a whole site to read offline
• FTP downloads, mirrors, and Wi-Fi + mobile data together
• Control downloads from your computer on the same Wi-Fi
• Save copies to your cloud app; import videos from a cloud folder
• Warnings for disguised files, zip extract, Simple/Advanced settings
• Live stream recording is on by default
</en-US>
```

### 1.3.0 (versionCode 6) changes (HANDOFF §4.50) — Data safety answer CHANGES

> Shipped as **1.3.1 (versionCode 7)** (HANDOFF §4.51); 1.3.0 was never uploaded. Everything below applies to 1.3.1.

The player's Cast to TV (P13) uses Google's Cast library (`play-services-cast-framework`). While the player is open it
looks for Cast devices on the Wi-Fi, and the library sends Google anonymous logs of those Cast interactions (discovery
and session events, device and app info), encrypted, with no opt-out
([Google's disclosure](https://developers.google.com/cast/docs/android_sender/data_disclosure)). So the
"No data collected" answer above no longer holds. New answers:

- *Does your app collect or share any of the required user data types?* → **Yes**.
- *Is all of the user data collected by your app encrypted in transit?* → **Yes**.
- *Do you provide a way for users to request that their data is deleted?* → **No** (the logs are anonymous; Google
  offers no deletion).
- Data type **App activity → App interactions**: **Collected**, not shared; not processed ephemerally; **required**
  (users can't turn it off); purpose **Analytics**.
- Everything else stays **not collected** (no Device or other IDs: Google says the logs carry no identifiers).

Privacy policy: `legal.privacy.thirdParties.p3` (en/ur) says this; `updatedDate` 2026-12-10. The hosted page at the
privacy policy URL needs the same sentence before the update is submitted.

Permissions new since 1.0.3 (the production build): `FOREGROUND_SERVICE_MEDIA_PLAYBACK` → declare **B2**,
`FOREGROUND_SERVICE_MEDIA_PROCESSING` → declare **B3** (each with its video), `CHANGE_NETWORK_STATE` (normal, no
form). None removed.

### C. Other declarations: none required

Checked against every permission in the final merged manifest:

| Permission / component | Declaration? |
| --- | --- |
| `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `WAKE_LOCK`, `VIBRATE`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` (resume downloads after reboot), `FOREGROUND_SERVICE` | No |
| `RUN_USER_INITIATED_JOBS` | No (not a foreground-service type) |
| `CHANGE_NETWORK_STATE` (1.2.0, #446 "Experimental: use Wi-Fi and mobile data together", off by default: `ConnectivityManager.requestNetwork` for mobile data while a multi-connection download runs on Wi-Fi) | No (normal, install-time permission; no foreground-service type added; no data leaves the device beyond the download itself) |
| `USE_BIOMETRIC` / `USE_FINGERPRINT` (App Lock fingerprint/face unlock, expo-local-authentication; also `androidx.biometric` via expo-secure-store) | No |
| Home-screen widget receiver (H22), static app shortcut "Paste link" (H7), non-exported content provider for Play while downloading (H20) | No |
| `READ/WRITE_EXTERNAL_STORAGE` (maxSdk 28, "Save to Gallery" on Android 7–9) | No |
| `c2dm.permission.RECEIVE` (Firebase library in expo-notifications, inactive) | No |
| `BIND_GET_INSTALL_REFERRER_SERVICE` (install-referrer library, never called) | No |
| Launcher badge permissions (ShortcutBadger in expo-notifications) | No |
| `http`/`https` VIEW intent filters (can be default browser) | No |
| `content`/`file` VIEW intent filters for `video/*` and `audio/*` ("Open with VidoraX", F16) | No |
| P8 `content` VIEW/SEND intent filters for `application/zip` ("Extract archive", #407: videos and subtitles go into the library; nothing is installed or run) | No |
| P6 Remote control: a LAN-only web server inside the app (NanoHTTPD), started by the user, using the existing `INTERNET` / `ACCESS_NETWORK_STATE`; no new permission and no new foreground-service type (it runs only while the app is open or the existing `dataSync` download runner is up) | No |
| `CAMERA` (next version, #913 Intruder Selfie: one front-camera photo when a wrong PIN is typed, off by default; asked for when it is turned on, after a screen that says what it does) with `uses-feature … required=false`, so no phone is left out | No form, but a dangerous permission: the listing and the privacy policy must say what it is for |
| Home-screen music widget, FTP server on the phone's Wi-Fi (read-only, off by default), non-exported provider for home-network media (next version) | No |
| P6 exported broadcast receiver `AutomationReceiver` (`com.vidorax.action.ADD_DOWNLOAD` / `PAUSE_ALL` / `RESUME_ALL`), ignored unless the user turns on "Allow other apps to control downloads" (off by default) | No |

Not present (the ones that *would* need forms): `QUERY_ALL_PACKAGES`, `MANAGE_EXTERNAL_STORAGE`,
`REQUEST_INSTALL_PACKAGES`, `ACCESS_*LOCATION`, `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM`, `USE_FULL_SCREEN_INTENT`,
`BIND_ACCESSIBILITY_SERVICE`, `BIND_VPN_SERVICE`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `SYSTEM_ALERT_WINDOW`, SMS/Call
Log, `AD_ID`, foreground-service types other than `dataSync`, `mediaPlayback` and `mediaProcessing`.

## Intellectual-property note (not a form)

Play's intellectual-property policy is strict with video downloaders. The listing and the app say plainly that users
should save only content they have rights to, and that YouTube, DRM-protected media, encrypted streams and login/paywall
bypass are refused (enforced in code). Keep screenshots free of third-party copyrighted videos and brand names.

## Graphics (`~/Downloads/VidoraX-Play-Assets/`)

| Asset | File | Spec check |
| --- | --- | --- |
| App icon | `icon-512.png` | 512×512, 32-bit RGBA PNG, 285 KB (≤ 1 MB). Copy of `~/Downloads/VidoraX_PlayStore_Icon_512.png` (left untouched) scaled 1.06× about the centre so its black corners fall outside Play's rounded mask; Play applies its own corner mask. |
| Feature graphic | `feature-graphic-1024x500.png` | 1024×500, 24-bit RGB PNG, no alpha. Made from the icon artwork, brand colours and Poppins; text "Browse. Save. Play offline." |
| Phone screenshots | `phone-screenshots/01…07-*.png` | 1350×2400 (9:16), 24-bit RGB PNG, each < 1 MB. Each is an unmodified 1080×2400 capture of the **release AAB** running on a clean Pixel 8 emulator (API 35), centred on a neutral side margin because Play rejects 20:9. Raw captures are in `phone-screenshots/raw-1080x2400/`. |

Screenshot content: 1 Browser on Wikimedia Commons *Big Buck Bunny* with the "Video available" bar; 2 Downloads;
3 Download details; 4 Player; 5 Video library (Player tab); 6 Settings; 7 Welcome (onboarding with generic icons,
"Download Supported Media", added 2026-10-01; optional). Screenshots 1–6 are unchanged by the brand cleanup (none of them
showed onboarding or Quick Access). The only videos shown are Blender Foundation open movies (*Big Buck Bunny*,
*Sintel*, CC BY).

## Brand-risk cleanup (done 2026-10-01)

- Onboarding orbit: Instagram, TikTok, Facebook, Vimeo, Dailymotion and Reddit logos replaced with generic Video, Social,
  Media, Player, Library and Private icons (plus Browser, Paste link, Download). Headline "Download Without Limits" →
  **"Download Supported Media"** (Urdu: "ڈاؤن لوڈ / معاون میڈیا"). No YouTube anywhere.
- Browser home Quick Access: favicons and brand glyphs replaced by generic glyphs; site names stay as plain-text
  shortcuts and still open the same URLs.
- Downloaded items from bare file links are titled "Download" (cosmetic).
