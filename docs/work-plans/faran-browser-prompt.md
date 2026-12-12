# Prompt E — Faran · Claude Opus · Browser engine (8 packages, 53 features)

> **How to use:** open a **new** Claude Code chat with model **Opus** in the `vidorax-mobile` folder on the Mac and
> paste everything below the line, or write: *"Read `docs/work-plans/faran-browser-prompt.md` and do everything in
> it."*
> Plan: "VidoraX Browser — Work Plan for Hamza & Faran" (https://claude.ai/artifact/MTs9zmLkhcwVEFTqVU81Xa).
> Packages, in order: B7, B12, B13, B3, B14, B17, then B11 and B20 together (34 points).
> Hamza's 16 packages (108 features) run in parallel in another chat, on branch `hamza/browser` (prompt:
> `docs/work-plans/hamza-browser-prompt.md` on that branch). They aren't part of this one.
> Written 2026-10-29, on top of the 1.1.0 downloader work (`integration/final-check`).

---

You are working on **VidoraX** (`com.vidorax.fast.videodownloader`). It's an Android-first Expo SDK 57 /
React Native 0.86 app with an in-app browser, a video downloader and a player. It has two native Kotlin modules:
- `modules/vidorax-media`: download engine, library, media processing and the home-screen widget.
- `modules/vidorax-web`: WebView hooks through a patched react-native-webview 13.16.1.

Version 1.0.3 is in Google Play review. The downloader work (1.1.0) is finished and has been sent to the client as a
local APK.

**Your job:** build the Browser features that change the **WebView engine**: **8 work packages, 53 features from the
client's checklist**. That means find in page, privacy controls, site permissions, tab sound and sleep, ad and
tracker blocking, capture/print/PDF, incognito and profiles. Each one must be **100% finished and 100% tested, both
automated and manual**. Do one package at a time, in the order of §6. These are the deepest browser packages: think
through process death, the two-WebView mount pool, Android version differences, the react-native-webview patch and
Play policy before coding.

**Scope:**
- The client's checklist is `/Users/mac/Downloads/1234 VidoraX.xlsx`, sheet *Checklist*, Browser section. The `#`
  numbers below are its feature numbers.
- §6 says what each feature must do. Where §6 leaves a choice, take the option that fits the app best and record
  why.

## 0. Before writing any code

