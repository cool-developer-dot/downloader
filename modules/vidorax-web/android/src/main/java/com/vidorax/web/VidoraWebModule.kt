package com.vidorax.web

import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.security.NetworkSecurityPolicy
import android.view.ActionMode
import android.os.Environment
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import com.facebook.react.bridge.ReactContext
import com.reactnativecommunity.webview.RNCWebView
import com.reactnativecommunity.webview.RNCWebViewHooks
import com.reactnativecommunity.webview.RNCWebViewModule
import com.reactnativecommunity.webview.RNCWebViewWrapper
import com.vidorax.web.blocking.ContentBlocker
import com.vidorax.web.blocking.ContentBlocking
import com.vidorax.web.display.LayerPaint
import com.vidorax.web.display.PageLayout
import com.vidorax.web.fonts.BundledFonts
import com.vidorax.web.imagetext.ImageText
import com.vidorax.web.keys.VidoraKeyChannel
import com.vidorax.web.performance.AppTraffic
import com.vidorax.web.performance.ImageBlocking
import com.vidorax.web.performance.PowerSaving
import com.vidorax.web.performance.WebViewCache
import com.vidorax.web.memory.AppMemory
import com.vidorax.web.navigation.ForwardEdge
import com.vidorax.web.navigation.NavigationMode
import com.vidorax.web.navigation.ScrollSpeedTouch
import com.vidorax.web.navigation.WebHistoryWindow
import com.vidorax.web.network.DnsPrefetcher
import com.vidorax.web.network.DownloadFileNames
import com.vidorax.web.network.NetworkMediaObserver
import com.vidorax.web.network.RiskyDownloads
import com.vidorax.web.network.ServiceWorkerRequests
import com.vidorax.web.network.WebDownloadRoute
import com.vidorax.web.privacy.SitePrivacy
import com.vidorax.web.profiles.IncognitoProfiles
import com.vidorax.web.profiles.WebProfiles
import com.vidorax.web.security.LockedWindows
import com.vidorax.web.security.SecureWindow
import com.vidorax.web.apps.AppLinks
import com.vidorax.web.devtools.RemoteDebugging
import com.vidorax.web.draw.DrawingExport
import com.vidorax.web.print.PagePrint
import com.vidorax.web.capture.FullPageCapture
import com.vidorax.web.offline.OfflinePageActivity
import com.vidorax.web.offline.OfflinePages
import com.vidorax.web.pdf.PdfDocuments
import com.vidorax.web.pdf.PdfFiles
import com.vidorax.web.keyboard.UrduKeyboards
import com.vidorax.web.widget.QrWidget
import com.vidorax.web.widget.SearchWidget
import com.vidorax.web.devtools.SiteCookies
import com.vidorax.web.scanner.QrScanner
import com.vidorax.web.share.QrImage
import com.vidorax.web.selection.SelectionMenu
import com.vidorax.web.shortcuts.BookmarkShortcuts
import com.vidorax.web.selection.SelectionMenuCallback
import com.vidorax.web.window.BrowserWindowRecord
import com.vidorax.web.window.BrowserWindows
import com.vidorax.web.snapshot.WebViewSnapshots
import com.vidorax.web.startpage.StartPageImages
import com.vidorax.web.startpage.StartPagePhotoContract
import expo.modules.kotlin.Promise
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.io.File
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val ON_NETWORK_MEDIA = "onNetworkMedia"
private const val ON_WEB_DOWNLOAD = "onWebDownload"
// A download that went to Android's DownloadManager at once: JS ends the loading state of the tab that asked for it.
private const val ON_SYSTEM_DOWNLOAD = "onSystemDownload"
private const val ON_SHARED_TEXT = "onSharedText"
private const val ON_CAPTURED_KEY = "onCapturedKey"
private const val ON_BROWSER_WINDOW = "onBrowserWindow"
private const val ON_SELECTION_ACTION = "onSelectionAction"
private const val ON_SHORTCUT_OPEN = "onShortcutOpen"
// B11 #107: a download from an incognito tab that went to Android's DownloadManager (JS shows the notice).
private const val ON_INCOGNITO_DOWNLOAD = "onIncognitoDownload"
private const val ON_SEARCH_WIDGET = "onSearchWidget"
private const val ON_QR_WIDGET = "onQrWidget"
private const val PDF_HINT = "pdf"

// react-native-webview's own download defaults (RNCWebViewManagerImpl).
private const val DOWNLOADING_MESSAGE = "Downloading"

// B14: "Allow ads on this site" entries taken from JS (the settings list is capped lower).
private const val MAX_ALLOWED_SITES = 1000
/** Design 5: blocked requests per day (epoch day → count), the last 7 days only. */
private const val BLOCKED_TALLY_PREFS = "vidorax_blocked_tally"
private val INVALID_FILE_NAME_CHARS = Regex("[\\\\/%\"]")

/** Contract: modules/vidorax-web/src/VidoraWeb.types.ts. */
class VidoraWebModule : Module() {
  private val networkObserver = NetworkMediaObserver { observations ->
    sendEvent(ON_NETWORK_MEDIA, mapOf("observations" to observations))
  }

  @Volatile private var hasWebDownloadListeners = false
  @Volatile private var hasSharedTextListeners = false
  @Volatile private var hasShortcutListeners = false

  // B17 #265: PDF downloads go to JS for the open choice while this is on (setPdfChoiceEnabled).
  @Volatile private var pdfChoiceEnabled = false

  // B24 #65: a search-widget tap while JS was not listening, handed out by consumeSearchWidgetTap.
  @Volatile private var hasSearchWidgetListeners = false
  @Volatile private var unclaimedSearchWidgetTap = false

  // #30: the same for the QR widget (consumeQrWidgetTap).
  @Volatile private var hasQrWidgetListeners = false
  @Volatile private var unclaimedQrWidgetTap = false

  // B9 #87: a bookmark shortcut tapped while JS was not listening, handed out by consumeShortcutUrl.
  private val unclaimedShortcutUrl = AtomicReference<String?>(null)

  // A link shared while JS was not listening, handed out by consumeSharedText.
  private val unclaimedSharedText = AtomicReference<String?>(null)

  // B1: JPEG encoding of tab previews, off the main thread; one at a time is plenty (≤ 1 per tab switch).
  private val snapshotEncoder: ExecutorService by lazy { Executors.newSingleThreadExecutor() }

  // B6 #55: DNS lookups ahead of a likely page load.
  private val dnsPrefetcher by lazy { DnsPrefetcher() }

