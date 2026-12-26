package com.vidorax.media.engine

import android.content.Context
import com.vidorax.media.model.DownloadSettings
import com.vidorax.media.model.DownloadWindow
import com.vidorax.media.model.LowMemoryMode
import com.vidorax.media.MediaServices
import com.vidorax.media.net.AndroidDeviceConditions
import com.vidorax.media.net.AndroidNetworkGate
import com.vidorax.media.net.HttpClient
import com.vidorax.media.plan.AndroidDecoderSupport
import com.vidorax.media.plan.DashPlanner
import com.vidorax.media.plan.HlsPlanner
import com.vidorax.media.plan.Probe
import com.vidorax.media.process.AndroidCodecSupport
import com.vidorax.media.process.RoutingTranscoder
import com.vidorax.media.process.MediaProcessor
import com.vidorax.media.process.Remuxer
import com.vidorax.media.process.TransformerTranscoder
import com.vidorax.media.runner.BackgroundDownloads
import com.vidorax.media.runner.DownloadNotificationText
import com.vidorax.media.transfer.HlsTransfer
import com.vidorax.media.transfer.ProgressiveTransfer
import com.vidorax.media.analyze.BrowserIdentity

/**
 * The single place the module obtains the download engine, as one process-wide instance wired to the shared
 * [MediaServices]. One HTTP client (public hosts only, session cookies per hop) serves the probe, the HLS and DASH
 * planners and both transfers; progressive files, unencrypted VOD HLS and DASH share verify → process → finalize →
 * library. Live and protected streams are refused by the classifier.
 */
object DownloadEngineProvider {
  @Volatile
  private var instance: DownloadEngine? = null

  fun get(context: Context): DownloadEngineApi =
    instance ?: synchronized(this) {
      instance ?: build(context.applicationContext).also { instance = it }
    }

  private fun build(context: Context): DownloadEngine {
    val services = MediaServices.get(context)
    // A link with no page behind it (pasted, shared) is fetched as the browser tab would fetch it.
    val http = HttpClient.create(defaultUserAgent = { BrowserIdentity.userAgent(context) })
    val planner = HlsPlanner(http, AndroidDecoderSupport)
    val dashPlanner = DashPlanner(http, AndroidDecoderSupport)
    val probe = Probe(http, planner, dashPlanner)
    val settings = readSettings(context)
    DownloadNotificationText.language = settings.language
    val engine = DownloadEngine(
      store = SqliteDownloadStore(services.database),
      prober = RealProber(probe),
      hls = RealHlsDownloads(planner, HlsTransfer(http), dashPlanner),
      dash = RealDashDownloads(probe),
      split = RealSplitDownloads(probe),
      // Lossless remux/merge with Media3's muxers; re-encoding only through the platform codecs (Transformer).
      processing = RealMediaProcessing(MediaProcessor(Remuxer(), RoutingTranscoder(TransformerTranscoder(context)), AndroidCodecSupport)),
      transfers = RealTransfers(ProgressiveTransfer(http)),
      // H20 Repair: a failed download's partial files are checked against the server through the same client.
      partialChecks = RealPartialChecks(http),
      verification = RealVerification,
      // #494: the extension each download asked for, kept until its file is named (survives a restart).
      preferredExtensions = PreferredExtensions(SharedPreferencesPreferredExtensionStorage(context)),
      // #480: each download's own "Wi-Fi only", kept while it can still run (survives a restart).
      networkChoices = NetworkChoices(SharedPreferencesNetworkChoiceStorage(context)),
      inspector = RealMediaInspector(services.mediaInfo),
      thumbnails = RealThumbnails(services.thumbnails),
      library = RealLibraryWriter(services.library),
      savedVideos = RealSavedVideos(services.savedVideos),
      // H4: the user's queues and start order, kept across restarts (SharedPreferences `vidorax_queue_order`).
      queueOrder = QueueOrderBook(SharedPreferencesQueueOrderStorage(context)),
      gallery = RealGalleryPublisher(services.galleryExport),
      paths = services.paths,
      // H12: "Keep both" / "Replace" downloads stay exempt from the same-bytes check across restarts.
      duplicateBypass = DuplicateBypass(SharedPreferencesDuplicateBypassStorage(context)),
      scope = services.scope,
      network = AndroidNetworkGate(context),
      device = AndroidDeviceConditions(context),
      initialSettings = settings,
      onSettingsChanged = {
        writeSettings(context, it)
        DownloadNotificationText.language = it.language
      },
      // The work folder and the library live on the same volume, so one free-space reading answers for both.
      freeSpace = { services.paths.workRoot.usableSpace },
      // #332: the saved retry limit applies from process start, before any JavaScript runs.
      retryLimit = { RetryLimit.current(context) },
      // #348: "Automatic" low memory mode follows the device.
      lowRamDevice = runCatching {
        context.getSystemService(android.app.ActivityManager::class.java)?.isLowRamDevice == true
      }.getOrDefault(false),
      // #446: mobile data beside Wi-Fi, requested only while a multi-connection download with the setting on runs.
      secondNetwork = com.vidorax.media.net.AndroidMobileData(context, http),
      // #347/#446: one line per multi-connection run that used mirrors or two networks (counts only, no URL).
      onRoutes = { id, report ->
        runCatching {
          android.util.Log.i(
            "VidoraSources",
            "download ${id.take(8)}: mirrors accepted=${report.mirrorsAccepted} rejected=${report.mirrorsRejected} " +
              "bytes=${report.bytesByRoute} dropped=${report.dropped}",
          )
        }
      },
    )
    // #299: credentials of a download are dropped when it completes, is cancelled or fails (memory only).
    com.vidorax.media.net.DownloadCredentials.install(context, engine.stateChanges, services.scope)
    // One runner per process: it observes the engine to keep transfers alive in the background, to show their
    // notifications, and to reconcile what a previous process left behind.
    // (H22: the home-screen widget follows the engine's state changes too, at most every 2 s.)
    com.vidorax.media.widget.DownloadsWidget.install(context, engine, services.scope)
    BackgroundDownloads.install(context, engine, services.scope) { engine.restore() }
    // H19: the subtitles chosen for a download are fetched beside the video once it completed (none by default).
    com.vidorax.media.subtitles.SubtitleDownloads.install(context, engine, services)
    return engine
  }

