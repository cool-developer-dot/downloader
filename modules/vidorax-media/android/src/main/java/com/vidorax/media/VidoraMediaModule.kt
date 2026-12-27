package com.vidorax.media

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.vidorax.media.archive.ArchiveRefusedException
import com.vidorax.media.archive.toArchiveJs
import com.vidorax.media.bridge.DownloadBandwidthRecord
import com.vidorax.media.safety.ContentSniff
import com.vidorax.media.safety.FileSafety
import com.vidorax.media.bridge.DownloadSettingsRecord
import com.vidorax.media.bridge.EnqueueRequestRecord
import com.vidorax.media.bridge.LeftoverFilesRecord
import com.vidorax.media.bridge.LegacyMetadataRecord
import com.vidorax.media.bridge.LibraryQueryRecord
import com.vidorax.media.bridge.PageFetchRequestRecord
import com.vidorax.media.bridge.ProbeRequestRecord
import com.vidorax.media.library.EditRequestRecord
import com.vidorax.media.library.MediaEditor
import com.vidorax.media.library.LengthProbe
import com.vidorax.media.bridge.toJs
import com.vidorax.media.bridge.toSourceJs
import com.vidorax.media.net.NetworkOptions
import com.vidorax.media.engine.DownloadEngineApi
import com.vidorax.media.engine.DownloadEngineProvider
import com.vidorax.media.incoming.IncomingMedia
import com.vidorax.media.incoming.IncomingMediaIntents
import com.vidorax.media.incoming.IncomingMediaReader
import com.vidorax.media.library.TreeExport
import com.vidorax.media.library.DeviceVideos
import com.vidorax.media.library.ThumbnailExport
import com.vidorax.media.library.FrameExport
import com.vidorax.media.library.GifExport
import com.vidorax.media.library.GifRequestRecord
import android.graphics.Bitmap
import expo.modules.kotlin.sharedobjects.SharedRef
import com.vidorax.media.player.ActivityVisibility
import com.vidorax.media.library.PrivateVault
import com.vidorax.media.player.PictureInPictureAutoEnter
import com.vidorax.media.player.Volume
import com.vidorax.media.runner.NotificationOptions
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import com.vidorax.media.subtitles.SubtitleDownloads
import com.vidorax.media.subtitles.SubtitleExport
import com.vidorax.media.subtitles.toSubtitleJs
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicReference

/**
 * The `VidoraMedia` Expo module; its contract is src/VidoraMedia.types.ts. It only converts arguments, delegates to
 * [MediaServices] and the download engine, and forwards their events. Rejection codes come from MediaErrors.kt.
 */
class VidoraMediaModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val services: MediaServices get() = MediaServices.get(context)
  private val engine: DownloadEngineApi get() = DownloadEngineProvider.get(context)
  private val deviceVideos: DeviceVideos get() = DeviceVideos(context)

  private fun editor() = MediaEditor(context, services.library, services.paths, services.mediaInfo, services.thumbnails)

  private var volume: Volume? = null

  private fun volume(): Volume = volume ?: Volume(context).also { volume = it }

  private val pictureInPicture = PictureInPictureAutoEnter()

  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile private var hasIncomingMediaListeners = false

  // A file that arrived while JavaScript did not listen, handed out by consumeIncomingMedia.
  private val unclaimedIncomingMedia = AtomicReference<IncomingMedia?>(null)

  private fun takeIncomingMedia(intent: android.content.Intent?): IncomingMedia? =
    IncomingMediaReader(context.contentResolver).take(intent)?.also { services.incomingMedia.put(it) }

  private fun incomingMediaFor(token: String): IncomingMedia {
    if (!IncomingMediaIntents.isToken(token)) throw InvalidRequestException("Not an incoming file token")
    return services.incomingMedia.get(token) ?: throw NotFoundException("The file is no longer available")
  }

  private val activityVisibility = ActivityVisibility { inPictureInPicture ->
    sendEvent(ON_ACTIVITY_STOP, mapOf("inPictureInPicture" to inPictureInPicture))
  }

  override fun definition() = ModuleDefinition {
    Name("VidoraMedia")

    Events(
      ON_DOWNLOAD_PROGRESS,
      ON_DOWNLOAD_STATE_CHANGE,
      ON_LIBRARY_CHANGE,
      ON_VOLUME_CHANGE,
      ON_ACTIVITY_STOP,
      ON_INCOMING_MEDIA,
    )

    OnCreate {
      val media = services
      val downloads = engine
      media.scope.launch {
        media.legacyImport.run()
        // Files removed or moved outside VidoraX since the last run: their rows must not look playable.
        runCatching { media.library.removeMissingFiles() }
      }
      // #362: a force-stop drops scheduled jobs; watched links get their hourly check back at the next start.
      media.scope.launch { runCatching { com.vidorax.media.watch.Watches.schedule(context) } }
      // #944: the watched folder, and what came into it while VidoraX was closed.
      media.scope.launch { runCatching { com.vidorax.media.watch.FolderWatch.resume(context) } }
      // This scope ends with the JavaScript runtime, so a reload never leaves a second set of forwarders behind.
      val events = appContext.backgroundCoroutineScope
      events.launch { media.library.changes.collect { sendEvent(ON_LIBRARY_CHANGE, it.toJs()) } }
      events.launch { downloads.progress.collect { sendEvent(ON_DOWNLOAD_PROGRESS, it.toJs()) } }
      events.launch {
        downloads.stateChanges.collect { sendEvent(ON_DOWNLOAD_STATE_CHANGE, mapOf("record" to it.toJs())) }
      }
      mainHandler.post { activityVisibility.attach(appContext.currentActivity) }
    }

    // Lifecycle observers are main-thread only; this callback can also run while the module is created from JS.
    OnActivityEntersForeground {
      runCatching { com.vidorax.media.watch.FolderWatch.resume(context) }
      mainHandler.post { activityVisibility.attach(appContext.currentActivity) }
    }

    OnStartObserving(ON_VOLUME_CHANGE) {
      volume().observe { sendEvent(ON_VOLUME_CHANGE, mapOf("volume" to it)) }
    }

    OnStopObserving(ON_VOLUME_CHANGE) {
      volume?.stopObserving()
    }

    OnStartObserving(ON_INCOMING_MEDIA) { hasIncomingMediaListeners = true }

    OnStopObserving(ON_INCOMING_MEDIA) { hasIncomingMediaListeners = false }

    // "Open with VidoraX" while the app runs (singleTask): the file goes to JavaScript as a token.
    OnNewIntent { intent ->
      val media = takeIncomingMedia(intent) ?: return@OnNewIntent
      if (hasIncomingMediaListeners) {
        sendEvent(ON_INCOMING_MEDIA, media.toJs())
      } else {
        unclaimedIncomingMedia.set(media)
      }
    }

    OnDestroy {
      volume?.stopObserving()
      mainHandler.post { activityVisibility.detach() }
    }

    // Home / Recents while a video plays: Android 8–11 need PiP requested right here (see PictureInPictureAutoEnter).
    OnUserLeavesActivity {
      appContext.currentActivity?.let { pictureInPicture.onUserLeaveHint(it) }
    }

    // Probing and downloads

    AsyncFunction("probe") Coroutine { request: ProbeRequestRecord ->
      engine.probe(request.toModel()).toJs()
    }

    // A pasted/shared link read the way its tab would navigate to it, before the WebView plays anything. Returns the
    // page's bytes (bounded) or says the link is media itself; nothing on the page is executed.
    AsyncFunction("fetchPage") Coroutine { request: PageFetchRequestRecord ->
      val model = request.toModel()
      withContext(Dispatchers.IO) { services.pageFetcher.fetch(model) }.toJs()
    }

    AsyncFunction("enqueue") Coroutine { request: EnqueueRequestRecord ->
      engine.enqueue(request.toModel()).toJs()
    }

    // One download per video: an existing download or saved copy of the same video is returned instead
    AsyncFunction("enqueueUnique") Coroutine { request: EnqueueRequestRecord ->
      engine.enqueueUnique(request.toModel()).toJs()
    }

    AsyncFunction("findDuplicate") Coroutine { request: EnqueueRequestRecord ->
      engine.findDuplicate(request.toModel())?.toJs()
    }

    // The app's "Download notifications" setting for the native runner (kept, so it holds before JavaScript runs)

    // #913 Intruder Selfie: a photo with the front camera after a wrong PIN, kept for the owner only.
    AsyncFunction("takeWrongPinPhoto") Coroutine { ->
      val jpeg = com.vidorax.media.security.FrontCamera.photo(context)
      if (jpeg != null) withContext(Dispatchers.IO) { com.vidorax.media.security.WrongPinPhotos.of(context).save(jpeg, System.currentTimeMillis()) }
      jpeg != null
    }

    AsyncFunction("listWrongPinPhotos") { ->
      com.vidorax.media.security.WrongPinPhotos.of(context).list()
        .map { mapOf("uri" to android.net.Uri.fromFile(it.file).toString(), "takenAt" to it.takenAt.toDouble()) }
    }

    AsyncFunction("deleteWrongPinPhotos") { takenAt: Double? -> com.vidorax.media.security.WrongPinPhotos.of(context).delete(takenAt?.toLong()) }

    // #944 Watch Folder: a picked folder (null: the phone's Downloads) whose new videos and songs join the library.
    AsyncFunction("getWatchedFolder") { -> com.vidorax.media.watch.FolderWatch.status(context) }

    AsyncFunction("watchFolder") Coroutine { treeUri: String?, label: String ->
      com.vidorax.media.watch.FolderWatch.begin(context, com.vidorax.media.watch.FolderWatch.requireTree(treeUri), label)
      com.vidorax.media.watch.FolderWatch.status(context)
    }

    AsyncFunction("stopWatchingFolder") { -> com.vidorax.media.watch.FolderWatch.end(context) }

    // #362 Link Polling, #504 Update Detection, #363 RSS: watched links and feeds (JSON in, JSON out).
    AsyncFunction("watchList") { -> com.vidorax.media.watch.Watches.listJson(context) }

    AsyncFunction("watchAdd") Coroutine { url: String, kind: String?, intervalHours: Int, autoDownload: Boolean ->
      withContext(Dispatchers.IO) { com.vidorax.media.watch.Watches.add(context, url, kind, intervalHours, autoDownload) }
    }

    AsyncFunction("watchUpdate") { id: String, intervalHours: Int?, autoDownload: Boolean? ->
      com.vidorax.media.watch.Watches.update(context, id, intervalHours, autoDownload)
    }

    AsyncFunction("watchRemove") { id: String -> com.vidorax.media.watch.Watches.remove(context, id) }

    AsyncFunction("watchCheck") Coroutine { id: String ->
      withContext(Dispatchers.IO) { com.vidorax.media.watch.Watches.checkNow(context, id) }
    }

    // #505: the download rules for background feed downloads (the app sends them whenever they change).
    AsyncFunction("setBulkRules") { json: String -> com.vidorax.media.watch.BulkRules.save(context, json) }

    AsyncFunction("setDownloadNotificationsEnabled") { enabled: Boolean ->
      com.vidorax.media.runner.DownloadNotificationsToggle.setEnabled(context, enabled)
    }

    // B20: downloads carry the cookies of the browser profile being browsed (see ActiveWebCookies).
    AsyncFunction("setCookieProfile") { name: String ->
      com.vidorax.media.net.ActiveWebCookies.use(name)
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

    // B11: the live incognito session's jar for downloads started in an incognito tab (null ends it). Never global.
    AsyncFunction("setIncognitoCookieProfile") { name: String? ->
      com.vidorax.media.net.IncognitoWebCookies.use(name)
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

    AsyncFunction("pause") Coroutine { id: String -> engine.pause(id) }

    AsyncFunction("resume") Coroutine { id: String -> engine.resume(id) }

    AsyncFunction("retry") Coroutine { id: String -> engine.retry(id) }

    // #299: a download started with sign-in needs its user name and password again after a process death or a failure.
    // JavaScript learns only where to sign in; the credentials themselves never come back from native code.
    Function("downloadNeedsCredentials") { id: String ->
      engine // the provider restores which downloads use sign-in
      com.vidorax.media.net.DownloadCredentials.neededFor(id)?.let { mapOf("origin" to it.origin, "realm" to it.realm) }
    }

    AsyncFunction("setDownloadCredentials") { id: String, credentials: com.vidorax.media.bridge.CredentialsRecord ->
      engine
      com.vidorax.media.net.DownloadCredentials.restore(id, credentials.toModel())
    }

    AsyncFunction("cancel") Coroutine { id: String -> engine.cancel(id) }

    AsyncFunction("removeDownload") Coroutine { id: String -> engine.removeDownload(id) }

    AsyncFunction("pauseAll") Coroutine { -> engine.pauseAll() }

    AsyncFunction("resumeAll") Coroutine { -> engine.resumeAll() }

    // H4: queues and start order (Priority, Move Priority, Multiple Queues); every call returns the new state

    AsyncFunction("getDownloadQueues") Coroutine { -> engine.downloadQueues().toJs() }

    AsyncFunction("setDownloadOrder") Coroutine { ids: List<String> ->
      engine.setDownloadOrder(ids.take(com.vidorax.media.engine.QueueOrder.MAX_ORDERED)).toJs()
    }

    AsyncFunction("moveDownloadsToQueue") Coroutine { ids: List<String>, queueId: String ->
      engine.moveDownloadsToQueue(ids.take(com.vidorax.media.engine.QueueOrder.MAX_ORDERED), queueId).toJs()
    }

    AsyncFunction("setDownloadQueues") Coroutine { queues: List<com.vidorax.media.bridge.DownloadQueueRecord> ->
      engine.setDownloadQueues(queues.take(com.vidorax.media.engine.QueueOrder.MAX_QUEUES + 1).map { it.toModel() }).toJs()
    }

    // #347: a download's mirrors (other links to the same file); each is checked before any part uses it.
    AsyncFunction("getDownloadMirrors") Coroutine { id: String -> engine.downloadMirrors(id) }

    AsyncFunction("setDownloadMirrors") Coroutine { id: String, urls: List<String> ->
      engine.setDownloadMirrors(id, com.vidorax.media.bridge.mirrorUrls(urls))
    }

    AsyncFunction("listDownloads") Coroutine { ->
      engine.listDownloads().map { it.toJs() }
    }

    AsyncFunction("setDownloadSettings") Coroutine { settings: DownloadSettingsRecord ->
      // Notification alert options are the runner's, not the engine's: saved for DownloadNotifications to read.
      NotificationOptions.saveFromJs(
        context,
        settings.notificationSound,
        settings.notificationVibrate,
        settings.notificationSilent,
      )
      engine.setDownloadSettings(settings.toModel())
      // Advanced network options belong to the HTTP client (net/NetworkOptions); unsent = today's. The User-Agent and
      // timeouts are also saved for downloads resumed before JavaScript runs; headers stay in memory only.
      NetworkOptions.applyFromJs(
        context,
        settings.userAgent,
        settings.customHeaders,
        settings.connectTimeoutSeconds,
        settings.readTimeoutSeconds,
      )
      // #332: the retry limit (null = Automatic, today's 5), saved for downloads resumed before JavaScript runs.
      com.vidorax.media.engine.RetryLimit.applyFromJs(context, settings.retryLimit)
    }

    AsyncFunction("clearTempFiles") Coroutine { -> engine.clearTempFiles() }

    AsyncFunction("measureLeftoverFiles") Coroutine { options: LeftoverFilesRecord? ->
      engine.measureLeftovers((options ?: LeftoverFilesRecord()).keep()).toJs()
    }

    AsyncFunction("cleanLeftoverFiles") Coroutine { options: LeftoverFilesRecord? ->
      engine.cleanLeftovers((options ?: LeftoverFilesRecord()).keep()).toJs()
    }

    AsyncFunction("setDownloadBandwidth") Coroutine { id: String, options: DownloadBandwidthRecord ->
      engine.setDownloadBandwidth(id, options.limit(), options.priority == true).map { it.toJs() }
    }

    AsyncFunction("setDownloadStartAt") Coroutine { id: String, startAt: Double? ->
      val at = startAt?.takeIf { !it.isNaN() && it > 0 }?.toLong()
      engine.setDownloadStartAt(id, at).toJs()
    }

    AsyncFunction("stopRecording") Coroutine { id: String ->
      engine.stopRecording(id).toJs()
    }

    AsyncFunction("listDownloadBandwidth") Coroutine { ->
      engine.listDownloadBandwidth().map { it.toJs() }
    }

    // H20 File integrity: Checksum Verify (#409), Repair Partial File (#412) and Play While Downloading (#411).

    AsyncFunction("getChecksum") Coroutine { id: String ->
      val checksums = com.vidorax.media.library.Checksums.shared(services)
      mapOf("sha256" to checksums.cached(id), "computing" to checksums.isComputing(id))
    }

    // Resolves with the SHA-256 (stored for next time), or null when it was cancelled.
    AsyncFunction("computeChecksum") Coroutine { id: String ->
      com.vidorax.media.library.Checksums.shared(services).compute(id)
    }

    Function("getChecksumProgress") { id: String ->
      com.vidorax.media.library.Checksums.shared(services).progress(id)?.let {
        mapOf("bytesDone" to it.bytesDone.toDouble(), "totalBytes" to it.totalBytes.toDouble())
      }
    }

    Function("cancelChecksum") { id: String ->
      com.vidorax.media.library.Checksums.shared(services).cancel(id)
    }

    Function("getRepairInfo") { id: String ->
      com.vidorax.media.engine.PartialRepair.partialBytes(services.paths.workDir(id)).takeIf { it > 0 }?.let {
        mapOf("partialBytes" to it.toDouble())
      }
    }

    AsyncFunction("repairDownload") Coroutine { id: String -> engine.repairPartial(id).wire }

    // Whether it can be played now, without opening anything.
    AsyncFunction("checkPlayable") Coroutine { id: String ->
      val record = engine.listDownloads().firstOrNull { it.id == id }
      com.vidorax.media.files.PlayableSources.answer(context, record, services.paths.workDir(id), open = false)
    }

    AsyncFunction("getPlayableSource") Coroutine { id: String ->
      val record = engine.listDownloads().firstOrNull { it.id == id }
      com.vidorax.media.files.PlayableSources.answer(context, record, services.paths.workDir(id), open = true)
    }

    Function("releasePlayableSource") { uri: String ->
      com.vidorax.media.files.PlayableSources.release(uri)
    }

    // Completions for JavaScript to count once (the in-app review), including ones that happened while it was not running

    AsyncFunction("listCompletedDownloads") Coroutine { ->
      engine.listCompletions().map { mapOf("id" to it.downloadId, "completedAt" to it.completedAt.toDouble()) }
    }

    AsyncFunction("acknowledgeCompletedDownloads") Coroutine { ids: List<String> ->
      engine.acknowledgeCompletions(ids.take(MAX_ACKNOWLEDGE_IDS))
    }

    // H6 (#422): a crossed data limit as a system notification (JavaScript decides when and sends the translated text)

    AsyncFunction("showDataLimitNotification") { period: String, title: String, text: String ->
      com.vidorax.media.runner.DataLimitNotice.show(context, period, title, text)
    }

    // Videos already on the device (read-only; empty until the user grants the media permission)

    AsyncFunction("listDeviceVideos") Coroutine { limit: Int, offset: Int ->
      val videos = withContext(Dispatchers.IO) { deviceVideos.list(limit.coerceIn(1, 500), maxOf(offset, 0)) }
      mapOf(
        "permissionGranted" to deviceVideos.hasPermission(),
        "access" to deviceVideos.access().name.lowercase(),
        "items" to videos.map { video ->
          mapOf(
            "id" to video.id,
            "uri" to video.uri,
            "title" to video.title,
            "durationMs" to video.durationMs,
            "sizeBytes" to video.sizeBytes,
            "width" to video.width,
            "height" to video.height,
            "addedAt" to video.addedAt,
            "mimeType" to video.mimeType,
          )
        },
      )
    }

    // H19 Subtitles: the tracks a stream offers (never their URLs), a download's choice, and its saved files

    AsyncFunction("probeSubtitles") Coroutine { request: ProbeRequestRecord ->
      val model = request.toModel()
      SubtitleDownloads.require { engine }.tracks(model.url, model.kind, model.request).map { it.toSubtitleJs() }
    }

    AsyncFunction("setDownloadSubtitles") Coroutine { id: String, trackIds: List<String> ->
      SubtitleDownloads.require { engine }.choose(id, trackIds)
    }

    AsyncFunction("getDownloadSubtitles") Coroutine { id: String -> SubtitleDownloads.require { engine }.record(id)?.toSubtitleJs() }

    AsyncFunction("readSubtitle") Coroutine { id: String, index: Int ->
      val file = SubtitleDownloads.require { engine }.file(id, index) ?: throw NotFoundException("No such subtitle")
      withContext(Dispatchers.IO) { file.readText(Charsets.UTF_8) }
    }

    AsyncFunction("shareSubtitleText") Coroutine { fileName: String, text: String ->
      val (file, mime) = withContext(Dispatchers.IO) { SubtitleExport.write(services.paths, fileName, text) }
      withContext(Dispatchers.Main) { SubtitleExport.share(context, appContext.currentActivity, file, mime) }
    }

    // #510 Cross-device sync: the download queue as a .json file through the share sheet (Quick Share, Bluetooth…);
    // the other phone imports it in Download history → Queue backup.
    AsyncFunction("shareQueueFile") Coroutine { fileName: String, text: String ->
      val (file, mime) = withContext(Dispatchers.IO) { SubtitleExport.write(services.paths, fileName, text, SubtitleExport.QUEUE_TYPES) }
      withContext(Dispatchers.Main) { SubtitleExport.share(context, appContext.currentActivity, file, mime) }
    }

    // Library

    AsyncFunction("listLibrary") Coroutine { query: LibraryQueryRecord ->
      services.library.list(query.toModel()).toJs()
    }

    AsyncFunction("getLibraryItem") Coroutine { id: String ->
      services.library.get(id)?.toJs()
    }

    AsyncFunction("getLibraryItems") Coroutine { ids: List<String> ->
      services.library.getMany(ids).map { it.toJs() }
    }

    // P9 #711: lengths of library videos with none recorded, measured from their own files with the existing MediaInfo
    // probe, at most 10 per call (library/LengthProbe.kt). JavaScript keeps them; nothing is written here.
    AsyncFunction("probeLibraryLengths") Coroutine { ids: List<String> ->
      LengthProbe({ services.library.get(it) }, { services.mediaInfo.read(it).durationMs })
        .lengths(ids)
        .map { mapOf("id" to it.id, "durationMs" to it.durationMs) }
    }

    AsyncFunction("applyLegacyMetadata") Coroutine { entries: List<LegacyMetadataRecord> ->
      val metadata = entries.map { it.toModel() }
      // The import creates the items this metadata describes: wait for it when it is still running.
      services.legacyImport.run()
      services.library.applyLegacyMetadata(metadata)
    }

    AsyncFunction("getAdjacentLibraryItems") Coroutine { id: String, query: LibraryQueryRecord ->
      services.library.adjacent(id, query.toModel()).toJs()
    }

    AsyncFunction("getLibrarySiteCounts") Coroutine { ->
      services.library.siteCounts().map { it.toJs() }
    }

    AsyncFunction("renameLibraryItem") Coroutine { id: String, title: String ->
      services.library.rename(id, title).toJs()
    }

    AsyncFunction("setFavorite") Coroutine { id: String, favorite: Boolean ->
      services.library.setFavorite(id, favorite)
    }

    AsyncFunction("deleteLibraryItems") Coroutine { ids: List<String> ->
      services.library.delete(ids)
    }

    AsyncFunction("reconcileLibrary") Coroutine { ids: List<String>? ->
      services.library.removeMissingFiles(ids)
    }

    // Edit after download (#374, #376): trim or convert a library item into a NEW library item (library/MediaEditor,
    // Media3 Transformer). The original file is never modified. One edit at a time.

    AsyncFunction("getTrimStart") Coroutine { id: String, positionMs: Double ->
      editor().keyframeAtOrBefore(id, positionMs.toLong())?.toDouble()
    }

    AsyncFunction("startEdit") Coroutine { request: EditRequestRecord ->
      editor().edit(request.toModel()).toJs()
    }

    Function("getEditProgress") { MediaEditor.progress() }

    AsyncFunction("cancelEdit") Coroutine { -> MediaEditor.cancel() }

    AsyncFunction("saveToGallery") Coroutine { ids: List<String> ->
      services.galleryExport.save(ids)
    }

    // Save cover image (#371): the item's thumbnail as a JPEG in Pictures/VidoraX.
    AsyncFunction("saveThumbnailToGallery") Coroutine { id: String ->
      ThumbnailExport(context, services.library).save(id)
    }

    // P10 Screenshot & edit tools (#675, #680). `frame` is expo-video's VideoThumbnail from generateThumbnailsAsync: a
    // native Bitmap passed by reference (never through JavaScript), at the video's own size when no maxWidth/maxHeight
    // was asked. Saved like a cover image (a JPEG in Pictures/VidoraX); Share writes one private copy for the share sheet.
    AsyncFunction("saveFrameToGallery") Coroutine { frame: SharedRef<Bitmap>, title: String ->
      ThumbnailExport(context, services.library).saveFrame(frame.ref, title)
    }

    AsyncFunction("shareFrame") Coroutine { frame: SharedRef<Bitmap>, title: String ->
      val file = withContext(Dispatchers.IO) { FrameExport.writeShareCopy(services.paths, frame.ref, title) }
      withContext(Dispatchers.Main) { FrameExport.share(context, appContext.currentActivity, file) }
    }

    // The edit kinds this build's editor runs; JavaScript offers Compress only when "compress" is listed.
    Function("getEditKinds") { MediaEditor.kinds() }

    // ── P12 Export extras (#676, #682, #684) ──
    // Merge videos and Change speed are `startEdit` kinds ("merge", "speed" in getEditKinds). Create GIF runs under the
    // same one-edit lock, progress and Cancel (getEditProgress, cancelEdit, the notification), but makes a GIF in
    // Pictures/VidoraX instead of a library item; shareGif shares its private copy by the name the result gave.
    AsyncFunction("startGifExport") Coroutine { request: GifRequestRecord ->
      editor().gif(request.toModel(), ThumbnailExport(context, services.library)).toJs()
    }

    AsyncFunction("shareGif") Coroutine { shareName: String ->
      val file = withContext(Dispatchers.IO) { GifExport.shareFile(services.paths, shareName) }
      withContext(Dispatchers.Main) { GifExport.share(context, appContext.currentActivity, file) }
    }
    // ── end P12 ──

    AsyncFunction("openWith") Coroutine { id: String ->
      val item = services.library.requireFiles(listOf(id)).single()
      withContext(Dispatchers.Main) { services.fileActions.openWith(appContext.currentActivity, item) }
    }

    AsyncFunction("share") Coroutine { ids: List<String> ->
      if (ids.isEmpty()) throw InvalidRequestException("Nothing to share")
      val items = services.library.requireFiles(ids)
      withContext(Dispatchers.Main) { services.fileActions.share(appContext.currentActivity, items) }
    }

    // Files made in VidoraX (`my-files/`): opened with or shared to another app.
    AsyncFunction("handOverMyFiles") Coroutine { paths: List<String>, mimeTypes: List<String>, share: Boolean ->
      withContext(Dispatchers.Main) { services.fileActions.handOver(appContext.currentActivity, paths, mimeTypes, share) }
    }

    // Private downloads (#459, #463): an encrypted vault in no-backup storage (library/PrivateVault). The library is
    // only read here; JavaScript removes the original through its usual delete path once moveToVault resolves.

    AsyncFunction("moveToVault") Coroutine { id: String ->
      PrivateVault(context, services.library).moveIn(id)
    }

    AsyncFunction("listVault") Coroutine { ->
      PrivateVault(context, services.library).list()
    }

    AsyncFunction("getVaultThumbnail") Coroutine { vaultId: String ->
      PrivateVault(context, services.library).thumbnail(vaultId)
    }

    AsyncFunction("openVaultItem") Coroutine { vaultId: String ->
      PrivateVault(context, services.library).openForPlayback(vaultId)
    }

    AsyncFunction("clearVaultPlayback") Coroutine { ->
      PrivateVault(context, services.library).clearPlayback()
    }

    AsyncFunction("cleanUpVault") Coroutine { ->
      PrivateVault(context, services.library).cleanUp()
    }

    AsyncFunction("deleteVaultItem") Coroutine { vaultId: String ->
      PrivateVault(context, services.library).delete(vaultId)
    }

    AsyncFunction("exportVaultItemToGallery") Coroutine { vaultId: String ->
      PrivateVault(context, services.library).exportToGallery(vaultId)
    }

    AsyncFunction("exportVaultItemToFolder") Coroutine { vaultId: String, treeUri: String ->
      PrivateVault(context, services.library).exportToFolder(vaultId, treeUri)
    }

    Function("getVaultProgress") { key: String ->
      PrivateVault.progress(key)?.let { (done, total) ->
        mapOf("bytesDone" to done.toDouble(), "totalBytes" to total.toDouble())
      }
    }

    // "Also remove the Gallery copy": only the copy VidoraX recorded making, in its own gallery folders; Android's own
    // delete dialog where it requires one (its answer arrives in OnActivityResult).

    AsyncFunction("removeGalleryCopy") Coroutine { uri: String ->
      com.vidorax.media.library.GalleryCopyRemoval
        .create(context, services.database, services.library) { appContext.currentActivity }
        .remove(uri).wire
    }

    OnActivityResult { _, payload ->
      com.vidorax.media.library.ActivityGalleryDeleteConsent.onActivityResult(payload.requestCode, payload.resultCode)
      com.vidorax.media.library.SaveCopyAs.onActivityResult(payload.requestCode, payload.resultCode, payload.data)
    }

    // #512 Save to cloud: Android's save screen (cloud apps included), then the finished file is written there.
    AsyncFunction("saveCopyAs") Coroutine { id: String ->
      com.vidorax.media.library.SaveCopyAs(context, services.library) { appContext.currentActivity }.save(id)
    }

    Function("getSaveCopyProgress") { id: String ->
      com.vidorax.media.library.SaveCopyAs.progress(id)?.let { (done, total) ->
        mapOf("bytesDone" to done.toDouble(), "totalBytes" to total.toDouble())
      }
    }

    // #507 Cloud folder: the videos of a picked folder copied into the library (already saved ones skipped).
    AsyncFunction("importFromFolder") Coroutine { treeUri: String ->
      val summary = com.vidorax.media.library.FolderImport(context) { media -> services.incomingImport.import(media) }.run(treeUri)
      mapOf(
        "found" to summary.found,
        "imported" to summary.imported,
        "duplicates" to summary.duplicates,
        "failed" to summary.failed,
        "stopped" to summary.stopped,
      )
    }

    Function("getFolderImportProgress") { -> com.vidorax.media.library.FolderImport.progress() }

    Function("cancelFolderImport") { com.vidorax.media.library.FolderImport.cancel() }

    AsyncFunction("getStorageStats") Coroutine { ->
      services.storageUsage.read().toJs()
    }

    // Files opened from other apps

    Function("consumeIncomingMedia") {
      (unclaimedIncomingMedia.getAndSet(null) ?: takeIncomingMedia(appContext.currentActivity?.intent))?.toJs()
    }

    Function("getIncomingMediaSource") { token: String ->
      if (!IncomingMediaIntents.isToken(token)) null else services.incomingMedia.get(token)?.toSourceJs()
    }

    AsyncFunction("importIncomingMedia") Coroutine { token: String ->
      services.incomingImport.import(incomingMediaFor(token)).toJs()
    }

    // P8 #407 Extract Archive and #461 Malware Warning (files opened from other apps, library files).

    AsyncFunction("inspectIncomingArchive") Coroutine { token: String ->
      services.archiveImport.inspect(incomingMediaFor(token)).toArchiveJs()
    }

    AsyncFunction("extractIncomingArchive") Coroutine { token: String ->
      try {
        services.archiveImport.extract(incomingMediaFor(token)).toArchiveJs()
      } catch (e: ArchiveRefusedException) {
        mapOf("status" to "refused", "reason" to e.refusal.wire)
      }
    }

    AsyncFunction("discardIncomingArchive") Coroutine { ->
      services.archiveImport.discard()
    }

    AsyncFunction("checkIncomingFileSafety") Coroutine { token: String ->
      val media = incomingMediaFor(token)
      withContext(Dispatchers.IO) {
        val prefix = runCatching { context.contentResolver.openInputStream(media.uri)?.use(FileSafety::prefixOf) }.getOrNull()
        ContentSniff.assess(media.displayName ?: media.uri.lastPathSegment, prefix).let { with(FileSafety) { it.toJs() } }
      }
    }

    AsyncFunction("checkLibraryFileSafety") Coroutine { id: String ->
      val item = services.library.get(id) ?: throw NotFoundException("No such library item")
      withContext(Dispatchers.IO) {
        FileSafety.check(item.file, item.file.name).let { with(FileSafety) { it.toJs() } }
      }
    }

    // An online stream this phone cannot play, handed to another player app (headers without cookies).
    // ERR_INVALID_REQUEST for anything but http(s), ERR_NO_APP when no other installed app plays it.
    AsyncFunction("openStreamWith") Coroutine { url: String, mimeType: String?, title: String?, headers: Map<String, String>? ->
      val scheme = android.net.Uri.parse(url).scheme?.lowercase()
      if (scheme != "http" && scheme != "https") throw InvalidRequestException("Not a web address")
      val safe = headers.orEmpty().filterKeys { it.lowercase() in setOf("referer", "user-agent", "origin") }
      withContext(Dispatchers.Main) {
        services.fileActions.openStreamWith(appContext.currentActivity, url, mimeType, title, safe)
      }
    }

    AsyncFunction("openIncomingWith") Coroutine { token: String ->
      val media = incomingMediaFor(token)
      withContext(Dispatchers.Main) {
        services.fileActions.openIncomingWith(appContext.currentActivity, media.uri, media.mimeType, media.displayName)
      }
    }

    // Save location (#297): an extra copy of a finished item in a folder the user picked (library/TreeExport). The
    // library file is only read. ERR_FOLDER_ACCESS when the folder can no longer be written.

    AsyncFunction("copyToFolder") Coroutine { id: String, treeUri: String, subfolders: List<String> ->
      val copy = TreeExport(context, services.library).copy(id, treeUri, subfolders)
      mapOf(
        "documentUri" to copy.documentUri,
        "folderUri" to copy.folderUri,
        "name" to copy.name,
        "bytes" to copy.bytes.toDouble(),
      )
    }

    Function("getFolderCopyProgress") { id: String ->
      TreeExport(context, services.library).progress(id)?.let { (done, total) ->
        mapOf("bytesDone" to done.toDouble(), "totalBytes" to total.toDouble())
      }
    }

    AsyncFunction("hasFolderAccess") { treeUri: String ->
      TreeExport(context, services.library).hasAccess(treeUri)
    }

    AsyncFunction("releaseFolderAccess") { treeUri: String ->
      TreeExport(context, services.library).release(treeUri)
    }

    // Files: the files VidoraX's browser downloaded through Android's DownloadManager (pictures, documents, archives…).
    AsyncFunction("listSystemDownloads") Coroutine { ->
      withContext(Dispatchers.IO) { com.vidorax.media.files.SystemDownloads(context).list().map { it.toMap() } }
    }

    AsyncFunction("removeSystemDownloads") Coroutine { ids: List<String> ->
      withContext(Dispatchers.IO) { com.vidorax.media.files.SystemDownloads(context).remove(ids.mapNotNull { it.toLongOrNull() }) }
    }

    AsyncFunction("openSystemDownloadWith") Coroutine { id: String, mimeType: String?, title: String? ->
      val dl = id.toLongOrNull() ?: throw NotFoundException("No such download")
      withContext(Dispatchers.Main) { com.vidorax.media.files.SystemDownloads(context).openWith(appContext.currentActivity, dl, mimeType, title) }
    }

    AsyncFunction("shareSystemDownload") Coroutine { id: String, mimeType: String?, title: String? ->
      val dl = id.toLongOrNull() ?: throw NotFoundException("No such download")
      withContext(Dispatchers.Main) { com.vidorax.media.files.SystemDownloads(context).share(appContext.currentActivity, dl, mimeType, title) }
    }

    AsyncFunction("copySystemDownloadTo") Coroutine { id: String, targetPath: String ->
      val dl = id.toLongOrNull() ?: throw NotFoundException("No such download")
      val target = java.io.File(targetPath.removePrefix("file://"))
      if (!target.canonicalPath.startsWith(context.cacheDir.canonicalPath)) throw InvalidRequestException("Only into the app's cache")
      withContext(Dispatchers.IO) { com.vidorax.media.files.SystemDownloads(context).copyTo(dl, target) }
    }

    // Files: a downloaded `.zip` opens VidoraX's Extract screen (P8 #407) instead of another app.
    AsyncFunction("systemDownloadArchive") Coroutine { id: String, mimeType: String?, title: String?, sizeBytes: Double? ->
      val dl = id.toLongOrNull() ?: throw NotFoundException("No such download")
      withContext(Dispatchers.IO) {
        com.vidorax.media.files.SystemDownloads(context)
          .asIncomingArchive(dl, mimeType, title, sizeBytes?.toLong())
          ?.also { services.incomingMedia.put(it) }
          ?.toJs()
      }
    }

    // F15 Files: "SD card" and "Folders I added" (folders picked in Android's folder picker; read-only).
    Function("listGrantedFolders") { -> com.vidorax.media.files.FolderAccess(context.contentResolver).grantedTrees() }

    AsyncFunction("listFolderDocuments") Coroutine { treeUri: String, parentDocumentId: String? ->
      com.vidorax.media.files.FolderAccess(context.contentResolver).listDocuments(treeUri, parentDocumentId).map { it.toMap() }
    }

    // Big folders (a phone's DCIM/Camera): `details` false lists names and types only, several times faster; one
    // array per column instead of a map per child.
    AsyncFunction("listFolderChildren") Coroutine { treeUri: String, parentDocumentId: String?, details: Boolean ->
      com.vidorax.media.files.FolderAccess(context.contentResolver).listChildren(treeUri, parentDocumentId, details).toColumns()
    }

    // Files: a non-video file in a picked folder (PDF, Word, Excel…) opens in another app; read access travels with
    // the intent. ERR_INVALID_REQUEST outside the picked folders, ERR_NO_APP when no installed app opens it.
    AsyncFunction("openFolderDocumentWith") Coroutine { documentUri: String, mimeType: String?, title: String? ->
      val granted = com.vidorax.media.files.FolderAccess(context.contentResolver).grantedTrees()
      if (!com.vidorax.media.files.FolderAccess.coversDocument(documentUri, granted)) {
        throw InvalidRequestException("Not in a picked folder")
      }
      withContext(Dispatchers.Main) {
        services.fileActions.openIncomingWith(appContext.currentActivity, android.net.Uri.parse(documentUri), mimeType ?: "*/*", title)
      }
    }

    AsyncFunction("getFolderName") Coroutine { treeUri: String ->
      TreeExport(context, services.library).folderName(treeUri)
    }

    AsyncFunction("openFolder") Coroutine { folderUri: String ->
      withContext(Dispatchers.Main) {
        TreeExport(context, services.library).openFolder(appContext.currentActivity, folderUri)
      }
    }

    // Player helpers

    Function("getVolume") { volume().get() }

    Function("setVolume") { value: Double -> volume().set(value) }

    Function("setPictureInPictureAutoEnter") { armed: Boolean, aspectWidth: Int, aspectHeight: Int ->
      pictureInPicture.arm(armed, aspectWidth, aspectHeight)
    }
  }

  private companion object {
    const val ON_DOWNLOAD_PROGRESS = "onDownloadProgress"
    const val ON_DOWNLOAD_STATE_CHANGE = "onDownloadStateChange"
    const val ON_LIBRARY_CHANGE = "onLibraryChange"
    const val ON_VOLUME_CHANGE = "onVolumeChange"
    const val ON_ACTIVITY_STOP = "onActivityStop"
    const val ON_INCOMING_MEDIA = "onIncomingMedia"
    const val MAX_ACKNOWLEDGE_IDS = 1_000
  }
}