  // B8: the app's items in the text-selection menu (from JS), used only while JS listens to onSelectionAction.
  private val selectionMenu = AtomicReference<SelectionMenu.Config?>(null)
  @Volatile private var hasSelectionListeners = false

  // B21 #245: the system Photo Picker (or document picker) for the start page's background.
  private lateinit var startPagePhotoLauncher: AppContextActivityResultLauncher<StartPagePhotoContract.Request, android.net.Uri?>
  private lateinit var voiceSearchLauncher: AppContextActivityResultLauncher<com.vidorax.web.voice.VoiceSearchContract.Request, String?>

  // App Lock: no sheet or dialog stays in front of the PIN screen.
  private val lockedWindows = LockedWindows { appContext.currentActivity }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  // B16 #272: the bundled Nastaliq font for pages (one fixed address; see BundledFonts).
  private val bundledFonts = BundledFonts { appContext.reactContext?.applicationContext?.assets?.open(BundledFonts.ASSET_PATH) }

  // B14 #121 / #114: ad and tracker blocking (rules from JS ahead of time; bundled lists read natively).
  private val contentBlocking = ContentBlocking(
    { name -> appContext.reactContext?.applicationContext?.assets?.open(name) },
    tally = com.vidorax.web.blocking.BlockedTally(
      object : com.vidorax.web.blocking.BlockedTally.Store {
        private fun prefs() = appContext.reactContext?.applicationContext
          ?.getSharedPreferences(BLOCKED_TALLY_PREFS, Context.MODE_PRIVATE)

        override fun load(): Map<Long, Int> =
          prefs()?.all.orEmpty().mapNotNull { (key, value) -> key.toLongOrNull()?.let { day -> day to ((value as? Int) ?: 0) } }.toMap()

        override fun save(days: Map<Long, Int>) {
          val prefs = prefs() ?: return
          prefs.edit().clear().apply { days.forEach { (day, count) -> putInt(day.toString(), count) } }.apply()
        }
      },
    ),
  )

  private val webViewHooks = object : RNCWebViewHooks.Listener {
    // B20: a new WebView joins the active browser profile before react-native-webview sets it up.
    override fun beforeWebViewSetup(webView: RNCWebView) {
      WebProfiles.apply(webView)
    }

    // B11: an incognito tab's WebView (its webProfile prop) joins the live incognito profile, never the active one.
    // An unknown name leaves it in the active profile; JS checks getWebViewProfileName before loading and closes it.
    override fun beforeWebViewSetupInProfile(webView: RNCWebView, webProfile: String) {
      val joined = IncognitoProfiles.apply(webView, webProfile)
      if (!joined) WebProfiles.apply(webView)
      android.util.Log.d("VidoraWeb", "B11 webProfile prop received; incognito profile joined=$joined")
    }

    override fun onWebViewCreated(webView: RNCWebView) {
      ServiceWorkerRequests.install()
    }

    override fun observeRequest(view: WebView?, request: WebResourceRequest) {
      networkObserver.observe(view, request)
    }

    // Network threads, right after observeRequest (so detection has already seen the request).
    override fun interceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
      return bundledFonts.intercept(request.url, request.method) ?: contentBlocking.intercept(view, request)
    }

    override fun onDownloadStart(
      webView: RNCWebView,
      url: String,
      userAgent: String?,
      contentDisposition: String?,
      mimeType: String?,
      contentLength: Long,
    ): Boolean {
      // B11: every download from an incognito tab is claimed here, so it never falls through to react-native-webview's
      // own DownloadManager path (WebView's default cookie jar).
      val incognito = IncognitoProfiles.nameOf(webView)
      if (incognito != null && isHttpUrl(url)) {
        return startIncognitoDownload(webView, incognito, url, userAgent, contentDisposition, mimeType, contentLength)
      }
      if (!isHttpUrl(url)) {
        return false
      }
      val route = WebDownloadRoute.of(url, mimeType, contentDisposition)
      // Formats guide part 6: an always-protected file is never downloaded, with or without anyone listening.
      if (route == WebDownloadRoute.Protected && !hasWebDownloadListeners) {
        return true
      }
      val pdfChoice = route == WebDownloadRoute.System && pdfChoiceEnabled && PdfFiles.isPdf(url, mimeType, contentDisposition)
      // Every other file goes to DownloadManager here, under the name the site gives (DownloadFileNames), not the
      // one react-native-webview's URLUtil.guessFileName would make (`song.mp3` → `song.bin`).
      if (route == WebDownloadRoute.System && !(pdfChoice && hasWebDownloadListeners)) {
        sendEvent(ON_SYSTEM_DOWNLOAD, mapOf("viewTag" to RNCWebViewWrapper.getReactTagFromWebView(webView)))
        return startSystemDownload(url, userAgent ?: webView.settings.userAgentString, contentDisposition, mimeType)
      }
      if (!hasWebDownloadListeners) {
        return false
      }
      // Videos go to the detection pipeline, app or program files (H17) to JavaScript for the warning before
      // DownloadManager, and protected files to JavaScript for the message only.
      val hint = when (route) {
        is WebDownloadRoute.Detect -> route.hint.value
        WebDownloadRoute.Warn -> WebDownloadRoute.RISKY_HINT
        WebDownloadRoute.Protected -> WebDownloadRoute.PROTECTED_HINT
        // B17 #265: a PDF goes to JS for the open choice (Download hands it back to DownloadManager).
        WebDownloadRoute.System -> PDF_HINT
      }
      sendEvent(
        ON_WEB_DOWNLOAD,
        mapOf(
          "viewTag" to RNCWebViewWrapper.getReactTagFromWebView(webView),
          "url" to url,
          "userAgent" to (userAgent ?: webView.settings.userAgentString),
          "contentDisposition" to contentDisposition?.takeIf { it.isNotBlank() },
          "mimeType" to mimeType?.takeIf { it.isNotBlank() },
          "contentLength" to contentLength.takeIf { it > 0 },
          "hint" to hint,
        ),
      )
      return true
    }