  /**
   * Download settings outlive the JavaScript runtime that set them: a download resumed at boot or after a
   * process death must obey Wi-Fi-only before anything in JavaScript has had a chance to run.
   */
  private fun prefs(context: Context) = context.getSharedPreferences(SETTINGS_FILE, Context.MODE_PRIVATE)

  private fun readSettings(context: Context): DownloadSettings {
    val stored = runCatching { prefs(context) }.getOrNull() ?: return DownloadSettings.DEFAULT
    val defaults = DownloadSettings.DEFAULT
    return DownloadSettings(
      maxConcurrent = stored.getInt(KEY_MAX_CONCURRENT, defaults.maxConcurrent)
        .coerceIn(DownloadSettings.MIN_CONCURRENT, DownloadSettings.MAX_CONCURRENT),
      wifiOnly = stored.getBoolean(KEY_WIFI_ONLY, defaults.wifiOnly),
      autoSaveToGallery = stored.getBoolean(KEY_AUTO_GALLERY, defaults.autoSaveToGallery),
      preferredMaxHeight = stored.getInt(KEY_MAX_HEIGHT, 0).takeIf { it > 0 },
      connectionsPerFile = stored.getInt(KEY_CONNECTIONS, defaults.connectionsPerFile)
        .coerceIn(DownloadSettings.MIN_CONNECTIONS, DownloadSettings.MAX_CONNECTIONS),
      speedLimitBytesPerSecond = stored.getLong(KEY_SPEED_LIMIT, 0L).takeIf { it > 0 },
      window = readWindow(stored),
      notOnRoaming = stored.getBoolean(KEY_NOT_ON_ROAMING, false),
      pauseOnLowBattery = stored.getBoolean(KEY_PAUSE_LOW_BATTERY, false),
      onlyWhileCharging = stored.getBoolean(KEY_ONLY_CHARGING, false),
      language = stored.getString(KEY_LANGUAGE, null) ?: "en",
      liveRecording = stored.getBoolean(KEY_LIVE_RECORDING, false),
      liveRecordingMaxMinutes = stored.getInt(KEY_LIVE_MAX_MINUTES, DownloadSettings.DEFAULT_LIVE_MAX_MINUTES)
        .coerceIn(DownloadSettings.MIN_LIVE_MAX_MINUTES, DownloadSettings.MAX_LIVE_MAX_MINUTES),
      autoResume = stored.getBoolean(KEY_AUTO_RESUME, true),
      bufferKb = stored.getInt(KEY_BUFFER_KB, DownloadSettings.DEFAULT_BUFFER_KB)
        .coerceIn(DownloadSettings.MIN_BUFFER_KB, DownloadSettings.MAX_BUFFER_KB),
      writeCacheKb = stored.getInt(KEY_WRITE_CACHE_KB, 0).coerceIn(0, DownloadSettings.MAX_WRITE_CACHE_KB),
      lowMemoryMode = LowMemoryMode.fromWire(stored.getString(KEY_LOW_MEMORY, null)),
      cooldownSeconds = stored.getInt(KEY_COOLDOWN, 0).coerceIn(0, DownloadSettings.MAX_COOLDOWN_SECONDS),
      exitWhenDone = stored.getBoolean(KEY_EXIT_WHEN_DONE, false),
      multiNetwork = stored.getBoolean(KEY_MULTI_NETWORK, false) && !stored.getBoolean(KEY_WIFI_ONLY, defaults.wifiOnly),
    )
  }