1. **Read, in this order:**
   - `AGENTS.md`. Read the Expo v57 docs it links (https://docs.expo.dev/versions/v57.0.0/) before using any Expo
     API.
   - `docs/RELEASING.md`
   - `docs/HANDOFF.md` §1, §3, §5 and §6
   - `docs/ARCHITECTURE.md`:
     - §2 overview
     - §4 `vidorax-web`, in full
     - §5 detection: the page bridge, injected scripts and network observation must never break
     - §8 app shell
     - §9 data ownership
     - §10 testing
   - `src/browser/webview/webview-configuration.ts`: its comments are the cookie/session rules (Phase 6A)
   - `scripts/patch-react-native-webview.js` with its test
   - `docs/work-log/final-check.md`: the current state, gate numbers and device lessons
   - `docs/work-log/faran-opus.md`: your own emulator and test lessons
   - `docs/play-console/PLAY_SUBMISSION.md`: permissions and Data safety as filed
   - `scripts/qa/README.md`
   - Hamza's prompt §1, the seams between your work and his, seen from his side. It lives on his branch:
     `git show hamza/browser:docs/work-plans/hamza-browser-prompt.md`. Where his prompt and this one differ, this one
     is newer.
2. **Work in your own worktree.** Never switch the owner's folder to another branch.
   ```bash
   cd /Users/mac/Downloads/vidorax-mobile
   git status --short   # must be empty apart from docs/work-plans/*-browser-prompt.md; otherwise stop and tell the owner
   git fetch origin
   # Base: origin/main if it already contains the 1.1.0 work, otherwise the local integration branch.
   if git rev-parse -q --verify integration/final-check >/dev/null &&
      ! git merge-base --is-ancestor integration/final-check origin/main; then BASE=integration/final-check; else BASE=origin/main; fi
   echo "BASE=$BASE"
   git worktree add /Users/mac/Downloads/vidorax-browser-faran -b faran/browser-engine "$BASE"
   mv docs/work-plans/faran-browser-prompt.md /Users/mac/Downloads/vidorax-browser-faran/docs/work-plans/
   cd /Users/mac/Downloads/vidorax-browser-faran && npm ci
   git add docs/work-plans/faran-browser-prompt.md && git commit -m "B0: Faran browser prompt"
   ```
   - Work only from `/Users/mac/Downloads/vidorax-browser-faran`. Write `BASE` in the work log.
   - If this chat already runs in a worktree the app made (`…/.claude/worktrees/…`), don't add a second one. In that
     clean worktree:
     1. Run `git switch -c faran/browser-engine "$BASE"`.
     2. Move the prompt there from the main folder.
     3. Make the same `B0` commit.
     4. Work from it.
   - Resumed run: if the worktree and `faran/browser-engine` already exist, just `cd` into the worktree and continue.
   - Hamza's chat works in `/Users/mac/Downloads/vidorax-mobile/.claude/worktrees/vidorax-browser-hamza-16952f` on
     `hamza/browser`. Never touch that folder or branch; reading with `git show` / `git log` is fine.
   - Never commit to `main`, `release/1.0` or `integration/final-check`.
   - Never check out, merge or edit `hamza/*`, `dl/*` or any other person's branch.
3. **Emulator: use your own AVD, `Pixel_8`.** Hamza's chat uses `VidoraX_Browser_H`, the owner uses `VidoraX_Test2`,
   and `VidoraX_Play_Shots` is kept for store screenshots. Don't touch, wipe or reboot those. Before booting, check
   with `adb devices` and `ps aux | grep -i "avd Pixel_8"` that `Pixel_8` isn't already running for someone else.
   ```bash
   ~/Library/Android/sdk/emulator/emulator -avd Pixel_8 -no-window -no-audio -no-boot-anim \
     -no-snapshot-save -gpu host -feature -Vulkan -memory 4096 -cores 6 &
   ```
   - `-memory 4096` overrides the AVD's 2 GB. That AVD was memory-starved in the engine batch.
   - Find the serial with `adb devices`. Export `ANDROID_SERIAL=<serial>` in every shell, so no command ever reaches
     another person's emulator.
   - Keep the display on: `adb shell svc power stayon true`.
   - Pixel_8 still holds downloader test data. Before removing old test videos, check they are yours.
4. **Metro and typed routes.**
   - Use a free port (`lsof -i :8081`; Hamza may hold 8081 or 8082): `npx expo start --port <port> < /dev/null`, then
     `adb reverse tcp:8081 tcp:<port>`.
   - Never use `--localhost` (it's IPv6-only). Without `CI=1`, Metro watches files.
   - Starting Metro once generates `.expo/types/router.d.ts`. Typecheck fails on routes until it exists, and again
     after you add a route until Metro has run.
5. **Baseline gate.** Run the gate (§4) once before any change and record the totals. Expected roughly:
   - JS about 1,390 pass
   - lint 0 errors / **84 warnings**
   - vidorax-media 971 / 0
   - vidorax-web 34 / 0

   Pre-existing failures: record them, and don't fix them unless they block you.
6. **Baseline APK for upgrade checks.** The client has `~/Downloads/VidoraX-Client-APK/VidoraX-1.1.0-vc4.apk`,
   signed with the upload key. A Gradle release build from your branch is signed with the same key, so it installs
   over it with `adb install -r` and keeps the data. A debug build is signed with the debug key: going between debug
   and release needs an uninstall, which loses the data (or re-sign both with `android/app/debug.keystore`, as in
   Prompt B §2.5).

   Seed the old version before every upgrade check (§4):
   - 15 bookmarks
   - history from several sites
   - 6 open tabs
   - a long-lived test cookie (`https://httpbin.org/cookies/set?vx=1`), so cookies must survive. Don't create
     accounts on sites; a test cookie proves the same thing.
   - App Lock on (PIN 1357)
   - Urdu language
   - one finished download

## 1. Hamza works in parallel: who owns what

Hamza builds the app-side Browser packages on his own branch at the same time. Don't build any of these features,
even when they look easy:

| Package | Features |
| --- | --- |
| B1 | #3, #5, #7, #9–#11, #13, #14, #17 |
| B2 | #6, #258, #259, #288 |
| B4 | #24, #28, #29, #33, #36, #37, #268 |
| B5 | #56, #57, #61–#64 |
| B6 | #42, #44–#47, #51, #53–#55, #240 |
| B8 | #72–#74 |
| B9 | #77, #78, #80, #81, #83–#85, #87, #89, #91–#93 |
| B10 | #95, #98, #99, #101, #103 |
| B15 | #161, #172, #173 |
| B16 | #163–#165, #169, #170, #179–#181, #272 |
| B18 | #183–#185, #188, #189, #191–#193, #285 |
| B19 | #199, #222–#228, #230, #231 |
| B21 | #232, #233, #237, #238, #245, #246 |
| B22 | #30, #249, #252, #254, #255, #273, #274 |
| B23 | #261, #263, #279, #289 |
| B24 | #65, #269–#271 |

Also not yours: the 10 features on hold for a Play decision (#134 proxy, #138–#143 and #150 passwords, #145 and #147
autofill) and the 48 that the client's Fully Local list left out.

Seams that keep the two branches mergeable. Hamza's prompt has the same list from his side:
- **Native code and the patch are yours.** Hamza may add *small* native calls to `modules/vidorax-web` for his
  features: image blocking, text autosizing, a colour matrix, remote debugging, a WebView snapshot, pinned shortcuts,
  hardware keys, the certificate, the QR scanner and the cookie read. He lists them in his work log under "Native
  changes for Faran to review". Review them when they reach your branch (through `main`). Keep the module's patterns
  (find a WebView by its React view tag, like `setWebViewActive(viewTag, …)`) so his calls and yours look alike.
- **Every patch change:**
  - Make the smallest edit in `scripts/patch-react-native-webview.js`.
  - Extend `scripts/patch-react-native-webview.test.mjs`.
  - Prove on a real page that the existing hooks still fire: network observation, the download hook, the
    document-start script, WebView-created-before-load, undecided-navigation containment.
- **Settings screens.** Yours are your own screens: **Privacy and security** and **Site settings**, reached from
  Settings → Privacy (`src/screens/settings/components/PrivacySection.tsx`). Hamza's **Browser settings** screen
  (`src/screens/settings/browser-settings/`, from his B5) links to them once both are merged. Don't add files inside
  his screen's folder. Keep your strings under your own key groups (`privacy.*`, `siteSettings.*`, `incognito.*`,
  `profiles.*`).
- **Private tabs.** Hamza's B1 adds `shouldPersistForTab(tab)` in `src/browser/tabs/`, returning `true`. Everything
  that saves per page goes through it. Your B11 makes it `false` for incognito and guest tabs. If it isn't in your
  branch when you reach B11, add the same function, name, file and signature yourself, so the merge keeps one copy.
- **Hooks Hamza calls into your work.** When your package lands, expose these small, named functions. When his side
  isn't in your branch yet, use a stub and note it:

  | Who | Function or item |
  | --- | --- |
  | His B10 Clear browsing data | `clearSiteData()` (cookies, site storage, cache) |
  | His B18 Data saver | `setAutoplayBlockedForDataSaver()` |
  | His B18 Battery saver | `setTabSleepAggressive()` |
  | His B19 Security panel | `getCertificateInfo(tabId)` |
  | His B23 Draw on page | `captureVisiblePage(tabId)` |
  | His B9 Reading list | `savePageOffline(tabId)` |
  | His B21 Ctrl+F | `openFindInPage(tabId)` |

- **Search engine.** Your B11 (#111) uses `getSearchEngine()` from Hamza's B5. If it isn't in your branch, offer "Same
  as normal tabs" and DuckDuckGo with a minimal URL builder, and record the gap.
- **Domains.** Per-site settings are keyed by host, with the registrable domain (eTLD+1) used for "this site". Use the
  same helper library Hamza uses (`tldts`, MIT), so the merge keeps one copy.
- **Storage.** Touch storage only through the repositories (`src/storage/repositories/`) and the stores. No SQL
  anywhere else. Your B20 adds a profile id in exactly those places.
- **Database.** The app's SQLite (`src/storage/sqlite/migrations.ts`, `DATABASE_VERSION` 2 in
  `src/storage/constants/database.ts`) also gets Hamza's migrations (bookmark folders, notes, highlights):
  - Make every step check the real schema: `CREATE TABLE IF NOT EXISTS`, and `PRAGMA table_info` before
    `ALTER TABLE … ADD COLUMN`. Then it is safe to run twice and in any order with his.
  - Note the version numbers you used, so the owner can settle them when merging.
  - The native `vidorax-media.db` keeps its own rules (`db/Schema.kt`).
- **Tab envelope** (`BROWSER_TABS_SCHEMA_VERSION`, `src/browser/tabs/tab-persistence.service.ts`). Hamza changes it
  (order, pins, groups); you change it too (incognito tabs never persisted, profile per tab). Read old envelopes by
  the fields they have, not by the version number alone.
- **The camera permission changes Hamza's camera upload.** Your B13 adds `CAMERA`. From then on, react-native-webview's
  file chooser hides camera capture until `CAMERA` is granted (`RNCWebViewModuleImpl.needsCameraPermission`). Keep
  "take a photo" working in page file inputs: request `CAMERA` with a short reason when a page asks for capture, or
  keep the system camera intent. Test it in B13.

## 2. Rules (every package)

**Scope and quality**
- **Scope:** exactly the package's features. Bugs elsewhere go in the work log under "Found, not fixed".
- **Check the code first.** Some features are partly there:
  - Autoplay already needs a tap (`mediaPlaybackRequiresUserAction: true`).
  - SSL errors already fail closed.
  - Pop-ups already open as tabs.
  - Inactive tabs are already parked: at most 2 live WebViews.

  Finish what's missing instead of rebuilding. If a feature already works completely, prove it on the device and
  record "Already present" with the evidence.
- **One package = its own commits.** Each message starts with the ID (`B12: …`); never mix packages in a commit. B11
  and B20 are built together, but keep their commits separate (`B11: …`, `B20: …`).
- **Contract first:** any JS ⇄ native change goes into `modules/vidorax-web/src/VidoraWeb.types.ts` first, then the
  Kotlin (`VidoraWebModule.kt` and its helpers), then the JS.
- **Defaults keep today's behaviour,** unless §6 says otherwise. Logins must keep working: third-party cookies stay
  allowed by default (Phase 6A).
- **No fake results.** PASS only for what you ran and saw. A feature you can't test is **BLOCKED**, with the reason;
  then carry on with the next feature. Don't stop the run.
- **Don't stop to ask.** Take the option that fits the architecture, and write the decision and reason in the work
  log. Update `docs/ARCHITECTURE.md` (§4 and a "Browser engine features" part) where the design changed.

**Settings, data and text**
- **Every new setting must really work:**
  - It's stored on the device.
  - It's included in Settings backup/import (`src/store/settings/backup.ts`) and in Reset
    (`src/store/settings/reset.ts`); `backup.audit.test.ts` must pass.
  - It reaches the native side where it acts.
  - It survives `adb shell am force-stop`.
  - It's **proven on the device to change behaviour**, not just saved.
- **Strings:**
  - Every user-visible text goes in `src/localization/en.ts` **and** `ur.ts`, in real Urdu. That includes
    notification text, interstitial pages and accessibility labels.
  - `catalog-parity.test.ts` and `hardcoded-strings.test.ts` must pass.
  - Check right-to-left (`src/localization/rtl.ts`).
- **Themes and accessibility:**
  - Check System, Red and Dark wherever a screen changes.
  - Every control gets a label, and TalkBack reads it.
  - Touch targets are at least 48 dp.
  - Font scale 1.3 doesn't clip text.

**Performance and security**
- **Performance:** browsing must not get slower.
  - Anything on the request path (`shouldInterceptRequest`) is measured.
  - Injected scripts are small, and run only while their feature is on.
  - Cold start no slower than before (`scripts/qa/coldstart.sh`; record it).
- **Security:**
  - Never relax `webview-configuration.ts`: mixed content `never`, no file access for web pages, never the RN
    `incognito` prop (it clears the global cookie jar).
  - **Never proceed on an SSL error** (Play's unsafe SSL/TrustManager rule).
  - Offline pages, PDFs and imported backups are untrusted: never run them with the app bridge.
  - Never log URLs or cookies.

**Local only and Google Play**
- **Local only:** no server calls, accounts, analytics or cloud. Filter lists ship inside the app and update with app
  updates. The only requests your features make are ones the page or the user starts.
- **Google Play: exactly four new permissions in the whole plan, all in B13:**
  - `CAMERA`
  - `RECORD_AUDIO` (plus `MODIFY_AUDIO_SETTINGS` if WebRTC needs it; it's a normal permission)
  - `ACCESS_COARSE_LOCATION`
  - `ACCESS_FINE_LOCATION`

  They are asked at runtime **only** after the user allows a site. B13 writes their Data safety and disclosure text
  into `docs/play-console/PLAY_SUBMISSION.md` in the same package.

  Nothing else new: no `QUERY_ALL_PACKAGES`, no All Files Access, no overlay, no exact alarms, no battery exemption,
  no VPN service.

  After every package, compare `apkanalyzer manifest permissions` on the release APK with the baseline. Any other
  new line means stop that feature, remove it, and record it as an owner decision.
- **Still refused:** YouTube downloads, DRM downloads, encrypted HLS, login/paywall bypass. Don't change any download
  rule.
  - Keep react-native-webview's `RESOURCE_PROTECTED_MEDIA_ID` handling as it is: pages may *play* DRM video.
  - Ad blocking must never block the page's main video or the requests that detection and downloads need.

**Dependencies and build**
- **Dependencies:** prefer what's installed. `androidx.webkit` 1.14.0 is already on the classpath through
  react-native-webview (Profile API, `WebViewFeature` checks).
  - New libraries must be small and MIT, Apache, BSD or OFL licensed. The one exception is the filter lists (B14, see
    there). Record the name, exact version, licence and size added.
  - New native Expo modules need their config-plugin changes applied **by hand** in `android/`, because prebuild is
    never run. Then check the merged manifest.
- **Build tools:**
  - Never run `npx expo prebuild`. Run Gradle only through `bash scripts/dev/gradle.sh …`. It holds a machine-wide
    lock, so "waiting for Gradle lock" just means Hamza is building.
  - Before each release build, delete `android/app/build/generated/res/react/release` and
    `android/app/build/generated/assets/react/release`.
  - For emulator-only builds add `-PreactNativeArchitectures=arm64-v8a`.
- **Device facts:**
  - Package `com.vidorax.fast.videodownloader`.
  - Launch activity `com.vidorax.fast.videodownloader/com.anonymous.vidorax.MainActivity`.
  - Kotlin packages stay `com.anonymous.vidorax` / `com.vidorax.*`.
  - The Home tab is hidden on purpose.
- **Never** change `versionCode` or `versionName`. Never read, print or copy `~/.vidorax-signing`. Never upload
  anything to Google Play.

## 3. The package loop (repeat for each package)

1. Merge your base again: `git merge origin/main` (or `integration/final-check`) to pick up the owner's merges,
   including Hamza's. Read every file named in the package, and search for related code and tests.
2. Write the design in the work log: approach, files, native/JS split, edge cases, failure modes (process death,
   renderer crash, the parked WebView, Android 7–16 differences), tests.
3. Implement.
4. **Automated tests:**
   - JS unit tests (`*.test.ts`, `node:test`) for every decision and algorithm.
   - Kotlin JVM tests under `modules/vidorax-web/android/src/test` for native logic (matchers, parsers, routing,
     rule stores).
   - The patch test for any patch change.

   `vidorax-web` has no instrumented tests yet. Where a behaviour can only be proven inside a real WebView (profile
   isolation, request blocking), prove it on the device and record it. Add an `androidTest` setup only if it's cheap.
   Then the gate (§4).
5. **Manual tests:** every manual case of the package, in this order:
   - a debug build first;
   - then a **release build**, freshly installed;
   - for packages that change stored data or cookies (B12, B13, B14, B11, B20), a release build installed over the
     seeded 1.1.0 APK.

   Do it in English and Urdu, with the themes where screens changed. Save screenshots to
   `.claude/pr-evidence/faran-browser/<ID>-<case>.png` (not committed).
6. **Quick release check** (no full regression per package):
   - cold start with no crash or ANR;
   - a page opens;
   - "Video available" still appears on `https://www.w3schools.com/html/html5_video.asp`, and that download works;
   - the hls.js demo (§4 R3) still offers a quality;
   - no unexpected permission.

   Record it as "Regression: quick check; full R1–R18 at §7".
7. Docs:
   - the work log entry;
   - `docs/ARCHITECTURE.md`;
   - one line per package in a new `docs/HANDOFF.md` §4 entry "Browser engine — Faran packages" (next free number);
   - `PLAY_SUBMISSION.md` for B13.
8. Commit with the ID prefix. Push only as §5 says.

Long run: the chat may be compacted or resumed. Keep the work log current, so a resumed chat re-reads this prompt
and the log and continues at the first unfinished package without redoing anything.

## 4. Gate, upgrade check, regression

**Gate** (after every package; paste the totals into the work log):
```bash
npm test
npm run typecheck
npm run lint                                                                   # 0 errors, warnings ≤ 84
bash scripts/dev/gradle.sh :vidorax-media:testDebugUnitTest --rerun :vidorax-web:testDebugUnitTest --rerun
node --test scripts/patch-react-native-webview.test.mjs                        # every package
git diff --check
```
If `--rerun` looks suspiciously fast, confirm from the test result files that the tests really ran.

**Upgrade check** (packages that change stored data or cookies, and §7):
1. Install the 1.1.0 APK on a clean app and seed it (§0.6).
2. `adb install -r` your release APK.
3. Everything must still be there and still work: bookmarks, history, tabs, **the test cookie**
   (`https://httpbin.org/cookies`), App Lock, language, downloads.
4. The new data starts with sensible values.

`scripts/qa/seed_test1.sh` can help (`SEED_APK=<the 1.1.0 APK>`). If one of its taps misses on 1.1.0, add that data
by hand and say so in the log.

**Regression R1–R18** (once, at §7). Use `scripts/qa/regress.py`, `r8.sh` and `coldstart.sh` with your
`ANDROID_SERIAL`.

| # | Check | Pass when |
| --- | --- | --- |
| R1 | Cold start | No crash or ANR. Browser chrome no slower than the base (record seconds) |
| R2 | MP4 page | w3schools video page → download → plays |
| R3 | HLS | `https://hlsjs.video-dev.org/demo/?src=https%3A%2F%2Ftest-streams.mux.dev%2Fx36xhzz%2Fx36xhzz.m3u8` → a quality downloads and plays |
| R4 | Social | Public TikTok, Instagram reel and Facebook video (logged out) → offered → downloads |
| R5 | Refusals | YouTube refused (submit with **Enter**; confirm the toast on the screenshot); AES HLS refused |
| R6 | Pause / kill / resume | Pause → resume completes. Force-stop mid-download → reopen → resumes |
| R7 | Player | Play, seek, ±10 s, fullscreen, PiP, mini player |
| R8 | App Lock | `r8.sh`: PIN on return when on, none when off |
| R9 | Urdu and themes | Right-to-left, no English left on any screen you touched. System / Red / Dark |
| R10 | Upgrade | Over the seeded 1.1.0 APK: all data **and the test cookie** intact |
| R11 | DASH | `https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd` downloads and plays |
| R12 | Wi-Fi only | On, then `svc wifi disable` → "Waiting for Wi-Fi"; Wi-Fi on → continues |
| R13 | Tabs | 10 tabs → force-stop → restored. Sleeping tabs wake with their page |
| R14 | Detection with blocking | Ad + tracker blocking on (and JavaScript off on one test site): R2, R3, R4 and R11 still detect and download |
| R15 | Permissions and size | `apkanalyzer manifest permissions` = the base plus exactly the B13 four (and `MODIFY_AUDIO_SETTINGS` if used). APK size growth recorded |
| R16 | Speed | Load time of 3 news pages with blocking off vs on (3 runs each, record). Scrolling jank no worse (`dumpsys gfxinfo`) |
| R17 | Incognito leaves nothing | After closing the last incognito tab: no history, closed-tab entry, thumbnail or recents snapshot; `httpbin.org/cookies` shows no incognito cookie; normal tabs still have theirs |
| R18 | Profiles | A cookie set in profile A isn't visible in profile B or Guest. Switching back keeps A's tabs and cookie |

**Test pages:**
- Use `https://en.wikipedia.org`, `https://ur.wikipedia.org`, `https://example.com`, `https://httpbin.org/cookies`
  (with `/cookies/set?…` to set one), `https://httpbin.org/headers`, `https://browserleaks.com/geo`,
  `https://webcamtests.com` and `https://permission.site`.
- Pages with ads: news sites. For HTTPS-only and certificate cases: `http://neverssl.com`, `https://badssl.com`
  (`expired.badssl.com`, `self-signed.badssl.com`, `http.badssl.com`).
- Check each with `curl -sIL <url>` first, and note replacements.
- Local fixture pages work only on **debug** builds (release refuses cleartext), served at
  `http://fx.127.0.0.1.nip.io:<port>` with `adb reverse tcp:<port> tcp:<port>`.

**Emulator lessons** (also in `faran-opus.md`):
- `uiautomator dump` hangs while a page video plays. Use screenshots (`scripts/qa/shot.sh`).
- Type slowly after a focus tap.
- Deliver `am start -a android.intent.action.VIEW -d <url>` only after the browser is up.
- The emulator camera is a virtual scene, and the emulator has virtual GPS (`adb emu geo fix <lon> <lat>`).
- Grant and revoke runtime permissions with `adb shell pm grant|revoke com.vidorax.fast.videodownloader
  android.permission.CAMERA`.
- `adb shell dumpsys meminfo com.vidorax.fast.videodownloader` for memory.
- Simulate memory pressure with `adb shell am send-trim-memory com.vidorax.fast.videodownloader RUNNING_CRITICAL`.
- A stale "isn't responding" dialog under heavy load: tap Close app, restart, re-run the step, and record it.

## 5. Work log, commits, pull request

**Work log:** `docs/work-log/faran-browser.md`. It holds:
- the `BASE` and the baseline numbers;
- per package:
  - design and decisions;
  - files;
  - automated test totals;
  - a table of every manual case (PASS / FAIL / BLOCKED + note + screenshot name);
  - measurements (request-path timing, load times, memory);
  - the quick release check;
  - "Found, not fixed";
- the lists "Hooks for Hamza" (function, file, what it does), "Review of Hamza's native changes", "New dependencies"
  (name, version, licence, size), "New settings and defaults" and "New permissions" (only B13's).

**Push and PR:**
- If `BASE` was `origin/main`:
  - After the first finished package, push `faran/browser-engine`.
  - Open one PR into `main` titled "Faran · Browser engine (B3, B7, B11–B14, B17, B20)". Use the repo PR template,
    with a checklist of the 8 packages, and tick each package as it finishes.
  - List the evidence screenshots for the owner to attach; the in-app browser isn't signed in to GitHub.
- If `BASE` was the local `integration/final-check`, that branch isn't on GitHub yet, and pushing would publish it.
  So **commit locally and don't push**. The owner pushes after merging the 1.1.0 work.

## 6. The packages (in this order)

### B7 — Find in page (3 points)

Features: Find in Page (#66), Match Count (#67), Next/Previous Match (#68), Match Case (#69), Whole Word (#70),
Highlight Matches (#71).

**Today:** nothing. Android's `WebView.findAllAsync` / `findNext` / `setFindListener` / `clearMatches` exist natively,
but react-native-webview doesn't expose them.

**Build:**
1. **#66 Find in page:** Menu → "Find in page" (and `openFindInPage(tabId)` for Hamza's Ctrl+F) turns the address bar
   into a find bar: field, "3/12" count, ↑ ↓, options, close. Enter = next.
   - Closing the bar or navigating clears the matches.
   - Switching tabs keeps each tab's own query.
2. **#67 / #68 / #71:**
   - The count updates while typing (debounced).
   - The current match is scrolled into view, in a distinct colour.
   - All matches are highlighted.
3. **#69 Match case / #70 Whole word:** native `findAllAsync` is case-insensitive substring matching only. Choose and
   record one of:
   - **Hybrid:** native for the default mode; an injected matcher for the options. The matcher uses a TreeWalker over
     text nodes and highlights through the CSS Custom Highlight API (`CSS.highlights`, no DOM changes), so pages and
     detection aren't disturbed.
   - **Injected for every mode.**
4. **Urdu and Arabic:** without Match case, treat letter variants as equal (ی/ي, ک/ك, ہ/ه) and ignore diacritics
   (zer, zabar, pesh). Right-to-left bar.
5. Works in iframes where the native path allows. Very large pages (a long Wikipedia article) stay responsive: cap at
   1,000 highlights and show "1,000+".

**Automated:**
- The injected matcher on fixture HTML: case, whole word with punctuation and Urdu word boundaries, letter variants,
  diacritics, hidden text skipped.
- Count/index state machine.
- Debounce.
- Kotlin: find-listener mapping.

**Manual:**
- Wikipedia (English and Urdu): counts match the browser's own find, and next/previous wraps.
- Match case and whole word.
- An Urdu word with and without diacritics.
- Rotate with the bar open.
- Navigation clears it.
- A second tab keeps its own query.
- TalkBack reads the count.

### B12 — Privacy controls (4 points)

Features: Cookie Control (#112), Block Third-Party Cookies (#113), Do Not Track (#115), View Site Data (#130), Disable
JavaScript (#135), HTTPS-Only Mode (#124), Certificate Info (#125), Insecure Site Warning (#126).

**Today:**
- `webview-configuration.ts` holds the cookie rules:
  - one process-wide `CookieManager`;
  - `thirdPartyCookiesEnabled: true` for sign-in flows;
  - never the RN `incognito` prop;
  - `javaScriptEnabled: true`;
  - mixed content `never`.
- `src/browser/components/BrowserHeader/SecurityIndicator.tsx` shows secure / not secure.
- react-native-webview cancels SSL errors (`RNCWebViewClient.onReceivedSslError`), and the app shows its SSL failure
  page (`src/browser/services/browser-failure.service.ts`).

**Build:**
0. Create the **Privacy and security** and **Site settings** screens (routes in `src/app/(app)/`), reached from
   Settings → Privacy. Site settings has "All sites" and one page per site, and gets more rows from B13 and B14. The
   address bar's padlock opens a **site panel**: connection, permissions, cookies, site data.
1. **#112 Cookies:** Allow all (default, today) / Block third-party / Block all.
   - Per-site exceptions: Allow, Block, Clear on exit.
   - `CookieManager.setAcceptCookie` is process-wide, so per-site *first-party* blocking needs a design: for example,
     clear that site's cookies when its page loads and when it is left. Choose it, and record exactly what is and
     isn't blocked.
2. **#113 Third-party cookies:** apply `setAcceptThirdPartyCookies` per WebView, at each main-frame navigation, from
   the global setting plus the site's exception. Test with a fixture pair of hosts (a page embedding an iframe from
   another `*.127.0.0.1.nip.io` host that sets a cookie; debug build) and a real embedded widget. Record what breaks
   when blocked.
3. **#115 Do Not Track:**
   - At document start: `navigator.doNotTrack = "1"` and `navigator.globalPrivacyControl = true`.
   - `DNT: 1` and `Sec-GPC: 1` headers on main-frame loads the app starts.
   - Subresource headers aren't possible without re-fetching (don't); record that.
4. **#130 View site data:**
   - Sites with stored data: `WebStorage.getOrigins` (usage), plus cookie presence for visited hosts.
   - Per site: usage and **Clear data** (`WebStorage.deleteOrigin`, plus that site's cookies expired).
   - "Clear all site data", and `clearSiteData()` for Hamza's B10. `CookieManager` can't clear by time range: say so
     in his dialog's text.
5. **#135 JavaScript:** On (default) with per-site Off, through `javaScriptEnabled` per tab at navigation.
   - With JavaScript off, the app's injected scripts can't run either: page-side detection, find options and reader
     mode stop for that site, and only network detection remains.
   - Show that in the site panel, and prove a download still works from network detection.
6. **#124 HTTPS-only mode:** off by default.
   - Typed and linked `http://` main-frame navigations go to `https://` first.
   - If HTTPS fails, an interstitial: "This site doesn't support a secure connection" → *Continue to site* (plain
     HTTP, remembered for that site) / *Go back*.
   - Plain HTTP isn't an SSL bypass.
7. **#125 Certificate info:** the site panel shows:
   - secure / not secure;
   - issued to and by;
   - valid from / to;
   - SHA-256 fingerprint (`WebView.getCertificate()`, and its X.509 where the API level allows).

   Expose `getCertificateInfo(tabId)`.
8. **#126 Insecure site warning:**
   - HTTP pages show "Not secure" in red.
   - Focusing a password or card field on HTTP shows a warning.
   - SSL errors keep failing closed. Improve the error page: what happened, *Go back*, no "proceed". Never call
     `handler.proceed()`.

**Automated:**
- Cookie-rule resolution: global, then site, then incognito (stub).
- Third-party decision per navigation.
- The HTTPS upgrade decision: typed, link, redirect loop, exception, localhost/fixture hosts.
- The certificate mapper.
- Site-data aggregation.
- The JS-off decision.
- Kotlin: header building, certificate fields.

**Manual:**
- `httpbin.org/cookies/set?x=1` → block → gone; exceptions.
- The third-party fixture pair and a real embed, with blocking on/off.
- DNT: `https://httpbin.org/headers` shows `Dnt: 1` and `Sec-Gpc: 1` for loads the app starts, and a fixture page
  prints `navigator.doNotTrack` / `navigator.globalPrivacyControl`.
- Site data list and clear.
- JS off on one site (the page changes; the download still works through the network).
- HTTPS-only with `http://neverssl.com` (interstitial) and `http://example.com` (upgrades).
- Certificate panel on wikipedia.org.
- `expired.badssl.com` and `self-signed.badssl.com`: blocked with the clear page, no way through.
- `http.badssl.com` login form warning.
- Upgrade: the test cookie survives.

### B13 — Site permissions (3 points)

Features: Site Permissions (#116), Location Permission (#117), Camera and Mic Permission (#118), Notification
Permission (#119), Pop-up Blocker (#120).

**Today:**
- `geolocationEnabled: false`.
- The app declares no camera, microphone or location permission, so sites can't get them.
- react-native-webview's `RNCWebChromeClient` would grant **every** site automatically once the Android permission
  exists: `onGeolocationPermissionsShowPrompt` calls `invoke(origin, true, false)`, and `onPermissionRequest`
  grants the resources. There is no per-site choice.
- Pop-ups: `setSupportMultipleWindows` + `onOpenWindow` → `src/browser/navigation/popup-navigation.service.ts` opens
  them as browser tabs.

**Build:**
1. **#116 Site permissions:**
   - Per site: Location, Camera, Microphone, Notifications, Pop-ups (plus B12's cookies/JS and B14's ads/autoplay):
     Ask (default) / Allow / Block.
   - "All sites" lists sites with a decision; Reset per site and Reset all.
   - Stored in the app's SQLite (§1 migration rules).
2. **The site prompt:**
   - When a page asks, a bottom sheet says "<host> wants to use your camera / microphone / location": Allow / Don't
     allow, with "Remember for this site" on by default.
   - Only after Allow does the app request the Android runtime permission, with a short reason first.
   - If Android denies it, the site is told no, and the panel explains how to enable it in Android settings.
   - Hook this into the chrome client through the patch (§1 patch rules), replacing the auto-grant.
3. **#117 Location:**
   - `geolocationEnabled` on, gated per site.
   - Approximate vs precise follows the Android 12+ dialog.
   - An in-app disclosure before the first Android prompt (Play's location rule).
   - Never in the background; nothing stored by the app.
4. **#118 Camera and microphone:**
   - Grant only the requested resources (`RESOURCE_VIDEO_CAPTURE` / `RESOURCE_AUDIO_CAPTURE`).
   - A red "in use" dot in the address bar while active.
   - Leaving the page or closing the tab ends access.
   - `RESOURCE_PROTECTED_MEDIA_ID` stays as today.
   - Keep page "take a photo" working (§1 camera seam).
5. **#119 Notifications:** Android WebView has no Web Notifications or Push.
   - Add a small document-start shim for `Notification` / `Notification.requestPermission`, using the same site
     prompt.
   - Allowed sites can show notifications **while their tab is open**. The app posts them through `expo-notifications`
     with the site name; a tap opens that tab.
   - At most 3 per minute per site; a global "Allow sites to ask" switch.
   - Push when the site is closed isn't possible (#253 is out of scope). Say so in the panel.
6. **#120 Pop-up blocker:** on by default.
   - `window.open` without a user gesture is blocked.
   - Detect it with a document-start wrapper (`navigator.userActivation.isActive`), and show a bar "Pop-up blocked ·
     Show · Always allow on this site".
   - Allowed sites keep today's behaviour (a new tab). Count per page.
7. **Play:**
   - Add the four permissions (and `MODIFY_AUDIO_SETTINGS` if WebRTC needs it) to `AndroidManifest.xml`.
   - In `PLAY_SUBMISSION.md`, write the Data safety answers (camera, microphone and location are passed to websites
     the user allows, not collected or stored by VidoraX) and the in-app location disclosure text.

**Automated:**
- Permission decisions: ask/allow/block × remembered × Android granted/denied × incognito (asks every time, nothing
  remembered).
- The notification shim's rate limit.
- The pop-up gesture decision.
- Kotlin: the resource mapping, and the patch's chrome-client hook.

**Manual:**
- `https://permission.site` for every permission: allow, block, remember, reset.
- Location with `adb emu geo fix`, on browserleaks.
- Camera and mic on `https://webcamtests.com`: emulator virtual camera; for the mic, boot the emulator once
  **without** `-no-audio`, and if there is still no audio input, mark it BLOCKED and test on a real phone.
- Android-level denial ("Don't allow" in the system dialog).
- Notifications from a fixture page (allowed / blocked / rate limit / tap opens the tab).
- Pop-ups: a non-gesture `window.open` is blocked with the bar; a gesture one opens.
- Page file input: "take a photo" before and after granting `CAMERA`.
- R15: only the expected permissions.

### B3 — Tab sound and sleep (3 points)

Features: Mute Tab (#8), Tab Volume (#220), Audio Indicator (#283), Tab Sleeping (#15), Memory Monitor (#190).

**Today:**
- `MAX_OPEN_TABS` 10 and `MAX_MOUNTED_WEBVIEWS` 2 (`src/browser/tabs/constants.ts`, `mount-pool.ts`).
- `setWebViewActive(viewTag, active)` calls `onResume` / `onPause` and suspends network observation for the parked
  WebView.
- Renderer crashes are handled (`onRenderProcessGone`, `src/browser/hooks/useBrowserEngineEvents.ts`).
- The detection script already listens to page media (`src/media-detection/observers/injected-script.ts`, e.g.
  `play`).

**Build:**
1. **#283 Audio indicator:**
   - A speaker icon on the tab card and in the address bar while a tab plays sound (media `play`, `pause`, `ended`,
     `volumechange` and muted state).
   - Reuse the detection script's events where possible, rather than a second set of listeners.
2. **#8 Mute:**
   - Mute / unmute from the icon, the tab's menu and the switcher.
   - Inject at document start: every media element is muted (including new ones, via `MutationObserver`); Web Audio
     goes through a gain node the shim controls.
   - Survives navigation within the tab; per tab, not per site.
   - Record what can't be muted (e.g. cross-origin iframes).
3. **#220 Tab volume:** a 0–100 % slider per tab, using the same shim (`volume` on elements, the gain on Web Audio).
4. **#15 Tab sleeping:** "Sleep inactive tabs after 5 / 15 (default) / 30 / 60 min / Never".
   - A sleeping tab's WebView is released (the `EVICTED` state) to free memory, and shows "Sleeping".
   - Waking reloads the page and restores the scroll position (`src/browser/scroll/scroll-position.service.ts`).
   - Never sleep a tab that is playing sound, recording (camera/mic), or holds a typed, unsent form (an injected
     "dirty" flag).
   - Android `onTrimMemory` at `RUNNING_LOW` or below puts background tabs to sleep at once.
   - `setTabSleepAggressive()` for Hamza's Battery saver.
5. **#190 Memory monitor:** a screen from the tab switcher's menu showing:
   - the app's memory (`Debug.MemoryInfo` / `ActivityManager`);
   - the device's available memory;
   - live, parked and sleeping tabs.

   "Free memory now" sleeps every background tab. The WebView renderer is a separate process the app can't measure:
   say so, without inventing per-tab numbers.

**Automated:**
- The sleep decision: timers, audio, recording, dirty form, trim levels.
- The mute/volume shim on fixture media (elements added later, Web Audio).
- The indicator state machine.
- Kotlin: memory info mapping, trim-level mapping.

**Manual:**
- Two tabs with sound (a video page and a radio page): icons, mute, volume.
- Navigation within a muted tab stays muted.
- 6 tabs, sleep after 5 min → `dumpsys meminfo` before/after (record) → wake keeps the scroll.
- A tab with a half-filled form doesn't sleep.
- `am send-trim-memory … RUNNING_CRITICAL` → background tabs sleep, no crash.
- Renderer crash: load `chrome://crash` in the WebView from a debug-only hook or WebView DevTools (the address bar's
  URL policy blocks it) → the tabs recover.

### B14 — Ad, tracker and site blocking (6 points)

Features: Ad Blocker (#121), Tracker Blocker (#114), Block Autoplay (#187), Autoplay Control (#218), Site Blocker
(#276), Site Time Limit (#277), Focus Mode (#278).

**Today:**
- The patch's "observe requests in `shouldInterceptRequest`" hook reports requests to `NetworkMediaObserver.kt`, but
  never blocks.
- Autoplay already needs a user tap (`mediaPlaybackRequiresUserAction: true`).

**Build:**
1. **Filter lists:**
   - Bundle EasyList (ads) and EasyPrivacy (trackers). They're licensed under CC BY-SA 3.0 (or GPLv3): keep the list
     files under their licence, and show the attribution in About → Open-source licences.
   - Record the list version and date. No list whose licence forbids commercial use (e.g. CC BY-NC).
   - Lists update only with app updates; no download.
2. **Matcher (Kotlin):**
   - Compile the lists into a compact form at build time or at first start, off the main thread. For example, a
     domain hash set for `||domain^` rules plus a small token index for the URL-pattern rules (`$third-party`,
     `$domain=`, `$script`, `$image`, …), with `@@` exceptions honoured.
   - Cosmetic `##` rules: generic ones as one injected stylesheet, or skip them. Record which.
   - **Measure** the time per request on the emulator (aim for well under 0.1 ms) and the memory, and record both.
3. **#121 / #114 Blocking:**
   - The patch hook returns an empty response for blocked subresources. Never block main-frame navigations.
   - **Never block** what `NetworkMediaClassifier` marks as the page's media, or the requests detection and downloads
     need.
   - Ads and trackers each have a switch. Defaults: tracker blocking **on**, ad blocking **off**, because a page's
     video player can depend on its ads. The user turns ad blocking on. Record any site that breaks, and keep R14
     passing.
   - A shield in the address bar shows the count blocked on this page; "Turn off on this site" adds an exception.
4. **#187 Block autoplay / #218 Autoplay control:**
   - Global: Block (default, today) / Allow, plus a per-site exception (`mediaPlaybackRequiresUserAction` per tab, set
     at navigation).
   - Verify whether muted autoplay is blocked today, and record it.
   - `setAutoplayBlockedForDataSaver()` for Hamza's Data saver.
5. **#276 Site blocker:**
   - The user's list of blocked sites (host or whole domain).
   - Main-frame navigations to them, redirects and pop-ups included, show a "You blocked this site" page with
     *Unblock* (asks the App Lock PIN when App Lock is on).
6. **#277 Site time limit:**
   - Daily minutes per site, counting only while the site is in the active, visible tab with the app in front.
   - At the limit: the blocked page until local midnight, with one "5 more minutes".
   - Survives restart and time-zone changes.
7. **#278 Focus mode:**
   - A focus session (25 / 50 min or custom). During it:
     - the user's "distracting sites" are blocked;
     - site notifications (B13) are held;
     - the start page shows the remaining time.
   - It can end early, and survives restart (the end time is stored).

**Automated:**
- The Kotlin matcher against a fixture subset of the real lists: domain, pattern, exception, third-party,
  `$domain=`, resource types.
- The media never-block guard.
- Timing over 10,000 URLs.
- Site-blocker matching (subdomains, redirects).
- Time-limit accounting (foreground only, midnight, time-zone change, restart).
- The focus session state.

**Manual:**
- 3 news sites with blocking off/on: count, load time and data (record).
- A tracker test page (e.g. `https://d3ward.github.io/toolz/adblock`).
- R14: detection and download on w3schools, hls.js, Dailymotion, Facebook with blocking on.
- "Turn off on this site".
- Autoplay on a news video, plus the exception.
- Block a site; reach it by a redirect and a pop-up.
- A 1-minute time limit → blocked → 5 more minutes → blocked.
- Focus mode across a restart.
- Urdu.

### B17 — Capture, print and PDF (5 points)

Features: Screenshot (#174), Full Page Capture (#175), Save as PDF (#176), Print (#177), Save Page Offline (#178), PDF
Viewer (#264), PDF Open Choice (#265), Download Images (#280).

**Today:**
- Web downloads are routed in `modules/vidorax-web/.../network/RiskyDownloads.kt` (`WebDownloadRoute`): a video goes
  to detection, a risky file to the H17 warning, and **everything else (PDFs too) straight to Android's
  DownloadManager**.
- Link long-press handles links only (`src/browser/hooks/useBrowserLongPressActions.ts`, `isActionableLink`).
- react-native-webview ships a FileProvider (`${applicationId}.fileprovider`). The library shares files through the
  media contract's `share(ids)`.

**Build:**
1. **#174 Screenshot:**
   - Menu → Screenshot captures the visible page (not the app chrome).
   - Saved to `Pictures/VidoraX` through MediaStore (no permission on Android 10+; check `minSdkVersion` and use share
     only where saving would need a permission). Share is offered too.
   - Expose `captureVisiblePage(tabId)`. If Hamza's `snapshotWebView` is in your branch, build on it rather than
     writing a second capture path.
2. **#175 Full page capture:** the whole page as one image. Choose between:
   - **Stitching** viewport captures while scrolling: no global cost.
   - **`WebView.enableSlowWholeDocumentDraw()`**: slows *every* WebView, so it's only acceptable if measured as
     harmless.

   Cap the height (e.g. 20,000 px) with a clear message. Fixed headers aren't repeated in every tile.
3. **#177 Print and #176 Save as PDF:** `PrintManager` with `webView.createPrintDocumentAdapter(title)`.
   - "Save as PDF" opens the same system screen with the PDF printer chosen.
   - No permission. Urdu pages print correctly.
4. **#178 Save page offline:**
   - `WebView.saveWebArchive` → MHTML in app storage, with an **Offline pages** list (title, site, date, size; open,
     share, delete).
   - Opened in a viewer WebView with **JavaScript off, no bridge, no injected scripts**, and file access limited to
     that folder.
   - Expose `savePageOffline(tabId)` for Hamza's reading list.
5. **#264 PDF viewer:**
   - Opens PDFs in the app: Android `PdfRenderer`, with pages rendered on demand, pinch/double-tap zoom, a page
     indicator, jump to page and share.
   - Password-protected or broken PDFs → "Open with another app".
   - Large PDFs (200 pages) stay smooth: render visible pages only, plus a bitmap cache limit.
6. **#265 PDF open choice:** a new `WebDownloadRoute` for PDFs.
   - The user picks *Open in VidoraX* / *Open with another app* / *Download*, with "Always do this" in Privacy and
     security → PDFs.
   - The manifest's existing `VIEW */*` query makes "Open with" possible.
7. **#280 Download images:**
   - Long-press on an image: Save image / Open image in new tab / Copy image link / Share image. Use the WebView's
     hit test or the injected long-press script.
   - Saved with the page's Referer and cookies to `Pictures/VidoraX`.
   - Blocked for `data:` URIs over a size cap, and for private/local hosts (the app's URL rules).
   - A toast with *Open*.

**Automated:**
- The PDF route decision (MIME, `Content-Disposition`, extension, "always" choice).
- Stitching geometry (overlap, fixed header, cap).
- The offline-pages repository.
- Image-save filename and MIME rules.
- Kotlin: the route, print-adapter wiring, `PdfRenderer` paging logic (JVM-testable parts).

**Manual:**
- A screenshot of Wikipedia; a full page of a long article (record its height and time).
- Print to PDF in English and Urdu (open the PDF).
- Save offline → airplane mode → opens from the list.
- An offline page with scripts doesn't run them.
- A PDF link → the choice → the in-app viewer (a 1-page and a 200-page PDF); Open with; Download.
- Long-press save of a JPEG, a PNG and a WebP → in Files / Photos.
- Image save on an HTTP page.
- Urdu.

### B11 — Incognito (6 points) — built together with B20

Features: Open in Incognito (#52), Incognito Tab (#104), Incognito Lock (#105), Block Screenshots (#106), Incognito
Download Notice (#107), Incognito Theme (#108), Wipe on Close (#109), Incognito Search Engine (#111).

**Today:**
- Incognito is forbidden on purpose: RN's `incognito` prop calls `setIncognito`, which clears the **global** cookie
  jar (`webview-configuration.ts`).
- `androidx.webkit` 1.14.0 is on the classpath: the Profile API (`ProfileStore`, `WebViewCompat.setProfile`,
  `WebViewFeature.MULTI_PROFILE`).
- The patch already has a hook that "reports WebView creation before any load". That is where a profile can be set
  before the first load.
- App Lock is in `src/security/app-lock/` (PIN, `biometric-unlock.ts`); private downloads exist (`src/screens/private`).

**Build:**
1. **Storage apart (B11 + B20):**
   - Every incognito tab's WebView uses one WebView profile, e.g. `vidorax-incognito`, set right after creation and
     before any load. It has its own cookies, storage, cache and service workers.
   - Check `WebViewFeature.isFeatureSupported(MULTI_PROFILE)` and record the AVD's WebView version.
   - Unsupported devices: incognito is **not offered**, with a short reason. Never fall back to a mode that shares or
     clears the normal cookie jar.
   - Normal tabs stay on the default profile, so existing sessions are untouched.
   - The mount pool must never reuse a WebView across profiles.
2. **#104 Incognito tab:**
   - "New incognito tab" in the menu and the switcher (its own section).
   - No history, closed-tab entry, thumbnail, suggestions recording or session restore: `shouldPersistForTab` returns
     `false`, and the tab envelope never stores incognito tabs.
   - Third-party cookies blocked by default there.
3. **#52 Open in incognito:** link long-press → "Open in incognito tab".
4. **#109 Wipe on close:**
   - Closing the last incognito tab destroys their WebViews and deletes the profile (`ProfileStore.deleteProfile`,
     only when no WebView uses it).
   - After process death, the leftover profile is deleted at the next start.
   - "Close all incognito tabs" sits in the switcher, and in a notification while incognito tabs exist, like other
     browsers.
5. **#106 Block screenshots:** on by default.
   - `FLAG_SECURE` on the window while an incognito tab is visible, which also blanks the recents preview.
   - Off again in normal tabs.
   - Native call; no permission.
6. **#105 Incognito lock:** off by default.
   - After the app was left, incognito tabs show a lock screen until biometric or PIN unlock. Reuse App Lock's
     biometric and PIN flow.
   - Works with App Lock both on and off.
7. **#107 Download notice:** the first download from an incognito tab says "Downloads stay in your library after you
   close incognito tabs", with an option to save to **Private** (the existing private downloads) and "Don't show
   again".
8. **#108 Incognito theme:** dark incognito chrome (address bar, toolbar, switcher section) in every app theme, with
   an incognito icon. Accessible contrast.
9. **#111 Incognito search engine:** "Same as normal tabs" (default) or another engine, through Hamza's
   `getSearchEngine()` (§1 if missing).

**Automated:**
- `shouldPersistForTab` for incognito.
- The envelope never stores incognito tabs.
- Profile lifecycle: create, reuse, delete after the last tab, leftover cleanup, never across profiles.
- `FLAG_SECURE` state per visible tab.
- The lock state machine.
- The notice rules.
- Kotlin: profile name mapping and the feature check.

**Manual:**
- Set a cookie with httpbin in a normal tab → an incognito tab doesn't see it → the normal tab still does
  (R17/R18).
- A cookie set in incognito is gone after closing.
- Force-stop with incognito tabs open → next start: none restored, profile deleted.
- Screenshot blocked (`adb exec-out screencap` shows black; the recents preview is blank).
- Lock with biometric (`adb -e emu finger touch 1` after enrolling a fingerprint on the AVD) and with PIN.
- The download notice and Save to Private.
- Theme in Red/Dark/System.
- Urdu.
- The search engine choice.

### B20 — Profiles, guest and backup (4 points) — built together with B11

Features: Multiple Profiles (#206), Switch Profile (#207), Guest Mode (#208), Backup and Restore (#209), Export Data
(#210), Move Tab to New Window (#16).

**Today:**
- Settings has backup/import and reset for **settings only** (`src/store/settings/backup.ts`,
  `src/screens/settings/backup-reset/`).
- History, bookmarks and recent searches live in the app's SQLite through `src/storage/repositories/`.

**Build:**
1. **#206 Profiles:**
   - Up to 4 profiles (name, colour, initial). Each has its own WebView profile (cookies, storage, cache), browser
     data (history, bookmarks with Hamza's folders/notes, reading list, notes, highlights, recent searches), site
     settings and tabs.
   - App-wide things stay shared: language, theme, App Lock, downloads and the library.
   - The existing data becomes the default profile without moving anything (the default WebView profile).
   - Add a profile id through the repositories and the tab envelope (§1 rules); old rows belong to the default
     profile.
2. **#207 Switch profile:**
   - From the switcher header avatar and Settings.
   - Switching saves the current profile's tabs, destroys its WebViews, and opens the other profile's tabs.
   - Deleting a profile asks first, then removes its data and its WebView profile.
3. **#208 Guest mode:**
   - A temporary profile with a clean browser. While in guest mode the Library, Downloads, Private and Settings tabs
     are hidden, and leaving guest asks for the App Lock PIN when App Lock is on. The owner's data must never show to
     a guest.
   - Everything is wiped when guest mode ends, and after process death at the next start.
4. **#209 Backup and restore:**
   - One `.vidorax-backup` file (JSON, versioned) per profile or for all profiles. It holds:
     - bookmarks (with folders, tags, notes);
     - history;
     - the reading list, notes and highlights;
     - search settings and shortcuts;
     - site settings;
     - user scripts;
     - the existing settings backup.

     It never holds cookies, passwords, cache, the private vault or videos.
   - Missing sections (e.g. Hamza's features not merged yet) are skipped.
   - Restore shows the counts, then *Merge* or *Replace*.
   - Saved and opened through the system file picker.
   - Warn that the file contains browsing history.
5. **#210 Export data:** an "Export data" screen collects:
   - the full backup;
   - bookmarks as HTML (Hamza's #85, if it's in your branch);
   - history as CSV (Hamza's #103, if it's in your branch).
6. **#16 Move tab to new window:**
   - Each profile is a *window* (its own tab set). "Move to another window" moves a tab into another profile's tab
     set, keeping its URL (not its session, since cookies are per profile; say so).
   - A real second Android window, side by side, would need a second React root. Research it; if it can't be done
     safely, record it as BLOCKED with the reason.

**Automated:**
- Repository scoping by profile (every query).
- Migration of old rows to the default profile, run twice.
- Envelope per profile.
- Guest wipe and the hidden tabs.
- Backup serializer / parser: versioned, missing sections, a malformed file refused safely, merge vs replace, Urdu
  text, a 5,000-row history.
- Profile delete.

**Manual:**
- Two profiles with different httpbin cookies (R18).
- Switch with 10 tabs each.
- Delete a profile.
- Guest: no Library or Downloads; leaving asks for the PIN; afterwards nothing remains.
- Backup on one install → restore on a clean install (merge and replace).
- Export files open in a browser and a spreadsheet.
- Move a tab between profiles.
- Upgrade from 1.1.0: all data in the default profile and the session intact.
- Urdu.

## 7. Finish

When all 8 packages are done:
1. Full gate on the final head; the upgrade check; R1–R18 (§4) on a fresh release build, installed over the seeded
   1.1.0 APK; one real phone if available (permissions, camera, fingerprint, print). Record the totals.
2. The work log is complete:
   - every manual case is PASS or BLOCKED with a reason, and no `CHECK` is left unconfirmed;
   - the lists "Hooks for Hamza", "Review of Hamza's native changes", "New dependencies", "New settings and
     defaults" and "New permissions";
   - `docs/ARCHITECTURE.md`, the HANDOFF entry and `PLAY_SUBMISSION.md` (B13's declarations) are current.
3. **Client checklist ticks:**
   - In the work log, a table: feature # → Done / Already present / BLOCKED → evidence.
   - Copy `~/Downloads/VidoraX-Client-APK/VidoraX-Feature-Checklist-1.1.0.xlsx` to
     `~/Downloads/VidoraX-Client-APK/VidoraX-Feature-Checklist-browser-faran.xlsx`. Never edit the original.
   - In the copy (openpyxl, keeping all formatting, the conditional formats and the ✔/✘ dropdown):
     - set column F to ✔ for each Done feature, with a short note in column I;
     - update the Summary sheet's Browser and Total counts;
     - leave *Checklist* as the active sheet.
4. **Final message to the owner:**
   - A table of the 8 packages: status, commits, tests added, manual cases passed, measurements (blocking speed and
     savings, memory, capture times).
   - Everything BLOCKED, with reasons.
   - Decisions; new settings and their defaults; new dependencies (licence, size); the filter lists' versions.
   - The four new permissions, with the **Play Console steps** for their Data safety answers and the location
     disclosure.
   - Hooks for Hamza.
   - "Found, not fixed".
   - Branch state: pushed with the PR link, or local only.