    // B8: adds the app's items (Search, …) to the page's own text-selection menu; see SelectionMenuCallback.
    override fun wrapSelectionMenu(webView: RNCWebView, callback: ActionMode.Callback): ActionMode.Callback {
      val config = selectionMenu.get()
      if (config == null || !hasSelectionListeners) return callback
      val viewTag = RNCWebViewWrapper.getReactTagFromWebView(webView)
      return SelectionMenuCallback(webView, callback, config) { itemId, text ->
        sendEvent(ON_SELECTION_ACTION, mapOf("viewTag" to viewTag, "itemId" to itemId, "text" to text))
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VidoraWeb")

    Events(ON_NETWORK_MEDIA, ON_WEB_DOWNLOAD, ON_SYSTEM_DOWNLOAD, ON_SHARED_TEXT, ON_CAPTURED_KEY, ON_BROWSER_WINDOW, ON_SELECTION_ACTION, ON_SHORTCUT_OPEN, ON_INCOGNITO_DOWNLOAD, ON_SEARCH_WIDGET, ON_QR_WIDGET)

    OnCreate {
      RNCWebViewHooks.setListener(webViewHooks)
      (appContext.reactContext as? ReactContext)?.let {
        it.addExtraWindowEventListener(lockedWindows)
        it.addWindowFocusChangeListener(lockedWindows)
      }
    }

    OnDestroy {
      RNCWebViewHooks.removeListener(webViewHooks)
      (appContext.reactContext as? ReactContext)?.let {
        it.removeExtraWindowEventListener(lockedWindows)
        it.removeWindowFocusChangeListener(lockedWindows)
      }
      networkObserver.setHasListeners(false)
      VidoraKeyChannel.setListener(null)
      BrowserWindows.setListener(null)
    }

    OnStartObserving(ON_NETWORK_MEDIA) { networkObserver.setHasListeners(true) }
    OnStopObserving(ON_NETWORK_MEDIA) { networkObserver.setHasListeners(false) }
    OnStartObserving(ON_WEB_DOWNLOAD) { hasWebDownloadListeners = true }
    OnStopObserving(ON_WEB_DOWNLOAD) { hasWebDownloadListeners = false }
    OnStartObserving(ON_SHARED_TEXT) { hasSharedTextListeners = true }
    OnStartObserving(ON_SHORTCUT_OPEN) { hasShortcutListeners = true }
    OnStopObserving(ON_SHORTCUT_OPEN) { hasShortcutListeners = false }
    OnStartObserving(ON_SEARCH_WIDGET) { hasSearchWidgetListeners = true }
    OnStopObserving(ON_SEARCH_WIDGET) { hasSearchWidgetListeners = false }
    OnStartObserving(ON_QR_WIDGET) { hasQrWidgetListeners = true }
    OnStopObserving(ON_QR_WIDGET) { hasQrWidgetListeners = false }
    OnStopObserving(ON_SHARED_TEXT) { hasSharedTextListeners = false }
    // B6 #240: keys are only ever taken while JS listens for them.
    OnStartObserving(ON_CAPTURED_KEY) {
      VidoraKeyChannel.setListener { key, repeat ->
        sendEvent(ON_CAPTURED_KEY, mapOf("key" to key, "repeat" to repeat))
      }
    }
    OnStopObserving(ON_CAPTURED_KEY) { VidoraKeyChannel.setListener(null) }
    // B20 #16: what happens in separate browser windows (see BrowserWindows).
    OnStartObserving(ON_BROWSER_WINDOW) {
      BrowserWindows.setListener { event -> sendEvent(ON_BROWSER_WINDOW, event) }
    }
    OnStopObserving(ON_BROWSER_WINDOW) { BrowserWindows.setListener(null) }
    // B8: the selection menu gets the app's items only while JS listens.
    OnStartObserving(ON_SELECTION_ACTION) { hasSelectionListeners = true }
    OnStopObserving(ON_SELECTION_ACTION) { hasSelectionListeners = false }

    // B21 #245: the start page's background photo — picked without a permission, copied and scaled into app storage.
    RegisterActivityContracts {
      startPagePhotoLauncher = registerForActivityResult(StartPagePhotoContract())
      voiceSearchLauncher = registerForActivityResult(com.vidorax.web.voice.VoiceSearchContract())
    }

    // #31 Voice search: Android's own voice input screen; resolves the words heard, or null (cancelled / nothing).
    Function("isVoiceSearchAvailable") { com.vidorax.web.voice.VoiceSearch.isAvailable(context) }

    AsyncFunction("recognizeSpeech") Coroutine { language: String? ->
      if (!com.vidorax.web.voice.VoiceSearch.isAvailable(context)) return@Coroutine null
      voiceSearchLauncher.launch(com.vidorax.web.voice.VoiceSearchContract.Request(language))
    }

    AsyncFunction("pickStartPageImage") Coroutine { maxSize: Int ->
      val uri = startPagePhotoLauncher.launch(StartPagePhotoContract.Request()) ?: return@Coroutine null
      val resolver = context.contentResolver
      val directory = File(context.filesDir, StartPageImages.DIRECTORY)
      val saved = withContext(Dispatchers.IO) {
        StartPageImages.copyScaled({ resolver.openInputStream(uri) }, directory, maxSize, System.currentTimeMillis())
      } ?: return@Coroutine mapOf("error" to "unreadable")
      mapOf("uri" to Uri.fromFile(saved.file).toString(), "width" to saved.width, "height" to saved.height)
    }

    // B9 #87: bookmark shortcuts on the home screen (see BookmarkShortcuts).
    Function("canPinShortcuts") {
      BookmarkShortcuts.canPin(context)
    }

    AsyncFunction("pinBookmarkShortcut") { url: String, title: String ->
      BookmarkShortcuts.pin(context, url, title)
    }.runOnQueue(Queues.MAIN)

    // B24 #65: whether the app was started (or brought back) by the search widget; once per tap.
    Function("consumeSearchWidgetTap") {
      val pending = unclaimedSearchWidgetTap
      unclaimedSearchWidgetTap = false
      pending || SearchWidget.takeSearchTap(appContext.currentActivity?.intent)
    }

    // #30: the QR widget — whether it started (or brought back) the app, once per tap, and Android's dialog to add it.
    Function("consumeQrWidgetTap") {
      val pending = unclaimedQrWidgetTap
      unclaimedQrWidgetTap = false
      pending || QrWidget.takeScanTap(appContext.currentActivity?.intent)
    }

    Function("canPinQrWidget") {
      QrWidget.canPin(context)
    }

    AsyncFunction("pinQrWidget") {
      QrWidget.pin(context)
    }.runOnQueue(Queues.MAIN)

    // B24 #271: whether an Urdu keyboard is on, and Android's keyboard settings.
    Function("hasUrduKeyboard") {
      UrduKeyboards.hasUrduKeyboard(context)
    }

    Function("openKeyboardSettings") {
      UrduKeyboards.openKeyboardSettings(appContext.currentActivity, context)
    }

    Function("consumeShortcutUrl") {
      unclaimedShortcutUrl.getAndSet(null) ?: BookmarkShortcuts.takeShortcutUrl(appContext.currentActivity?.intent)
    }

    // B3 #190: the app's memory use for Browser settings (background queue; a few ms).
    AsyncFunction("getAppMemory") {
      AppMemory.toMap(AppMemory.read(context))
    }

    AsyncFunction("clearStartPageImage") {
      StartPageImages.clear(File(context.filesDir, StartPageImages.DIRECTORY))
    }

    // B8: the app's text-selection menu items (`ids` / `titles` pair up) and the script that reads the selection.
    Function("setSelectionMenu") { ids: List<String>, titles: List<String>, readScript: String ->
      selectionMenu.set(SelectionMenu.configOf(ids, titles, readScript))
    }

    Function("setNetworkObservationEnabled") { enabled: Boolean ->
      networkObserver.setEnabled(enabled)
    }

    AsyncFunction("setWebViewActive") { viewTag: Int, active: Boolean ->
      setWebViewActive(viewTag, active)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("snapshotWebView") { viewTag: Int, maxWidth: Int, key: String, promise: Promise ->
      snapshotWebView(viewTag, maxWidth, key, promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getWebViewHistory") { viewTag: Int ->
      getWebViewHistory(viewTag)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("goBackOrForward") { viewTag: Int, steps: Int ->
      goBackOrForward(viewTag, steps)
    }.runOnQueue(Queues.MAIN)

    Function("setKeyCapture") { volumeKeys: Boolean, combos: List<String> ->
      VidoraKeyChannel.configure(volumeKeys, combos)
    }

    // B6 #53: how far the page moves for a finger's drag (1 = Android's own speed); see ScrollSpeedTouch.
    AsyncFunction("setTouchScrollFactor") { viewTag: Int, factor: Double ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      ScrollSpeedTouch.apply(webView, factor.toFloat())
      true
    }.runOnQueue(Queues.MAIN)

    // B6 #45: the edge that goes forward with gesture navigation ("left", "right", "none"); see ForwardEdge.
    AsyncFunction("reserveForwardEdge") { viewTag: Int, side: String ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      ForwardEdge.reserve(webView, side)
    }.runOnQueue(Queues.MAIN)

    Function("getNavigationMode") {
      NavigationMode.read(context)
    }

    Function("prefetchDns") { host: String ->
      dnsPrefetcher.prefetch(host)
      Unit
    }

    AsyncFunction("flushCookies") {
      CookieManager.getInstance().flush()
      WebProfiles.cookies().flush()
    }

    // B20: browser profiles. See WebProfiles.
    // Main thread: asking loads the WebView provider, which belongs there.
    AsyncFunction("isWebProfileSupported") {
      WebProfiles.isSupported()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setWebProfile") { name: String ->
      WebProfiles.setActive(name)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("deleteWebProfile") { name: String ->
      WebProfiles.delete(name)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getWebProfileNames") {
      WebProfiles.names()
    }.runOnQueue(Queues.MAIN)

    // B12 privacy controls, for the active browser profile (see SitePrivacy).
    AsyncFunction("setCookiesEnabled") { enabled: Boolean ->
      SitePrivacy.setCookiesEnabled(enabled)
      // B11: a live incognito session follows "Block all cookies" too.
      IncognitoProfiles.setAcceptCookies(enabled)
    }.runOnQueue(Queues.MAIN)

    // B11 #104: incognito needs WebView profiles (its own cookies, storage and cache); without them there is none.
    Function("isIncognitoSupported") {
      WebProfiles.isSupported()
    }

    // B11: the session's temporary profile, before its first WebView mounts (never made active).
    AsyncFunction("startIncognitoProfile") { name: String ->
      IncognitoProfiles.start(name, acceptCookies = WebProfiles.cookies().acceptCookie())
    }.runOnQueue(Queues.MAIN)

    // B11 #109: the session ended; JS deletes the profile (deleteWebProfile) once its WebViews are gone.
    AsyncFunction("endIncognitoProfile") { name: String ->
      IncognitoProfiles.end(name)
      true
    }.runOnQueue(Queues.MAIN)

    // B11: the WebView profile a tab's WebView really is in ("Default", "vidorax-…"), or null when it is gone.
    AsyncFunction("getWebViewProfileName") { viewTag: Int ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction null
      IncognitoProfiles.nameOf(webView) ?: if (WebProfiles.isSupported()) {
        @android.annotation.SuppressLint("RequiresFeature")
        val name = androidx.webkit.WebViewCompat.getProfile(webView).name
        name
      } else {
        com.vidorax.web.profiles.WebProfileNames.DEFAULT
      }
    }.runOnQueue(Queues.MAIN)

    // B11 #107: a claimed incognito download that isn't a video goes to DownloadManager with the incognito jar.
    AsyncFunction("startSystemDownloadInProfile") { url: String, userAgent: String?, contentDisposition: String?, mimeType: String?, profile: String ->
      val jar = IncognitoProfiles.liveCookies(profile) ?: return@AsyncFunction false
      startSystemDownload(url, userAgent, contentDisposition, mimeType, jar)
    }

    // B22 #249: the page's QR code (rows of '0' / '1' from JS) shared as a PNG image.
    AsyncFunction("shareQrImage") { rows: List<String>, title: String ->
      val bitmap = QrImage.render(rows, 12) ?: return@AsyncFunction false
      val file = QrImage.writeToCache(context, bitmap)
      bitmap.recycle()
      val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.vidorax.web.files", file)
      val send = Intent(Intent.ACTION_SEND)
        .setType("image/png")
        .putExtra(Intent.EXTRA_STREAM, uri)
        .putExtra(Intent.EXTRA_TITLE, title.take(120))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      val chooser = Intent.createChooser(send, title.take(120)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      val activity = appContext.currentActivity
      try {
        if (activity != null) activity.startActivity(chooser)
        else context.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }

    // B22 #249: Pictures/VidoraX through MediaStore (Android 10+ only — no permission).
    Function("canSaveQrToGallery") {
      QrImage.canSaveToGallery()
    }

    AsyncFunction("saveQrImage") { rows: List<String>, name: String ->
      val bitmap = QrImage.render(rows, 12) ?: return@AsyncFunction false
      val safe = name.replace(Regex("[^A-Za-z0-9 ._-]"), "_").take(80).ifBlank { "VidoraX QR" }
      QrImage.saveToGallery(context, bitmap, "$safe.png").also { bitmap.recycle() }
    }

    // B23 #279: the page picture with the user's strokes, saved to Pictures/VidoraX ("save") or shared ("share").
    AsyncFunction("exportDrawing") { imageUri: String, strokesJson: String, mode: String, name: String ->
      val source = DrawingExport.sourceFile(context, imageUri) ?: return@AsyncFunction false
      val base = DrawingExport.load(source) ?: return@AsyncFunction false
      val strokes = DrawingExport.parseStrokes(strokesJson)
      // B17: a screenshot or full-page capture has no strokes — the picture as it is (no second copy in memory).
      val bitmap = if (strokes.isEmpty()) base else DrawingExport.render(base, strokes).also { base.recycle() }
      try {
        if (mode == "save") {
          val safe = name.replace(Regex("[^A-Za-z0-9 ._-]"), "_").take(80).ifBlank { "VidoraX drawing" }
          return@AsyncFunction QrImage.saveToGallery(context, bitmap, "$safe.png")
        }
        val file = DrawingExport.writeShareFile(context, bitmap)
        val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.vidorax.web.files", file)
        val send = Intent(Intent.ACTION_SEND)
          .setType("image/png")
          .putExtra(Intent.EXTRA_STREAM, uri)
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chooser = Intent.createChooser(send, name.take(120)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val activity = appContext.currentActivity
        try {
          if (activity != null) activity.startActivity(chooser)
          else context.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          true
        } catch (_: Exception) {
          false
        }
      } finally {
        bitmap.recycle()
      }
    }

    // B17 #176 / #177: Print and Save as PDF — Android's print dialog for this tab's page.
    AsyncFunction("printPage") { viewTag: Int, title: String, url: String ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      PagePrint.print(activity, webView, PagePrint.jobName(title, url))
    }.runOnQueue(Queues.MAIN)

    // B17 #175: the whole page as one picture (stitched screens) in <cache>/drawings/, for exportDrawing to save / share.
    AsyncFunction("captureFullPage") { viewTag: Int, maxWidth: Int, promise: Promise ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction promise.resolve(mapOf("status" to "failed"))
      val dir = java.io.File(context.cacheDir, DrawingExport.DIR).apply { mkdirs() }
      dir.listFiles()?.filter { it.name.startsWith("fullpage-") }?.forEach { it.delete() }
      val target = java.io.File(dir, "fullpage-${System.currentTimeMillis()}.jpg")
      FullPageCapture.capture(webView, maxWidth.coerceIn(320, 1080), target) { result ->
        promise.resolve(
          mapOf(
            "status" to result.status,
            "uri" to result.file?.let { "file://${it.path}" },
            "width" to result.width,
            "height" to result.height,
          ),
        )
      }
    }.runOnQueue(Queues.MAIN)

    // B17 #178: Save page offline — a web archive in <filesDir>/offline-pages/<profile>/<id>.mht; resolves its size.
    AsyncFunction("saveOfflinePage") { viewTag: Int, profile: String, id: String, promise: Promise ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction promise.resolve(0)
      val target = OfflinePages.archiveFile(context.filesDir, profile, id) ?: return@AsyncFunction promise.resolve(0)
      OfflinePages.save(webView, target) { size -> promise.resolve(size.toDouble()) }
    }.runOnQueue(Queues.MAIN)

    // #486 Site grabber: a page VidoraX fetched, saved as the same kind of web archive; resolves its size (0 = not saved).
    AsyncFunction("archiveOfflineHtml") { profile: String, id: String, url: String, html: String, promise: Promise ->
      val target = OfflinePages.archiveFile(context.filesDir, profile, id) ?: return@AsyncFunction promise.resolve(0)
      val web = url.startsWith("https://") || url.startsWith("http://")
      if (!web || html.isEmpty() || html.length > com.vidorax.web.offline.HtmlArchiver.MAX_HTML_CHARS) return@AsyncFunction promise.resolve(0)
      com.vidorax.web.offline.HtmlArchiver.archive(context, html, url, target, 20_000L) { size -> promise.resolve(size.toDouble()) }
    }.runOnQueue(Queues.MAIN)

    // B17 #178: a saved page, read-only (OfflinePageActivity); resolves when the viewer closes.
    AsyncFunction("openOfflinePage") { profile: String, id: String, title: String, promise: Promise ->
      val file = OfflinePages.archiveFile(context.filesDir, profile, id)
      val activity = appContext.currentActivity
      if (file == null || !file.isFile || activity == null) return@AsyncFunction promise.resolve(false)
      // An earlier viewer still open: it is reported closed now.
      OfflinePageActivity.closed()
      OfflinePageActivity.onClosed = { promise.resolve(true) }
      try {
        activity.startActivity(OfflinePageActivity.intent(context, file, title))
      } catch (_: Exception) {
        OfflinePageActivity.onClosed = null
        promise.resolve(false)
      }
    }.runOnQueue(Queues.MAIN)

    Function("deleteOfflinePage") { profile: String, id: String ->
      OfflinePages.delete(OfflinePages.archiveFile(context.filesDir, profile, id))
    }

    // B17 #178: a deleted browser profile (or the guest that ended) takes its saved pages with it.
    Function("deleteOfflineProfile") { profile: String ->
      OfflinePages.deleteProfile(context.filesDir, profile)
    }

    // B17 #265: PDF downloads go to JavaScript (hint "pdf") for the open choice while this is on.
    Function("setPdfChoiceEnabled") { enabled: Boolean ->
      pdfChoiceEnabled = enabled
    }

    // B17 #264: the PDF for the in-app viewer, fetched with this tab's own cookies into <cache>/pdf/.
    AsyncFunction("fetchPdf") { viewTag: Int, url: String, userAgent: String?, promise: Promise ->
      val webView = webViewFor(viewTag)
      if (webView == null || !PdfFiles.isHttp(url)) return@AsyncFunction promise.resolve(mapOf("status" to "failed"))
      val jar = SiteCookies.jarFor(webView)
      // An incognito tab whose session ended has no jar: no cookies at all (never another profile's).
      val cookies = if (IncognitoProfiles.nameOf(webView) != null && jar == null) null else jar
      val ua = userAgent ?: webView.settings.userAgentString
      val target = PdfFiles.cacheFile(context.cacheDir, url)
      Thread {
        val result = PdfFiles.fetch(url, ua, cookies, target)
        promise.resolve(
          when (result) {
            is PdfFiles.Fetch.Done -> mapOf("status" to "ok", "path" to result.file.path)
            is PdfFiles.Fetch.Failed -> mapOf("status" to result.reason)
          },
        )
      }.start()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openPdf") { path: String ->
      val file = java.io.File(path)
      if (!PdfFiles.isInCache(context.cacheDir, file) || !file.isFile) return@AsyncFunction mapOf("status" to "failed")
      when (val opened = PdfDocuments.open(file)) {
        is PdfDocuments.Open.Ok -> mapOf("status" to "ok", "id" to opened.id, "pages" to opened.pages.map { listOf(it.first, it.second) })
        PdfDocuments.Open.Protected -> mapOf("status" to "protected")
        PdfDocuments.Open.Failed -> mapOf("status" to "failed")
      }
    }

    AsyncFunction("renderPdfPage") { id: Int, index: Int, width: Int ->
      PdfDocuments.render(context.cacheDir, id, index, width)?.let { "file://${it.path}" }
    }

    Function("closePdf") { id: Int ->
      PdfDocuments.close(context.cacheDir, id)
    }

    Function("deletePdf") { path: String ->
      val file = java.io.File(path)
      PdfFiles.isInCache(context.cacheDir, file) && file.delete()
    }

    // B17 #265: "Open with another app" — the PDF's address to the apps that view PDFs (Android's chooser).
    Function("openPdfExternally") { url: String ->
      if (!PdfFiles.isHttp(url)) return@Function false
      val view = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(url), "application/pdf")
      val chooser = Intent.createChooser(view, null)
      val activity = appContext.currentActivity
      try {
        if (activity != null) activity.startActivity(chooser) else context.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: Exception) {
        false
      }
    }

    // B22 #30: the Google code scanner (no CAMERA permission). { status: scanned | cancelled | unavailable, text }.
    AsyncFunction("scanQrCode") { promise: Promise ->
      QrScanner.scan(context) { promise.resolve(it) }
    }

    // #281 Copy text from image: Android's photo picker (no permission), then the words of that picture, or of one on
    // the page in this tab, fetched with the tab's own cookies. { status: ok | empty | unreadable | tooLarge | failed, text }.
    AsyncFunction("pickPicture") Coroutine { ->
      startPagePhotoLauncher.launch(StartPagePhotoContract.Request())?.toString()
    }

    AsyncFunction("readImageText") { viewTag: Int, source: String, pageUrl: String?, promise: Promise ->
      val app = context
      if (source.startsWith("content://")) {
        val uri = Uri.parse(source)
        Thread { promise.resolve(ImageText.read { app.contentResolver.openInputStream(uri) }) }.start()
        return@AsyncFunction
      }
      val webView = webViewFor(viewTag)
      if (webView == null || !PdfFiles.isHttp(source)) return@AsyncFunction promise.resolve(ImageText.result("failed"))
      val cookies = SiteCookies.jarFor(webView)
      val ua = webView.settings.userAgentString
      Thread {
        val file = File(app.cacheDir, "picture-${System.nanoTime()}")
        val got = PdfFiles.fetch(source, ua, cookies, file, ImageText.MAX_BYTES, { _, _ -> true }, ImageText.refererOf(pageUrl))
        promise.resolve(
          when (got) {
            is PdfFiles.Fetch.Done -> ImageText.read { file.inputStream() }
            is PdfFiles.Fetch.Failed -> ImageText.result(if (got.reason == "tooLarge") "tooLarge" else "failed")
          },
        )
        file.delete()
        File("${file.path}.part").delete()
      }.start()
    }.runOnQueue(Queues.MAIN)

    // B22 #273: whether an app (youtube, instagram, facebook, tiktok, x, maps) is installed, and opening a page in it.
    Function("isAppInstalled") { app: String ->
      AppLinks.installedPackage(app) { AppLinks.isInstalled(context, it) } != null
    }

    AsyncFunction("openInApp") { app: String, url: String ->
      AppLinks.open(context, app, url)
    }

    // B19 #228: remote debugging (process-wide; off in a new process, never remembered).
    AsyncFunction("setRemoteDebugging") { enabled: Boolean ->
      RemoteDebugging.set(enabled)
    }.runOnQueue(Queues.MAIN)

    // B19 #230: the cookies of this tab's page, from the tab's own profile (incognito or normal). Names and values.
    AsyncFunction("getTabCookies") { viewTag: Int, url: String ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction emptyList<Map<String, String>>()
      if (!isHttpUrl(url)) return@AsyncFunction emptyList<Map<String, String>>()
      val jar = SiteCookies.jarFor(webView) ?: return@AsyncFunction emptyList<Map<String, String>>()
      SiteCookies.read(jar, url).map { mapOf("name" to it.name, "value" to it.value) }
    }.runOnQueue(Queues.MAIN)

    // B19 #230: expires one cookie (or all with name null) in the tab's own profile; resolves how many are left.
    AsyncFunction("deleteTabCookie") { viewTag: Int, url: String, name: String? ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction -1
      if (!isHttpUrl(url)) return@AsyncFunction -1
      val jar = SiteCookies.jarFor(webView) ?: return@AsyncFunction -1
      SiteCookies.delete(jar, url, name)
    }.runOnQueue(Queues.MAIN)

    // B11 #106: no screenshots or recent-apps preview while an incognito tab is on screen.
    AsyncFunction("setWindowSecure") { secure: Boolean ->
      SecureWindow.set(appContext.currentActivity, secure)
    }.runOnQueue(Queues.MAIN)

    // App Lock: hides every sheet and dialog while the PIN screen is up.
    AsyncFunction("setAppLocked") { locked: Boolean ->
      lockedWindows.setLocked(locked)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getCertificate") { viewTag: Int ->
      SitePrivacy.certificate(webViewFor(viewTag))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("listSiteData") { promise: Promise ->
      SitePrivacy.listOrigins { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearSiteData") { origin: String, promise: Promise ->
      SitePrivacy.clearOrigin(origin) { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearAllSiteData") { promise: Promise ->
      SitePrivacy.clearAll { promise.resolve(true) }
    }.runOnQueue(Queues.MAIN)

    Function("getCookieCount") { url: String ->
      SitePrivacy.cookieCount(url)
    }

    // B12 #124: whether this build may open plain http at all (release builds don't: no cleartext in the manifest).
    Function("isCleartextAllowed") {
      NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted
    }

    // B20 #16 Move tab to new window.
    AsyncFunction("openBrowserWindow") { record: BrowserWindowRecord ->
      val request = record.toRequest() ?: return@AsyncFunction false
      BrowserWindows.open(context, appContext.currentActivity, request)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("closeBrowserWindows") { profile: String ->
      BrowserWindows.closeProfile(profile)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("launchIntentUri") { uri: String ->
      launchIntentUri(uri)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("startSystemDownload") { url: String, userAgent: String?, contentDisposition: String?, mimeType: String? ->
      startSystemDownload(url, userAgent, contentDisposition, mimeType)
    }.runOnQueue(Queues.MAIN)

    // Settings → Theme, told to Android so the launch screen follows it (see AppNightMode).
    Function("setAppNightMode") { mode: String ->
      AppNightMode.apply(context, mode)
    }

    Function("getDefaultUserAgent") {
      WebSettings.getDefaultUserAgent(context)
    }

    Function("consumeSharedText") {
      unclaimedSharedText.getAndSet(null) ?: takeSharedText(appContext.currentActivity?.intent)
    }

    Function("isDefaultBrowser") {
      DefaultBrowser.isHeld(context)
    }

    Function("canRequestDefaultBrowser") {
      DefaultBrowser.canRequest(context)
    }

    AsyncFunction("requestDefaultBrowser") {
      DefaultBrowser.request(appContext.currentActivity, context)
    }.runOnQueue(Queues.MAIN)

    // B16 #169 / #165 / #163: text reflow, default zoom, darkening on Android 13+ (see PageLayout).
    AsyncFunction("setPageLayout") { viewTag: Int, textAutosizing: Boolean, initialScale: Int, algorithmicDarkening: Boolean ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      PageLayout.apply(webView, textAutosizing, initialScale, algorithmicDarkening)
      true
    }.runOnQueue(Queues.MAIN)

    Function("canDarkenPagesAlgorithmically") {
      PageLayout.canDarkenAlgorithmically()
    }

    // B16 #179 / #180: the page's colour filter and night light as one 4x5 colour matrix on the WebView's layer.
    AsyncFunction("setDisplayFilter") { viewTag: Int, matrix: List<Double>? ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      LayerPaint.setColorMatrix(webView, LayerPaint.validMatrix(matrix))
      true
    }.runOnQueue(Queues.MAIN)

    // B14 #121 / #114: the blocking switches and the "Allow ads on this site" list, replaced as one snapshot.
    Function("setContentBlocking") { ads: Boolean, trackers: Boolean, allowedSites: List<String> ->
      val sites = allowedSites.asSequence()
        .map { it.trim().lowercase(java.util.Locale.ROOT).removePrefix("www.") }
        .filter { it.isNotEmpty() && it.length <= 253 }
        .take(MAX_ALLOWED_SITES)
        .toSet()
      contentBlocking.setRules(ContentBlocker.Rules(ads, trackers, sites))
    }

    // B14: the page a tab is loading (its site decides "Allow ads on this site"); the hook also sees main-frame requests.
    AsyncFunction("setBlockingPage") { viewTag: Int, url: String ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      contentBlocking.setPage(webView, url)
      true
    }.runOnQueue(Queues.MAIN)

    // Design 5: requests blocked over the last 7 days, counted on the phone only.
    Function("getBlockedThisWeek") { contentBlocking.blockedThisWeek() }

    // B14 #121: requests blocked on this tab's current page (the lock-icon panel).
    AsyncFunction("getBlockedCount") { viewTag: Int ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction 0
      contentBlocking.blockedCount(webView)
    }.runOnQueue(Queues.MAIN)

    // B18 #183 / #193 / #184: pictures off for this tab (WebSettings.setBlockNetworkImage).
    AsyncFunction("setBlockNetworkImage") { viewTag: Int, block: Boolean ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      ImageBlocking.apply(webView, block)
      true
    }.runOnQueue(Queues.MAIN)

    // B18 #189: hardware acceleration off for this tab = a software layer (LayerPaint keeps B16's filter).
    AsyncFunction("setSoftwareLayer") { viewTag: Int, software: Boolean ->
      val webView = webViewFor(viewTag) ?: return@AsyncFunction false
      LayerPaint.setSoftware(webView, software)
      true
    }.runOnQueue(Queues.MAIN)

    // B18 #185: this app's network bytes since the phone started (TrafficStats), with the boot count.
    Function("getAppTraffic") {
      AppTraffic.toMap(AppTraffic.read(context))
    }

    // B18 #191: the phone's Battery Saver.
    Function("isPowerSaveMode") {
      PowerSaving.isOn(context)
    }

    // B18 #192: the WebView's disk cache — its size (off the main thread) and clearing it (every profile).
    AsyncFunction("getWebViewCacheSize") {
      WebViewCache.size(context).toDouble()
    }

    AsyncFunction("clearWebViewCache") {
      WebViewCache.clear(context)
    }.runOnQueue(Queues.MAIN)

    OnNewIntent { intent ->
      // B24 #65: the search widget (before the bookmark shortcut and shared text).
      if (SearchWidget.takeSearchTap(intent)) {
        if (hasSearchWidgetListeners) sendEvent(ON_SEARCH_WIDGET, emptyMap<String, Any>()) else unclaimedSearchWidgetTap = true
        return@OnNewIntent
      }
      // #30: the QR widget.
      if (QrWidget.takeScanTap(intent)) {
        if (hasQrWidgetListeners) sendEvent(ON_QR_WIDGET, emptyMap<String, Any>()) else unclaimedQrWidgetTap = true
        return@OnNewIntent
      }
      // B9 #87: a bookmark shortcut tapped while the app runs.
      BookmarkShortcuts.takeShortcutUrl(intent)?.let { url ->
        if (hasShortcutListeners) sendEvent(ON_SHORTCUT_OPEN, mapOf("url" to url)) else unclaimedShortcutUrl.set(url)
        return@OnNewIntent
      }
      val text = takeSharedText(intent) ?: return@OnNewIntent
      if (hasSharedTextListeners) {
        sendEvent(ON_SHARED_TEXT, mapOf("text" to text))
      } else {
        unclaimedSharedText.set(text)
      }
    }
  }

  /**
   * A parked tab's WebView stays attached (so its history and scroll survive) but must stop working. `onPause` hides
   * its page from Chromium: `document.hidden` turns true, rAF and compositor frames stop, timers are throttled and
   * media is suspended; `onResume` reverses that. Not `pauseTimers`, which is process-wide. Its media requests are
   * also dropped natively, so a parked page never costs a bridge event. Returns false when the view is gone.
   */
  private fun setWebViewActive(viewTag: Int, active: Boolean): Boolean {
    val wrapper = try {
      appContext.findView<RNCWebViewWrapper>(viewTag)
    } catch (_: RuntimeException) {
      null
    }
    networkObserver.setViewSuspended(viewTag, !active && wrapper != null)
    val webView = wrapper?.webView ?: return false
    if (active) webView.onResume() else webView.onPause()
    return true
  }

  private fun webViewFor(viewTag: Int): WebView? =
    try {
      appContext.findView<RNCWebViewWrapper>(viewTag)?.webView
    } catch (_: RuntimeException) {
      null
    }

  /** B6 #44: the WebView's own back/forward list around the current page; see WebHistoryWindow. */
  private fun getWebViewHistory(viewTag: Int): Map<String, Any>? {
    val list = webViewFor(viewTag)?.copyBackForwardList() ?: return null
    val window = WebHistoryWindow.of(list.size, list.currentIndex) { index ->
      val item = list.getItemAtIndex(index)
      WebHistoryWindow.Entry(item?.url.orEmpty(), item?.title.orEmpty())
    }
    return mapOf(
      "currentIndex" to window.currentIndex,
      "entries" to window.entries.map { mapOf("url" to it.url, "title" to it.title) },
    )
  }

  /** B6 #44: several history steps at once (negative = back). */
  private fun goBackOrForward(viewTag: Int, steps: Int): Boolean {
    val webView = webViewFor(viewTag) ?: return false
    if (steps == 0 || !webView.canGoBackOrForward(steps)) return false
    webView.goBackOrForward(steps)
    return true
  }

  /**
   * B1 #14: draws the tab's WebView now (main thread, where views may be drawn) and encodes the JPEG on
   * [snapshotEncoder]; resolves `{ uri, width, height }` or null. See WebViewSnapshots.
   */
  private fun snapshotWebView(viewTag: Int, maxWidth: Int, key: String, promise: Promise) {
    if (!WebViewSnapshots.isSafeKey(key)) {
      promise.resolve(null)
      return
    }
    val webView = try {
      appContext.findView<RNCWebViewWrapper>(viewTag)?.webView
    } catch (_: RuntimeException) {
      null
    }
    val bitmap = webView?.let { WebViewSnapshots.capture(it, maxWidth) }
    if (bitmap == null) {
      promise.resolve(null)
      return
    }
    val target = WebViewSnapshots.fileFor(context.cacheDir, key)
    snapshotEncoder.execute {
      val written = WebViewSnapshots.writeJpeg(bitmap, target)
      val result = if (written) {
        mapOf("uri" to android.net.Uri.fromFile(target).toString(), "width" to bitmap.width, "height" to bitmap.height)
      } else {
        null
      }
      bitmap.recycle()
      promise.resolve(result)
    }
  }

  /**
   * Gives a download claimed by [webViewHooks] back to Android's DownloadManager, exactly as react-native-webview's
   * own DownloadListener would have started it (cookies, User-Agent, public Downloads folder, the storage permission
   * prompt below Android 10). Used when JS finds that a claimed download is not a video after all.
   */
  private fun startSystemDownload(
    url: String,
    userAgent: String?,
    contentDisposition: String?,
    mimeType: String?,
    cookies: CookieManager = WebProfiles.cookies(),
  ): Boolean {
    if (!isHttpUrl(url)) return false
    val module = (appContext.reactContext as? ReactContext)?.getNativeModule(RNCWebViewModule::class.java) ?: return false
    val request = try {
      DownloadManager.Request(Uri.parse(url))
    } catch (_: IllegalArgumentException) {
      return false
    }
    // Formats guide 7.2: an always-protected file is never downloaded, whoever asks.
    if (RiskyDownloads.isProtected(url, mimeType, contentDisposition)) return false
    val fileName = DownloadFileNames.fileName(url, contentDisposition, mimeType).replace(INVALID_FILE_NAME_CHARS, "_")
    // A generic server type (`application/octet-stream`) is replaced by the name's, so the file opens in the right apps.
    DownloadFileNames.mimeType(fileName, mimeType)?.let { request.setMimeType(it) }
    cookies.getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
    request.addRequestHeader("User-Agent", userAgent ?: WebSettings.getDefaultUserAgent(context))
    request.setTitle(fileName)
    request.setDescription("$DOWNLOADING_MESSAGE $fileName")
    request.allowScanningByMediaScanner()
    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
    module.setDownloadRequest(request)
    if (module.grantFileDownloaderPermissions(DOWNLOADING_MESSAGE, null)) {
      module.downloadFile(DOWNLOADING_MESSAGE)
    }
    return true
  }

  /**
   * B11: a download from an incognito tab. Videos and risky files go to JS as usual (with the session, for the
   * engine's cookies and the #107 notice); anything else, or with nobody listening, goes to DownloadManager with the
   * incognito jar right here — never the default jar.
   */
  private fun startIncognitoDownload(
    webView: RNCWebView,
    profile: String,
    url: String,
    userAgent: String?,
    contentDisposition: String?,
    mimeType: String?,
    contentLength: Long,
  ): Boolean {
    val viewTag = RNCWebViewWrapper.getReactTagFromWebView(webView)
    val route = WebDownloadRoute.of(url, mimeType, contentDisposition)
    // B17 #265: an incognito PDF gets the same choice (with this session's profile, so its cookies are used).
    val pdf = route == WebDownloadRoute.System && pdfChoiceEnabled && PdfFiles.isPdf(url, mimeType, contentDisposition)
    if (route == WebDownloadRoute.Protected && !hasWebDownloadListeners) return true
    if (hasWebDownloadListeners && (route != WebDownloadRoute.System || pdf)) {
      val hint = when {
        pdf -> PDF_HINT
        route is WebDownloadRoute.Detect -> route.hint.value
        route == WebDownloadRoute.Protected -> WebDownloadRoute.PROTECTED_HINT
        else -> WebDownloadRoute.RISKY_HINT
      }
      sendEvent(
        ON_WEB_DOWNLOAD,
        mapOf(
          "viewTag" to viewTag,
          "url" to url,
          "userAgent" to (userAgent ?: webView.settings.userAgentString),
          "contentDisposition" to contentDisposition?.takeIf { it.isNotBlank() },
          "mimeType" to mimeType?.takeIf { it.isNotBlank() },
          "contentLength" to contentLength.takeIf { it > 0 },
          "hint" to hint,
          "webProfile" to profile,
        ),
      )
      return true
    }
    val jar = IncognitoProfiles.liveCookies(profile)
    // No live jar (the session just ended): refuse rather than send another profile's cookies.
    if (jar != null) startSystemDownload(url, userAgent ?: webView.settings.userAgentString, contentDisposition, mimeType, jar)
    sendEvent(ON_INCOGNITO_DOWNLOAD, mapOf("viewTag" to viewTag, "started" to (jar != null)))
    return true
  }

  private fun launchIntentUri(uri: String): Boolean {
    val intent = IntentUris.toSafeIntent(uri) ?: return false
    val activity = appContext.currentActivity
    return try {
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      true
    } catch (_: ActivityNotFoundException) {
      false
    } catch (_: SecurityException) {
      false
    }
  }

  private fun isHttpUrl(url: String) =
    url.startsWith("https://", ignoreCase = true) || url.startsWith("http://", ignoreCase = true)
}