  /** #358: read by the runner when the last download ends (the engine's own copy may not be built yet). */
  fun exitWhenDone(context: Context): Boolean =
    runCatching { prefs(context).getBoolean(KEY_EXIT_WHEN_DONE, false) }.getOrDefault(false)

  /** F3: the download hours as stored ("start,end,days" with days like "1234567"); anything unreadable is no window. */
  private fun readWindow(stored: android.content.SharedPreferences): DownloadWindow? = runCatching {
    val raw = stored.getString(KEY_WINDOW, null) ?: return null
    val (start, end, days) = raw.split(",")
    DownloadWindow(start.toInt(), end.toInt(), days.map { it.digitToInt() }.toSet()).takeIf { it.days.isNotEmpty() }
  }.getOrNull()

  private fun writeSettings(context: Context, settings: DownloadSettings) {
    runCatching {
      prefs(context).edit()
        .putInt(KEY_MAX_CONCURRENT, settings.maxConcurrent)
        .putBoolean(KEY_WIFI_ONLY, settings.wifiOnly)
        .putBoolean(KEY_AUTO_GALLERY, settings.autoSaveToGallery)
        .putInt(KEY_MAX_HEIGHT, settings.preferredMaxHeight ?: 0)
        .putInt(KEY_CONNECTIONS, settings.connectionsPerFile)
        .putLong(KEY_SPEED_LIMIT, settings.speedLimitBytesPerSecond ?: 0L)
        .putString(
          KEY_WINDOW,
          settings.window?.let { "${it.startMinute},${it.endMinute},${it.days.sorted().joinToString("")}" },
        )
        .putBoolean(KEY_NOT_ON_ROAMING, settings.notOnRoaming)
        .putBoolean(KEY_PAUSE_LOW_BATTERY, settings.pauseOnLowBattery)
        .putBoolean(KEY_ONLY_CHARGING, settings.onlyWhileCharging)
        .putString(KEY_LANGUAGE, settings.language)
        .putBoolean(KEY_LIVE_RECORDING, settings.liveRecording)
        .putInt(KEY_LIVE_MAX_MINUTES, settings.liveRecordingMaxMinutes)
        .putBoolean(KEY_AUTO_RESUME, settings.autoResume)
        .putInt(KEY_BUFFER_KB, settings.bufferKb)
        .putInt(KEY_WRITE_CACHE_KB, settings.writeCacheKb)
        .putString(KEY_LOW_MEMORY, settings.lowMemoryMode.wire)
        .putInt(KEY_COOLDOWN, settings.cooldownSeconds)
        .putBoolean(KEY_EXIT_WHEN_DONE, settings.exitWhenDone)
        .putBoolean(KEY_MULTI_NETWORK, settings.multiNetwork)
        .apply()
    }
  }

  private const val SETTINGS_FILE = "vidorax-media-settings"
  private const val KEY_MAX_CONCURRENT = "maxConcurrent"
  private const val KEY_WIFI_ONLY = "wifiOnly"
  private const val KEY_AUTO_GALLERY = "autoSaveToGallery"
  private const val KEY_MAX_HEIGHT = "preferredMaxHeight"
  private const val KEY_CONNECTIONS = "connectionsPerFile"
  private const val KEY_SPEED_LIMIT = "speedLimitBytesPerSecond"
  private const val KEY_WINDOW = "downloadWindow"
  private const val KEY_NOT_ON_ROAMING = "notOnRoaming"
  private const val KEY_PAUSE_LOW_BATTERY = "pauseOnLowBattery"
  private const val KEY_ONLY_CHARGING = "onlyWhileCharging"
  private const val KEY_LANGUAGE = "language"
  private const val KEY_LIVE_RECORDING = "liveRecording"
  private const val KEY_LIVE_MAX_MINUTES = "liveRecordingMaxMinutes"
  private const val KEY_AUTO_RESUME = "autoResume"
  private const val KEY_BUFFER_KB = "bufferKb"
  private const val KEY_WRITE_CACHE_KB = "writeCacheKb"
  private const val KEY_LOW_MEMORY = "lowMemoryMode"
  private const val KEY_COOLDOWN = "cooldownSeconds"
  private const val KEY_EXIT_WHEN_DONE = "exitWhenDone"
  private const val KEY_MULTI_NETWORK = "multiNetwork"
}
