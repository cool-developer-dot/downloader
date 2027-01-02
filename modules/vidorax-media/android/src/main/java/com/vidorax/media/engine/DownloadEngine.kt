package com.vidorax.media.engine

import com.vidorax.media.AlreadyDownloadedException
import com.vidorax.media.InvalidRequestException
import com.vidorax.media.InvalidStateException
import com.vidorax.media.NotFoundException
import com.vidorax.media.library.MediaMetadata
import com.vidorax.media.library.MediaTypes
import com.vidorax.media.library.StoragePaths
import com.vidorax.media.model.Container
import com.vidorax.media.model.isAudio
import com.vidorax.media.model.DownloadBandwidth
import com.vidorax.media.model.DownloadErrorCode
import com.vidorax.media.model.DownloadProgress
import com.vidorax.media.model.DownloadRecord
import com.vidorax.media.model.DownloadSettings
import com.vidorax.media.model.DownloadState
import com.vidorax.media.model.EnqueueRequest
import com.vidorax.media.model.EnqueueResult
import com.vidorax.media.model.LibraryItem
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.ProgressPhase
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SourceKind
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.DownloadCredentials
import com.vidorax.media.net.MediaHttpException
import com.vidorax.media.net.MediaNetworkException
import com.vidorax.media.net.MediaRefusedException
import com.vidorax.media.plan.DashResolution
import com.vidorax.media.plan.DashTrack
import com.vidorax.media.plan.DashTrackSource
import com.vidorax.media.plan.HlsPlan
import com.vidorax.media.plan.HlsPlanResult
import com.vidorax.media.plan.MpegProgramStream
import com.vidorax.media.plan.SplitResolution
import com.vidorax.media.plan.TrackRole
import com.vidorax.media.process.AviHeader
import com.vidorax.media.process.MediaProcessor
import com.vidorax.media.process.ProcessingInput
import com.vidorax.media.process.ProcessingOperation
import com.vidorax.media.process.ProcessingResult
import com.vidorax.media.process.TrackContainer
import com.vidorax.media.process.TrackContainers
import com.vidorax.media.process.TrackFile
import com.vidorax.media.transfer.BandwidthLimiter
import com.vidorax.media.transfer.HlsCheckpoint
import com.vidorax.media.transfer.HlsTransferSpec
import com.vidorax.media.transfer.LiveCheckpoint
import com.vidorax.media.transfer.LiveRecordOutcome
import com.vidorax.media.transfer.LiveRecordSpec
import com.vidorax.media.transfer.LiveStopReason
import com.vidorax.media.transfer.PartProgress
import com.vidorax.media.transfer.RangedDownload
import com.vidorax.media.transfer.Throttle
import com.vidorax.media.transfer.TrackDone
import com.vidorax.media.transfer.TransferOutcome
import com.vidorax.media.transfer.TransferSpec
import com.vidorax.media.verify.VerifyExpectation
import com.vidorax.media.verify.VerifyResult
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import java.util.TimeZone

/**
 * The download engine. It owns the queue and the `downloads` table and drives each download through:
 * classify → persist → transfer to `.part` → verify → finalize → COMPLETED → library. It never touches media bytes
 * itself — [Prober], [Transfers], [HlsDownloads], [Verification], [MediaInspector] and [LibraryWriter] do — so this
 * class is only orchestration, state persistence and race safety.
 *
 * Two transfers share every step after them: a progressive file streamed to the `.part` (also used for a DASH
 * manifest whose chosen representation is one complete file), and an unencrypted VOD HLS stream whose segments are
 * appended to the `.part` in order with a checkpoint. Protected, live, segmented or separate-audio DASH and other
 * unsupported sources are refused at classification with their own codes.
 *
 * Race safety rests on a per-id generation counter: pause/cancel/resume/retry bump it under [mutex], which
 * invalidates every later write from the worker that held the old generation. Terminal states (COMPLETED/
 * FAILED/CANCELLED) can never be overwritten, and completion (library insert + COMPLETED) happens atomically
 * under the lock, so a cancel that loses the race cannot leave an orphan library item.
 *
 * Failures are classified, not lumped together: a dropped connection, a 5xx/408/429 or a truncated read is waited
 * out with bounded backoff (the budget refills whenever bytes advance); an expired signed link is re-resolved
 * once; everything else fails with the code that says why.
 */
internal class DownloadEngine(
  private val store: DownloadStore,
  private val prober: Prober,
  private val transfers: Transfers,
  private val verification: Verification,
  private val inspector: MediaInspector,
  private val thumbnails: ThumbnailMaker = ThumbnailMaker { _, _, _ -> null },
  private val library: LibraryWriter,
  private val paths: StoragePaths,
  private val scope: CoroutineScope,
  private val network: NetworkGate = NetworkGate.ALWAYS_USABLE,
  /** F3: battery, charging and roaming for the download rules. */
  private val device: DeviceConditions = DeviceConditions.UNKNOWN,
  /** F3: the zone the daily download hours are in (the device's own). */
  private val zone: () -> TimeZone = { TimeZone.getDefault() },
  private val freeSpace: FreeSpace = FreeSpace { Long.MAX_VALUE },
  initialSettings: DownloadSettings = DownloadSettings.DEFAULT,
  /** Persists the settings, so a download that resumes before JavaScript runs still obeys them. */
  private val onSettingsChanged: (DownloadSettings) -> Unit = {},
  private val hls: HlsDownloads = HlsDownloads.UNSUPPORTED,
  private val dash: DashDownloads = DashDownloads.UNSUPPORTED,
  /** Separate video and audio files (a split source): both classified for their role before anything downloads. */
  private val split: SplitDownloads = SplitDownloads.UNSUPPORTED,
  /** Keep / remux / merge / transcode of what the transfers downloaded, before it becomes a library file. */
  private val processing: MediaProcessing = MediaProcessing.PASSTHROUGH,
  /** #494: the file extension each download asked for (a safe alias of its container only); none = today's naming. */
  private val preferredExtensions: PreferredExtensions = PreferredExtensions(),
  /** #480: each download's own "Wi-Fi only"; a download without one follows [DownloadSettings.wifiOnly]. */
  private val networkChoices: NetworkChoices = NetworkChoices(),
  /** Videos the user already has: a second download of one of them is refused as a duplicate. */
  private val savedVideos: SavedVideos = SavedVideos.NONE,
  /** H12: downloads the user chose to keep although they already had the video; none by default. */
  private val duplicateBypass: DuplicateBypass = DuplicateBypass(),
  /** The automatic device-gallery copy of each completed download. */
  private val gallery: GalleryPublisher = GalleryPublisher.NONE,
  /** H4: the user's start order and queues; empty (the default) is today's first-come order. */
  private val queueOrder: QueueOrderBook = QueueOrderBook(),
  /** Backoff sleeps; injectable so tests do not wait in real time. */
  private val retryDelay: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
  /** How long one wait for working internet lasts before the transfer is tried again ([INTERNET_RECHECK_MS]). */
  private val internetRecheckMs: Long = INTERNET_RECHECK_MS,
  /** #332 Retry limit ([RetryLimit]): null is Automatic, today's [MAX_NETWORK_ATTEMPTS]. Read at each failure. */
  private val retryLimit: () -> Int? = { null },
  private val now: () -> Long = System::currentTimeMillis,
  /** H20 Repair (#412): asks the server about a failed download's partial files; none = never changes anything. */
  private val partialChecks: PartialChecks = PartialChecks.NONE,
  /** #446: mobile data beside Wi-Fi for multi-connection downloads ([DownloadSettings.multiNetwork]); none by default. */
  private val secondNetwork: SecondNetwork = SecondNetwork.NONE,
  /** #347/#446: what a multi-connection run's mirrors and networks did (diagnostics; counts only, never a URL). */
  private val onRoutes: (id: String, report: com.vidorax.media.transfer.RouteReport) -> Unit = { _, _ -> },
  private val idFactory: () -> String = { UUID.randomUUID().toString() },
  /** #348: whether "Automatic" low memory mode applies ([android.app.ActivityManager.isLowRamDevice]). */
  private val lowRamDevice: Boolean = false,
) : DownloadEngineApi {
  private val progressFlow = sharedFlow<DownloadProgress>()
  private val stateFlow = sharedFlow<DownloadRecord>()
  override val progress = progressFlow
  override val stateChanges = stateFlow

  /** What the engine runs with: the saved settings as low memory mode adjusts them ([DownloadSettings.effective]). */
  @Volatile private var settings: DownloadSettings = initialSettings.effective(lowRamDevice)

  init {
    com.vidorax.media.transfer.TransferTuning.apply(settings)
  }

  private val slots = Slots(settings.maxConcurrent)

  /** #506: when each site's last download ended, for the cooldown before its next one. */
  private val cooldown = Cooldown(now)

  /** Speed limits (F2): the global limit from the settings, per-download limits and Priority from `download_bandwidth`. */
  private val bandwidth = BandwidthLimiter().apply { setGlobalLimit(initialSettings.speedLimitBytesPerSecond) }
  private val bandwidthLoaded = AtomicBoolean(false)

  /** F3 "Start at…": per-download start times from `download_schedule`, loaded once per process. */
  private val schedules = ConcurrentHashMap<String, Long>()
  private val schedulesLoaded = AtomicBoolean(false)

  /** F3: the rule holding each `waiting_conditions` download, for its record (reason, until when). */
  private val holds = ConcurrentHashMap<String, Hold>()

  /**
   * F3: bumped whenever an input of the rules changes — the settings, a start time, the device. Every wait and every
   * running transfer's rule watch looks again on each bump (and when a time rule is due).
   */
  private val policyVersion = MutableStateFlow(0L)

  init {
    scope.launch { device.changes.collect { policyVersion.update { it + 1 } } }
  }

  /** Serializes all state/generation reads and writes. */
  private val mutex = Mutex()
  private val leftovers = LeftoverFiles(paths)

  /**
   * One finalization at a time, from the duplicate-content check to the library insert, so two downloads of the same
   * bytes cannot both pass the check. Held apart from [mutex]: hashing a large file never blocks pause or progress.
   */
  private val finalizeLock = Mutex()

  /** Bumped whenever a worker starts or a user action supersedes one; stale generations' writes are dropped. */
  private val generations = HashMap<String, Long>()

  private val activeJobs = ConcurrentHashMap<String, Job>()

  /** #315: segments done / total of running segment downloads, for their progress events. */
  private val segmentCounts = SegmentCounts(now)

  /** Guards startup reconciliation so it can never run twice and spawn duplicate workers. */
  private val restoreStarted = AtomicBoolean(false)

  init {
    // H4: the slot scheduler follows the user's queues and start order (today's first-come order when none is set),
    // and a download that finished or was cancelled leaves them.
    slots.order = queueOrder
    scope.launch {
      stateFlow.collect { if (it.state == DownloadState.COMPLETED || it.state == DownloadState.CANCELLED) queueOrder.forget(listOf(it.id)) }
    }
  }

  // --- startup reconciliation ---

  /**
   * Reconciles persisted downloads with reality after a process/app restart, when no worker survives. Idempotent:
   * the first call claims the guard; later calls are no-ops. The physical `.part`/final file — never a stale DB
   * byte counter — is the source of truth (for HLS, the checkpoint that describes the `.part`). Never spawns a
   * second worker for an already-active id.
   *
   * Rules: PAUSED stays paused (bytes reconciled to what is on disk); QUEUED/PROBING re-run from a fresh probe;
   * DOWNLOADING resumes from the `.part` (HLS: from its checkpointed segment); PROCESSING is repaired from its
   * finalized file when one exists and verifies (idempotent, no redownload), otherwise re-run from the `.part`;
   * COMPLETED/FAILED/CANCELLED are left untouched. With "Automatically resume interrupted downloads" off
   * ([DownloadSettings.autoResume]), a download that had started (probing, downloading or waiting) is paused instead,
   * with its bytes, for the user's Resume; one still queued keeps its place.
   */
  internal suspend fun restore() {
    if (!restoreStarted.compareAndSet(false, true)) return
    // H4: downloads that finished meanwhile leave the start order, and the rest restart in it (a failed one keeps its
    // queue for Retry), so the first free slots go to the user's first downloads.
    val rows = store.list(now())
    queueOrder.pruneTo(rows.filter { !it.state.isTerminal || it.state == DownloadState.FAILED }.map { it.id })
    for (listed in QueueOrder.inStartOrder(rows, queueOrder.snapshot) { it.id }) {
      if (activeJobs.containsKey(listed.id)) continue
      val row = withIdentity(listed)
      val resumeInterrupted = settings.autoResume
      when (row.state) {
        DownloadState.PAUSED -> reconcilePausedBytes(row)
        DownloadState.QUEUED -> requeueFromPart(row, keepBytes = false)
        DownloadState.PROBING,
        DownloadState.WAITING_NETWORK,
        DownloadState.WAITING_RETRY,
        -> if (resumeInterrupted) requeueFromPart(row, keepBytes = false) else pauseInterrupted(row)
        // Held by a rule, possibly mid-transfer: back in the queue with its bytes; the rules are looked at again.
        DownloadState.WAITING_CONDITIONS,
        DownloadState.DOWNLOADING,
        -> if (resumeInterrupted) requeueFromPart(row, keepBytes = true) else pauseInterrupted(row)
        DownloadState.PROCESSING -> recoverProcessing(row)
        // F6: a recording the process death interrupted is finalized from its checkpoint; it never records on.
        DownloadState.RECORDING -> recoverRecording(row)
        DownloadState.COMPLETED, DownloadState.FAILED, DownloadState.CANCELLED -> Unit
      }
    }
    // Library items saved by an older version get their identity; gallery copies a process death interrupted are made.
    scope.launch {
      runCatching { savedVideos.backfillIdentities() }
      gallery.resumePending()
    }
  }

  /** A row written before identities existed gets the identity of its source, so it is found as a duplicate too. */
  private suspend fun withIdentity(row: DownloadRow): DownloadRow {
    if (row.identityKey != null) return row
    val identity = DownloadIdentity.of(row.url, row.variant, row.pageUrl) ?: return row
    return mutex.withLock {
      val current = store.find(row.id) ?: return row
      if (current.identityKey != null) return current
      save(current.copy(identityKey = identity))
    }
  }

  private fun partFileFor(id: String): File = File(paths.workDir(id), PART_NAME)

  private fun checkpointFileFor(id: String): File = File(paths.workDir(id), HLS_CHECKPOINT_NAME)

  /** Bytes really downloaded into the `.part` (a multi-connection `.part` is pre-sized: its parts say how much). */
  private fun physicalPartBytes(id: String): Long = PartProgress.bytesOnDisk(partFileFor(id))

  private fun audioPartFor(id: String): File = File(paths.workDir(id), AUDIO_PART_NAME)

  private fun audioCheckpointFor(id: String): File = File(paths.workDir(id), AUDIO_CHECKPOINT_NAME)

  /**
   * Bytes a resume really continues from: the `.part` for a file, the checkpoint for segments — summed over the video
   * and the separate audio track of a stream or split download.
   */
  private fun resumableBytes(row: DownloadRow): Long = when (row.kind) {
    SourceKind.HLS ->
      (HlsCheckpoint.read(checkpointFileFor(row.id))?.partBytes ?: 0L) + (HlsCheckpoint.read(audioCheckpointFor(row.id))?.partBytes ?: 0L)
    SourceKind.DASH, SourceKind.SPLIT -> physicalPartBytes(row.id) + PartProgress.bytesOnDisk(audioPartFor(row.id))
    SourceKind.LIVE ->
      (LiveCheckpoint.read(liveCheckpointFor(row.id))?.partBytes ?: 0L) + (LiveCheckpoint.read(liveAudioCheckpointFor(row.id))?.partBytes ?: 0L)
    else -> physicalPartBytes(row.id)
  }

  private fun liveCheckpointFor(id: String): File = File(paths.workDir(id), LIVE_CHECKPOINT_NAME)

  /** F6: the checkpoint of a recording's separate audio rendition, next to its `audio.part`. */
  private fun liveAudioCheckpointFor(id: String): File = File(paths.workDir(id), LIVE_AUDIO_CHECKPOINT_NAME)

  /** F6: what a recording's separate audio rendition holds on disk (its checkpoint), or null when it has none. */
  private fun recordedAudioOf(id: String): RecordedAudio? =
    LiveCheckpoint.read(liveAudioCheckpointFor(id))?.let { RecordedAudio(it.partBytes, it.container ?: Container.MP4) }

  /** Paused work stays paused; only its byte counter is corrected to what is on disk so a later resume is truthful. */
  private suspend fun reconcilePausedBytes(row: DownloadRow) {
    val physical = resumableBytes(row)
    if (physical == row.bytesDone) return
    mutex.withLock {
      val current = store.find(row.id) ?: return
      if (current.state != DownloadState.PAUSED) return
      store.save(current.copy(bytesDone = physical, updatedAt = now()))
    }
  }

  /** Re-queues a download and starts a fresh worker; the transfer resumes from the `.part` on its own. */
  private suspend fun requeueFromPart(row: DownloadRow, keepBytes: Boolean) {
    val requeued = mutex.withLock {
      val current = store.find(row.id) ?: return
      // Physical file truth wins over any stale DB byte count.
      val bytes = if (keepBytes) resumableBytes(row) else 0L
      save(current.copy(state = DownloadState.QUEUED, bytesDone = bytes, errorCode = null, errorMessage = null, updatedAt = now()))
    }
    stateFlow.tryEmit(recordOf(requeued))
    launchWorker(row.id)
  }

  /**
   * "Automatically resume interrupted downloads" is off: a download the process death or reboot interrupted waits
   * paused, with what is on disk, until the user resumes it.
   */
  private suspend fun pauseInterrupted(row: DownloadRow) {
    val paused = mutex.withLock {
      val current = store.find(row.id) ?: return
      save(current.copy(state = DownloadState.PAUSED, bytesDone = resumableBytes(row), errorCode = null, errorMessage = null, updatedAt = now()))
    }
    stateFlow.tryEmit(recordOf(paused))
  }

  private suspend fun recoverProcessing(row: DownloadRow) {
    val dest = row.filePath?.let { paths.fromStoredPath(it) }
    if (dest != null && dest.isFile && dest.length() > 0 && repairCompletedFromFile(row, dest)) return
    // No usable final file (or it failed re-verification): resume/re-run from the `.part`.
    dest?.takeIf { it.isFile }?.delete()
    val requeued = mutex.withLock {
      val current = store.find(row.id) ?: return
      save(current.copy(state = DownloadState.QUEUED, bytesDone = resumableBytes(row), filePath = null, updatedAt = now()))
    }
    stateFlow.tryEmit(recordOf(requeued))
    launchWorker(row.id)
  }

  /** Repairs a download whose file was finalized before the crash: re-verify the real file, then complete once. */
  private suspend fun repairCompletedFromFile(row: DownloadRow, dest: File): Boolean {
    val container = MediaTypes.forFileName(dest.name)?.container ?: Container.UNKNOWN
    // Structural re-verification only: the file already passed full verification before it was moved, and the move
    // is atomic (no partial file), so length is not re-asserted here. An assembled HLS transport stream is only a
    // valid file when it is expected to be one.
    val expectation = VerifyExpectation(container = container.takeIf { it == Container.TS }, expectedBytes = null)
    if (verification.verify(dest, expectation) is VerifyResult.Invalid) {
      return false
    }
    // The crash may have come before the finished file was compared with the videos the user already has.
    val audioOnly = MediaTypes.forContainer(container)?.mimeType?.startsWith("audio/") == true
    val same = finalizeLock.withLock {
      runCatching { savedVideos.findByContent(dest, excludeId = row.id, audioOnly = audioOnly) }.getOrNull()
    }
    if (same != null && !duplicateBypass.contains(row.id)) {
      dest.delete()
      val failed = mutex.withLock {
        val current = store.find(row.id) ?: return@withLock null
        if (current.state.isTerminal) return@withLock null
        save(current.copy(state = DownloadState.FAILED, errorCode = DownloadErrorCode.DUPLICATE, errorMessage = DUPLICATE_MESSAGE, updatedAt = now()))
      }
      failed?.let { stateFlow.tryEmit(recordOf(it)) }
      cleanupWork(row.id)
      return true
    }
    val metadata = runCatching { inspector.inspect(dest) }.getOrNull()
    // Same library item a normal completion writes, thumbnail included; a missing thumbnail is only cosmetic.
    val thumbnail = metadata?.let { runCatching { thumbnails.create(row.id, dest, it) }.getOrNull() }
    val toGallery = wantsGallery(row)
    val item = buildLibraryItem(row, container, null, dest, metadata, thumbnail, galleryPending = toGallery)
    val completed = mutex.withLock {
      val current = store.find(row.id) ?: return@withLock null
      if (current.state.isTerminal) return@withLock null // already resolved by a concurrent path
      library.insertCompleted(item) // idempotent: a pre-existing library row makes this a no-op
      saveCompleted(current.copy(state = DownloadState.COMPLETED, bytesDone = dest.length(), totalBytes = dest.length(), errorCode = null, errorMessage = null, updatedAt = now()))
    }
    completed?.let {
      stateFlow.tryEmit(recordOf(it))
      cleanupWork(row.id)
      if (toGallery) gallery.publish(row.id)
    }
    return true
  }

  /** The download's own choice, else the setting: a finished video also goes to the device gallery. */
  private fun wantsGallery(row: DownloadRow): Boolean = row.saveToGallery ?: settings.autoSaveToGallery

  // --- probing ---

  override suspend fun probe(request: ProbeRequest): ProbeResult {
    // A stream verdict is about one variant: classify the one enqueue would pick with the same choice and settings.
    val classified = if (request.kind.isStream()) request.copy(variant = streamChoice(request.variant)) else request
    if (classified.kind == SourceKind.LIVE) return probeLive(classified)
    val first = prober.probe(classified)
    if (!needsSession(first, classified.request)) return liveOffer(classified, first) ?: first
    val second = prober.probe(classified.copy(request = classified.request.copy(useCookies = true)))
    return liveOffer(classified.copy(request = classified.request.copy(useCookies = true)), second) ?: second
  }

  /**
   * F6: with "Live recording (beta)" on, an HLS or DASH stream refused only because it is live is offered for recording
   * ([SourceKind.LIVE]) — classified as a recording would meet it, so an encrypted or DRM live stream is still
   * refused as protected. A link of no stated kind is offered only when it plans as a live stream; otherwise its own
   * verdict stands (a live FLV or transport stream with no length is not a playlist or a manifest).
   */
  private suspend fun liveOffer(request: ProbeRequest, result: ProbeResult): ProbeResult? {
    if (request.kind != SourceKind.HLS && request.kind != SourceKind.DASH && request.kind != null) return null
    if (result !is ProbeResult.Failure || result.reason != ProbeFailure.LIVE_UNSUPPORTED) return null
    if (!settings.liveRecording) return null
    val live = probeLive(request)
    return if (request.kind == null && live !is ProbeResult.Success) null else live
  }

  private suspend fun probeLive(request: ProbeRequest): ProbeResult {
    if (!settings.liveRecording) return ProbeResult.Failure(ProbeFailure.LIVE_UNSUPPORTED, null, "Live recording is off")
    return prober.probeLive(request)
  }

  /**
   * A source refused a request made without the browsing session. The page played it inside that session, so the
   * WebView's cookies for this URL are what it needs — the same thing a browser sends. Only tried after a refusal,
   * so a public source still never reads the cookie jar.
   */
  private fun needsSession(result: ProbeResult, context: RequestContext): Boolean =
    result is ProbeResult.Failure && result.reason == ProbeFailure.HTTP_403 && !context.useCookies

  /**
   * The request context this download uses now (the stored one: a session adopted mid-way sticks), keyed to the
   * download so the HTTP client can add its own sign-in (#299, net/DownloadCredentials; the key is never stored).
   */
  private suspend fun currentRequest(id: String, fallback: DownloadRow): RequestContext =
    (store.find(id)?.request ?: fallback.request).copy(authKey = id)

  /** Records that this download needs the browsing session from now on — the flag only, never a cookie value. */
  private suspend fun adoptSession(id: String, gen: Long): RequestContext? = mutex.withLock {
    val row = store.find(id) ?: return null
    if (generations[id] != gen || row.state.isTerminal) return null
    if (row.request.useCookies) return row.request
    val upgraded = row.request.copy(useCookies = true)
    save(row.copy(request = upgraded, updatedAt = now()))
    upgraded
  }

  // --- enqueue / lifecycle ---

  /** Like [enqueueUnique]; a video that is already saved is refused with ERR_ALREADY_DOWNLOADED. */
  override suspend fun enqueue(request: EnqueueRequest): DownloadRecord =
    when (val result = enqueueUnique(request)) {
      is EnqueueResult.Enqueued -> result.record
      is EnqueueResult.AlreadyDownloading -> result.record
      is EnqueueResult.AlreadyDownloaded -> throw AlreadyDownloadedException("This video is already downloaded")
    }

  override suspend fun findDuplicate(request: EnqueueRequest): EnqueueResult? {
    val identity = identityOf(request) ?: return null
    return mutex.withLock { duplicateLocked(identity) }
  }

  /**
   * Starts a download unless the same video is already downloading or already saved. The check and the new row are
   * one step under [mutex], so two taps racing each other — or two entry points, or a tap and a restart — can never
   * create two downloads of one video. A paused duplicate is resumed: the user asked for this video again.
   */
  override suspend fun enqueueUnique(request: EnqueueRequest): EnqueueResult {
    val identity = identityOf(request)
    val result = mutex.withLock {
      // H12 (#386): "Keep both" / "Replace" — this one request is not checked against the videos the user has.
      skipNextDuplicateCheck = request.allowDuplicate && identity != null
      identity?.let { duplicateLocked(it) }?.let { return@withLock it }
      EnqueueResult.Enqueued(recordOf(createRow(request, identity)))
    }
    when (result) {
      is EnqueueResult.Enqueued -> {
        // H12: its finished file is kept even when the user already has the same bytes (Keep both / Replace).
        if (request.allowDuplicate) duplicateBypass.add(result.record.id, live = liveDownloadIds())
        stateFlow.tryEmit(result.record)
        launchWorker(result.record.id)
      }
      is EnqueueResult.AlreadyDownloading ->
        if (result.record.state == DownloadState.PAUSED) runCatching { resume(result.record.id) }
      is EnqueueResult.AlreadyDownloaded -> Unit
    }
    return result
  }

  /**
   * The identity of the video a request is for, with the variant exactly as the row would store it. None for a live
   * recording (F6): every recording is new content, and an earlier recording of the stream must not block this one.
   */
  private fun identityOf(request: EnqueueRequest): String? = if (request.kind == SourceKind.LIVE) null else DownloadIdentity.of(
    url = request.identityUrl ?: request.url,
    variant = storedChoice(request),
    pageUrl = request.pageUrl,
  )

  /**
   * H12 (#386): set under [mutex] right before an `allowDuplicate` enqueue checks for the video, and consumed by that
   * very check ([duplicateLocked]), so only that one request skips it.
   */
  private var skipNextDuplicateCheck = false

  /** Downloads that can still finish (a failed one may be retried). */
  private suspend fun liveDownloadIds(): List<String> =
    store.list(now()).filter { !it.state.isTerminal || it.state == DownloadState.FAILED }.map { it.id }

  /** Must be called while holding [mutex]. A live download of the video first, then a saved copy of it. */
  private suspend fun duplicateLocked(identity: String): EnqueueResult? {
    if (skipNextDuplicateCheck) {
      skipNextDuplicateCheck = false
      return null
    }
    store.list(now()).firstOrNull { it.identityKey == identity && !it.state.isTerminal }
      ?.let { return EnqueueResult.AlreadyDownloading(recordOf(it)) }
    val saved = runCatching { savedVideos.findByIdentity(identity) }.getOrNull() ?: return null
    return EnqueueResult.AlreadyDownloaded(saved.libraryItemId, saved.galleryUri)
  }

  /** Must be called while holding [mutex]. */
  private suspend fun createRow(request: EnqueueRequest, identity: String?): DownloadRow {
    val id = idFactory()
    val ts = now()
    // #494: kept until the finished file is named; only a safe alias of its container is ever used.
    PreferredExtensions.normalize(request.preferredExtension)?.let { extension ->
      val live = store.list(ts).filter { !it.state.isTerminal || it.state == DownloadState.FAILED }.map { it.id }
      preferredExtensions.put(id, extension, live)
    }
    // #480: kept while the download can still run (a failed one may be retried); none = the app setting.
    request.wifiOnly?.let { wifiOnly ->
      val live = store.list(ts).filter { !it.state.isTerminal || it.state == DownloadState.FAILED }.map { it.id }
      networkChoices.put(id, wifiOnly, live)
    }
    val row = DownloadRow(
      id = id,
      state = DownloadState.QUEUED,
      kind = request.kind,
      url = request.url,
      request = request.request.sanitized(),
      title = request.title,
      site = request.site,
      pageUrl = request.pageUrl,
      thumbnailUrl = request.thumbnailUrl,
      qualityLabel = request.qualityLabel,
      bytesDone = 0,
      totalBytes = request.estimatedBytes,
      errorCode = null,
      errorMessage = null,
      attempts = 0,
      saveToGallery = request.saveToGallery,
      createdAt = ts,
      updatedAt = ts,
      variant = storedChoice(request),
      identityKey = identity,
      audioUrl = request.audioUrl.takeIf { request.kind == SourceKind.SPLIT },
    )
    store.create(row)
    // #347: the other links to this file, kept with the download (checked before any part uses one).
    if (request.kind == SourceKind.PROGRESSIVE) {
      cleanMirrors(request.mirrors, request.url).takeIf { it.isNotEmpty() }?.let { store.saveMirrors(id, it) }
    }
    // #299: the sign-in the server asked for, held in memory for this download only (pinned to its https origin, or
    // #304 its FTP server).
    request.credentials?.let { DownloadCredentials.put(id, request.url, it) }
    return row
  }

  private fun cleanMirrors(urls: List<String>, mainUrl: String): List<String> =
    urls.map { it.trim() }.filter { it.isNotEmpty() && it != mainUrl }.distinct().take(MAX_MIRRORS)

  override suspend fun downloadMirrors(id: String): List<String> {
    store.find(id) ?: throw NotFoundException("Unknown download $id")
    return store.listMirrors(id)
  }

  override suspend fun setDownloadMirrors(id: String, urls: List<String>): List<String> {
    val (kept, running) = mutex.withLock {
      val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
      if (row.kind != SourceKind.PROGRESSIVE) throw InvalidRequestException("Mirrors are only for a single file download")
      if (row.state == DownloadState.COMPLETED || row.state == DownloadState.CANCELLED) {
        throw InvalidStateException("Cannot add mirrors to a ${row.state.wire} download")
      }
      val clean = cleanMirrors(urls, row.url)
      store.saveMirrors(id, clean)
      clean to (row.state == DownloadState.DOWNLOADING && activeJobs.containsKey(id))
    }
    // A transfer already running restarts from its bytes on disk, so the mirrors are checked and used now; a download
    // that has not reached its transfer yet reads them when it does.
    if (running) launchWorker(id)
    return kept
  }

  /** What a row keeps of the request's choice: a stream's variant, and "Audio only" for anything but a recording. */
  private fun storedChoice(request: EnqueueRequest): VariantChoice? {
    val stream = if (request.kind.isStream()) streamChoice(request.variant) else null
    if (request.variant?.audioOnly != true || request.kind == SourceKind.LIVE) return stream
    return (stream ?: VariantChoice(videoId = null, audioId = null, maxHeight = null)).copy(audioOnly = true)
  }

  /** "Audio only": the row's finished file is the video's sound. */
  private val DownloadRow.soundOnly: Boolean get() = variant?.audioOnly == true

  private fun SourceKind?.isStream(): Boolean = this == SourceKind.HLS || this == SourceKind.DASH || this == SourceKind.LIVE

  /**
   * The variant an HLS or DASH download keeps for its whole life: the one the user picked, else the
   * preferred-quality setting as it was when they tapped, so a restart can never quietly change the quality.
   */
  private fun streamChoice(requested: VariantChoice?): VariantChoice? {
    val maxHeight = requested?.maxHeight ?: settings.preferredMaxHeight
    if (requested?.videoId == null && requested?.audioId == null && maxHeight == null) return null
    return VariantChoice(videoId = requested?.videoId, audioId = requested?.audioId, maxHeight = maxHeight)
  }

  // --- start order and queues (H4: Priority #305, Move Priority #334, Multiple Queues #343) ---

  override suspend fun downloadQueues(): QueueOrderSnapshot = pruneQueueOrder()

  override suspend fun setDownloadOrder(ids: List<String>): QueueOrderSnapshot =
    changeQueues { QueueOrder.withOrder(it, ids) }

  override suspend fun moveDownloadsToQueue(ids: List<String>, queueId: String): QueueOrderSnapshot =
    changeQueues { QueueOrder.withMoved(it, ids, queueId) }

  override suspend fun setDownloadQueues(queues: List<DownloadQueue>): QueueOrderSnapshot =
    changeQueues { QueueOrder.withQueues(it, queues) }

  override fun isQueueHeld(downloadId: String): Boolean = queueOrder.snapshot.isHeld(downloadId)

  /**
   * Applies a change to the start order or the queues; no download changes state. Free slots then go to downloads
   * that may start now (a resumed queue), and a waiting download whose queue was held or resumed is announced again,
   * so the background runner stops or starts counting it as work.
   */
  private suspend fun changeQueues(change: (QueueOrderSnapshot) -> QueueOrderSnapshot): QueueOrderSnapshot {
    val before = pruneQueueOrder()
    val after = try {
      queueOrder.update(change)
    } catch (e: IllegalArgumentException) {
      throw InvalidRequestException(e.message ?: "Invalid queue change")
    }
    slots.reconsider()
    for (row in store.list(now())) {
      if (row.state == DownloadState.QUEUED && before.isHeld(row.id) != after.isHeld(row.id)) stateFlow.tryEmit(row.toRecord())
    }
    return after
  }

  /** Only downloads that can still start keep a place: finished, cancelled and removed ones are dropped. */
  private suspend fun pruneQueueOrder(): QueueOrderSnapshot =
    queueOrder.pruneTo(store.list(now()).filter { !it.state.isTerminal || it.state == DownloadState.FAILED }.map { it.id })

  override suspend fun pause(id: String) {
    val paused = mutex.withLock {
      val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
      // A second Pause tap on an already paused download is the state the user asked for, not an error.
      if (row.state == DownloadState.PAUSED) return@withLock null
      if (row.state !in PAUSABLE) throw InvalidStateException("Cannot pause a ${row.state.wire} download")
      bumpGenerationLocked(id) // invalidate the running worker's future writes
      save(row.copy(state = DownloadState.PAUSED, updatedAt = now()))
    }
    // Returns only once the transfer has really stopped: no bytes land after the caller sees PAUSED, and a
    // resume that follows cannot start a second writer on the same `.part`.
    stopWorker(id) // transfer sees CancellationException and preserves the .part
    paused?.let { stateFlow.tryEmit(recordOf(it)) }
  }

  override suspend fun resume(id: String) =
    restart(id, allowed = setOf(DownloadState.PAUSED), bumpAttempts = false, alreadyRunning = RUNNING)

  override suspend fun retry(id: String) =
    restart(id, allowed = setOf(DownloadState.FAILED), bumpAttempts = true, alreadyRunning = RUNNING)

  /**
   * H20 Repair Partial File (#412): checks a failed download's partial files against the server (PartialRepair) and
   * retries it — from where it stopped when they check out, from zero when the server's file changed or the partial is
   * damaged, re-fetching a damaged last segment. When the server cannot be asked now nothing changes. Only the
   * download's own work files are touched (under [mutex], while it is still failed), never a finished file.
   */
  override suspend fun repairPartial(id: String): RepairOutcome {
    val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
    if (row.state != DownloadState.FAILED) throw InvalidStateException("Cannot repair a ${row.state.wire} download")
    val plan = PartialRepairer(paths::workDir, hls, dash, partialChecks).inspect(row, currentRequest(id, row))
    if (plan.outcome == RepairOutcome.UNREACHABLE || plan.outcome == RepairOutcome.NOTHING) return plan.outcome
    mutex.withLock {
      val current = store.find(id) ?: throw NotFoundException("Unknown download $id")
      // A Retry or Cancel meanwhile owns the files now: leave them alone.
      if (current.state != DownloadState.FAILED) {
        throw InvalidStateException("Cannot repair a ${current.state.wire} download")
      }
      plan.apply()
    }
    retry(id)
    return plan.outcome
  }

  private suspend fun restart(
    id: String,
    allowed: Set<DownloadState>,
    bumpAttempts: Boolean,
    alreadyRunning: Set<DownloadState> = emptySet(),
  ) {
    val requeued = mutex.withLock {
      val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
      // A repeated Resume/Retry tap while the work is already running again changes nothing.
      if (row.state in alreadyRunning) return
      if (row.state !in allowed) throw InvalidStateException("Cannot resume/retry a ${row.state.wire} download")
      save(
        row.copy(
          state = DownloadState.QUEUED,
          errorCode = null,
          errorMessage = null,
          attempts = if (bumpAttempts) row.attempts + 1 else row.attempts,
          updatedAt = now(),
        ),
      )
    }
    stateFlow.tryEmit(recordOf(requeued))
    launchWorker(id)
  }

  override suspend fun cancel(id: String) {
    val cancelled = mutex.withLock {
      val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
      if (row.state.isTerminal) throw InvalidStateException("Cannot cancel a ${row.state.wire} download")
      bumpGenerationLocked(id)
      save(row.copy(state = DownloadState.CANCELLED, errorCode = null, errorMessage = null, updatedAt = now()))
    }
    // Wait for the worker to stop before deleting its work directory, so nothing recreates the `.part` after it.
    stopWorker(id)
    cleanupWork(id)
    stateFlow.tryEmit(recordOf(cancelled))
  }

  override suspend fun removeDownload(id: String) {
    mutex.withLock {
      val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
      if (!row.state.isTerminal) throw InvalidStateException("Cannot remove an active download")
      bumpGenerationLocked(id)
      store.delete(id)
    }
    bandwidth.forget(id)
    schedules.remove(id)
    holds.remove(id)
    cleanupWork(id)
  }

  override suspend fun pauseAll() {
    for (row in store.list(now())) {
      if (row.state in PAUSABLE) runCatching { pause(row.id) }
    }
  }

  override suspend fun resumeAll() {
    for (row in QueueOrder.inStartOrder(store.list(now()), queueOrder.snapshot) { it.id }) {
      if (row.state == DownloadState.PAUSED) runCatching { resume(row.id) }
    }
  }

  override suspend fun listDownloads(): List<DownloadRecord> {
    loadSchedules()
    return store.list(now()).map { recordOf(it) }
  }

  override suspend fun setDownloadSettings(settings: DownloadSettings) {
    val effective = settings.effective(lowRamDevice)
    this.settings = effective
    slots.setLimit(effective.maxConcurrent)
    bandwidth.setGlobalLimit(effective.speedLimitBytesPerSecond)
    com.vidorax.media.transfer.TransferTuning.apply(effective)
    // The saved copy keeps what the user chose; low memory mode only changes what runs.
    runCatching { onSettingsChanged(settings) }
    // F3: a changed rule applies at once to waiting and running downloads.
    policyVersion.update { it + 1 }
  }

  override suspend fun setDownloadBandwidth(
    id: String,
    speedLimitBytesPerSecond: Long?,
    priority: Boolean,
  ): List<DownloadBandwidth> {
    loadBandwidth()
    store.find(id) ?: throw NotFoundException("Unknown download $id")
    val limit = speedLimitBytesPerSecond?.takeIf { it > 0 }
    store.saveBandwidth(DownloadBandwidth(id, limit, priority))
    bandwidth.setDownloadLimit(id, limit)
    if (priority) {
      bandwidth.setPriority(id)
    } else if (bandwidth.priority == id) {
      bandwidth.setPriority(null)
    }
    return listDownloadBandwidth()
  }

  override suspend fun listDownloadBandwidth(): List<DownloadBandwidth> = store.listBandwidth()

  /** Once per process: the persisted per-download limits and Priority (they survive restarts). */
  private suspend fun loadBandwidth() {
    if (!bandwidthLoaded.compareAndSet(false, true)) return
    runCatching { store.listBandwidth() }.getOrNull()?.forEach { entry ->
      bandwidth.setDownloadLimit(entry.id, entry.speedLimitBytesPerSecond)
      if (entry.priority) bandwidth.setPriority(entry.id)
    }
  }

  override suspend fun listCompletions(): List<CompletionRecord> = store.listCompletions()

  override suspend fun acknowledgeCompletions(ids: List<String>) = store.acknowledgeCompletions(ids)

  override suspend fun clearTempFiles(): Long = cleanLeftovers(keepLegacyIds = null).bytes

  override suspend fun measureLeftovers(keepLegacyIds: Set<String>?): LeftoverSummary =
    // Under the engine's lock: no download can be created or finish between deciding what to keep and looking.
    mutex.withLock { leftovers.measure(leftovers.find(keptWorkNames(), keepLegacyIds)) }

  override suspend fun cleanLeftovers(keepLegacyIds: Set<String>?): LeftoverSummary =
    mutex.withLock { leftovers.delete(leftovers.find(keptWorkNames(), keepLegacyIds)) }

  /**
   * The keep rule (F15): the work folder of every download still listed that may yet use it — queued, probing,
   * downloading, paused, waiting, processing, recording, and failed (Retry resumes from its part). Only completed and
   * cancelled downloads, and folders of no listed download, are leftovers.
   */
  private suspend fun keptWorkNames(): Set<String> =
    store.list(now())
      .filter { it.state != DownloadState.COMPLETED && it.state != DownloadState.CANCELLED }
      .map { paths.workDir(it.id).name }
      .toSet()

  // --- worker ---

  private suspend fun launchWorker(id: String) {
    // One worker per download, always: a resume right after a pause must not write the same `.part` twice.
    stopWorker(id)
    val gen = mutex.withLock { bumpGenerationLocked(id) }
    lateinit var job: Job
    job = scope.launch(start = CoroutineStart.LAZY) {
      try {
        runWorker(id, gen)
      } catch (c: kotlinx.coroutines.CancellationException) {
        throw c // pause()/cancel() already set the terminal/paused state
      } catch (e: Throwable) {
        fail(id, gen, mapThrowable(e))
      } finally {
        activeJobs.remove(id, job)
      }
    }
    activeJobs[id] = job
    job.start()
  }

  /**
   * Cancels the worker that owns [id] and waits for it to finish. A transfer notices cancellation at its next
   * read, so the wait is short; a worker that refuses to stop within [WORKER_STOP_TIMEOUT_MS] is left to the
   * generation guard (its writes are already invalidated) instead of blocking the user's action forever.
   */
  private suspend fun stopWorker(id: String) {
    val job = activeJobs.remove(id) ?: return
    job.cancel()
    withTimeoutOrNull(WORKER_STOP_TIMEOUT_MS) { job.join() }
  }

  private suspend fun runWorker(id: String, gen: Long) {
    val start = store.find(id) ?: return
    loadBandwidth()
    // F3: a download held by a rule waits here, before it takes a slot, so it never blocks the queue.
    if (!awaitAllowed(id, gen)) return
    // Beyond the configured limit the download simply stays QUEUED until a slot frees.
    slots.acquire(id)
    val site = Cooldown.siteOf(start.url)
    try {
      // #506: a site's next download waits out the cooldown after its previous one (still QUEUED meanwhile).
      cooldown.await(site, settings.cooldownSeconds)
      runTransfer(id, gen, start)
    } finally {
      cooldown.ended(site)
      slots.release()
    }
  }

  private suspend fun runTransfer(id: String, gen: Long, start: DownloadRow) {
    if (setState(id, gen, DownloadState.PROBING) == null) return
    when (start.kind) {
      SourceKind.HLS -> return runHls(id, gen, start)
      SourceKind.DASH -> return runDash(id, gen, start)
      SourceKind.SPLIT -> return runSplit(id, gen, start)
      SourceKind.LIVE -> return runRecording(id, gen, start)
      else -> Unit
    }
    val probe = probeOrFail(id, gen, start) ?: return
    // Enqueued as a file, but the bytes are a playlist or a manifest (an extensionless URL): download the stream.
    when (probe.kind) {
      SourceKind.HLS -> runHls(id, gen, start)
      SourceKind.DASH -> runDash(id, gen, start)
      else -> runProgressive(id, gen, start, probe)
    }
  }

  // --- progressive ---

  /**
   * [reprobe] re-resolves the source after its link expired mid-transfer: the file URL itself, or for DASH the
   * manifest's same representation (a signed BaseURL can only be renewed through the manifest).
   */
  private suspend fun runProgressive(
    id: String,
    gen: Long,
    start: DownloadRow,
    firstProbe: ProbeResult.Success,
    reprobe: suspend () -> ProbeResult.Success? = { probeOrFail(id, gen, start, expired = true) },
  ) {
    var probe = firstProbe
    if (setState(id, gen, DownloadState.DOWNLOADING) { it.copy(totalBytes = probe.sizeBytes ?: it.totalBytes) } == null) {
      return
    }

    val workDir = paths.workDir(id).apply { mkdirs() }
    val partFile = File(workDir, PART_NAME)
    if (!hasRoomFor(id, gen, probe.sizeBytes, partFile)) return

    // A file already downloaded whole by an earlier run (a crash while processing it) is not fetched again.
    val alreadyDone = TrackDone.length(partFile)
    val outcome = if (alreadyDone != null) {
      TransferOutcome.Completed(bytesWritten = alreadyDone, totalBytes = alreadyDone, validator = null, finalUrl = probe.finalUrl)
    } else transferWithRecovery(
      id = id,
      gen = gen,
      progressBytes = { physicalPartBytes(id) },
      refresh = { status ->
        // A signed URL that expired mid-transfer: one fresh probe of the same source, then continue from the
        // bytes already on disk. Never a new download, never a different source. A refusal of a request made
        // without the browsing session first adopts the session, which is all such a source was missing.
        if (status in SESSION_STATUS && adoptSession(id, gen) == null) return@transferWithRecovery false
        val again = setState(id, gen, DownloadState.PROBING)?.let { reprobe() }
        when {
          again == null -> false
          // #304: an FTP file stays an FTP file; an http(s) one a progressive file.
          again.kind != probe.kind -> {
            fail(id, gen, DownloadErrorCode.UNSUPPORTED_FORMAT, "The source changed format")
            false
          }
          else -> {
            probe = again
            setState(id, gen, DownloadState.DOWNLOADING) != null
          }
        }
      },
    ) {
      // The transfer resumes against the validator it recorded beside the `.part`, so If-Range also holds after a
      // process death, a reboot or a renewed (re-signed) link.
      val connections = connectionsFor(probe.sizeBytes)
      val ftp = probe.kind == SourceKind.FTP
      // #347: mirrors belong to the download's own file (never a DASH representation, never FTP).
      val mirrors = if (!ftp && start.kind == SourceKind.PROGRESSIVE) store.listMirrors(id) else emptyList()
      // #446: some parts over mobile data too, while on Wi-Fi and only for a download that may use mobile data.
      val wifiOnly = NetworkChoices.effective(networkChoices.wifiOnly(id), settings.wifiOnly)
      val lease = if (!ftp && com.vidorax.media.net.MultiNetworkPolicy.wants(settings.multiNetwork, wifiOnly, connections, network.isUsable(true))) {
        secondNetwork.acquire()
      } else {
        null
      }
      try {
        val spec = TransferSpec(
          url = probe.finalUrl,
          context = currentRequest(id, start),
          partFile = partFile,
          connections = connections,
          throttle = bandwidth.throttleFor(id),
          mirrors = mirrors,
          secondNetwork = lease?.client,
          onRoutes = { report -> onRoutes(id, report) },
        )
        streamWithProgress(id, gen) { onProgress -> transfers.transfer(spec, onProgress) }.also { TrackDone.mark(partFile) }
      } finally {
        lease?.release()
      }
    } ?: return

    persistProgress(id, gen, outcome.bytesWritten, outcome.totalBytes)

    // VERIFYING/finalization phase (existing "processing" state).
    if (setState(id, gen, DownloadState.PROCESSING) == null) {
      // Superseded by pause/cancel at the boundary: leave temp for cancel() to clean up.
      return
    }

    val expectation = VerifyExpectation(container = probe.container, expectedBytes = probe.sizeBytes ?: outcome.totalBytes)
    if (!verifiedOrFail(id, gen, partFile, expectation)) return
    // An audio file (a song, a podcast) is saved exactly as it is: nothing to remux, and no picture to look for.
    if (probe.container.isAudio) {
      finalizeAndComplete(id, gen, start, partFile, probe.container, probe.contentType)
      return
    }
    if (start.soundOnly) {
      extractSound(id, gen, start, TrackFile(partFile, MediaProcessor.trackContainer(probe.container)))
      return
    }
    // An AVI whose own header declares a video stream is a video even when Android cannot decode its picture (DivX 3):
    // it is kept for "Open with" (MediaProcessor), never refused as an audio file.
    val declaredAviVideo = probe.container == Container.AVI && AviHeader.declaresVideoStream(partFile)
    // Likewise an MPEG program stream with video packets: Android's reader misses the video of MPEG-1 system streams.
    val programStreamVideo = probe.container == Container.MPEG_PS && MpegProgramStream.hasVideoStream(partFile)
    if (!declaredAviVideo && !programStreamVideo && failedAsAudioOnly(id, gen, partFile, "This file has no video")) return
    // Kept byte for byte when it already is a playable file; a fragmented MP4, AVI or FLV is remuxed into an MP4.
    processAndFinalize(
      id,
      gen,
      start,
      ProcessingInput.Single(TrackFile(partFile, MediaProcessor.trackContainer(probe.container))),
      keptContainer = probe.container,
      contentType = probe.contentType,
    )
  }

  // --- DASH ---

  /**
   * manifest → the exact representation (a single complete file) → classified like any progressive file → the same
   * transfer, verify and finalize as a progressive download. The row keeps the manifest URL and the representation
   * choice, so a restart or an expired link is resolved again from the manifest, never from a stale file URL.
   */
  private suspend fun runDash(id: String, gen: Long, start: DownloadRow) {
    when (val resolved = dashOrFail(id, gen, start) ?: return) {
      is DashResolution.Ready -> runProgressive(
        id,
        gen,
        start,
        resolved.media,
        reprobe = {
          when (val again = dashOrFail(id, gen, start, expired = true)) {
            is DashResolution.Ready -> again.media
            null -> null
            else -> {
              fail(id, gen, DownloadErrorCode.UNSUPPORTED_FORMAT, "The source changed format")
              null
            }
          }
        },
      )
      is DashResolution.Tracks -> runTracks(
        id,
        gen,
        start,
        dashJobs(id, resolved, start.soundOnly),
        audioContainer = if (resolved.plan.audioOnly) Container.M4A else null,
        reResolve = {
          when (val again = dashOrFail(id, gen, start, expired = true)) {
            is DashResolution.Tracks -> dashJobs(id, again, start.soundOnly)
            null -> null
            else -> {
              fail(id, gen, DownloadErrorCode.UNSUPPORTED_FORMAT, "The source changed format")
              null
            }
          }
        },
      )
      is DashResolution.Refused -> Unit
    }
  }

  /**
   * A DASH download's tracks: the video representation and, when separate, its audio — each a file or segments.
   * [soundOnly]: the separate audio alone, when there is one.
   */
  private fun dashJobs(id: String, resolved: DashResolution.Tracks, soundOnly: Boolean): List<TrackJob> {
    val plan = resolved.plan
    val video = dashJob(plan.video, if (plan.audioOnly) TrackRole.AUDIO else TrackRole.VIDEO, partFileFor(id), checkpointFileFor(id), resolved.video?.sizeBytes)
    val audio = plan.audioTrack?.let { dashJob(it, TrackRole.AUDIO, audioPartFor(id), audioCheckpointFor(id), resolved.audio?.sizeBytes) }
    if (soundOnly && audio != null) return listOf(audio)
    return listOfNotNull(video, audio)
  }

  private fun dashJob(track: DashTrack, role: TrackRole, part: File, checkpoint: File, size: Long?): TrackJob =
    when (val source = track.source) {
      is DashTrackSource.File -> TrackJob.Whole(role, source.url, part, size, track.timeOffsetUs)
      is DashTrackSource.Segments -> TrackJob.Segmented(role, source.plan, part, checkpoint, track.timeOffsetUs)
    }

  /**
   * The DASH counterpart of [probeOrFail]: the persisted representation choice resolved to its classified file or
   * tracks (never [DashResolution.Refused]: a refusal fails the download and returns null).
   */
  private suspend fun dashOrFail(id: String, gen: Long, row: DownloadRow, expired: Boolean = false): DashResolution? {
    var attempt = 0
    while (true) {
      val context = currentRequest(id, row)
      var result = dash.resolve(row.url, context, row.variant)
      if (result is DashResolution.Refused && needsSession(result.failure, context)) {
        result = dash.resolve(row.url, context.copy(useCookies = true), row.variant)
        if (result !is DashResolution.Refused && adoptSession(id, gen) == null) return null
      }
      when (result) {
        is DashResolution.Ready, is DashResolution.Tracks -> return result
        is DashResolution.Refused -> {
          if (isTransient(result.failure) && attempt < CLASSIFY_RETRY_DELAYS_MS.size) {
            if (!waitBeforeRetry(id, gen, CLASSIFY_RETRY_DELAYS_MS[attempt++], DownloadState.PROBING)) return null
            continue
          }
          failClassification(id, gen, result.failure, expired)
          return null
        }
      }
    }
  }

  // --- HLS ---

  /**
   * master/media playlist → exact variant → classified media playlist → segments appended in order with a
   * checkpoint → the assembled file verified as the container its bytes prove → library. Never COMPLETED before
   * the finished file is a valid, single, playable stream.
   */
  private suspend fun runHls(id: String, gen: Long, start: DownloadRow) {
    val plan = planOrFail(id, gen, start) ?: return
    // A stream that is sound only (a radio or podcast playlist) is saved as the audio file it is, not as a video.
    val audioContainer = hls.audioOnlyContainer(plan, currentRequest(id, start))
    if (audioContainer != null) {
      runTracks(
        id,
        gen,
        start,
        listOf(TrackJob.Segmented(TrackRole.AUDIO, plan, partFileFor(id), checkpointFileFor(id))),
        reResolve = { planOrFail(id, gen, start, expired = true)?.let { listOf(TrackJob.Segmented(TrackRole.AUDIO, it, partFileFor(id), checkpointFileFor(id))) } },
        audioContainer = audioContainer,
      )
      return
    }
    runTracks(
      id,
      gen,
      start,
      hlsJobs(id, plan, start.soundOnly),
      // Segment links expired: re-read the playlists (fresh tokens) and continue from the checkpoints. A playlist
      // that no longer describes the same stream restarts that track from zero instead of splicing another one in.
      reResolve = { planOrFail(id, gen, start, expired = true)?.let { hlsJobs(id, it, start.soundOnly) } },
      // One timeline split by discontinuities cannot be rewritten as one MP4: such a stream is kept as it downloaded.
      // ("Audio only" has no picture to stay in sync with: its parts are joined one after the other.)
      keepAsDownloaded = (plan.audio.takeIf { start.soundOnly } ?: plan).hasDiscontinuities,
    )
  }

  /**
   * The variant's media playlist and, when its sound is a separate rendition, that rendition's playlist.
   * [soundOnly]: the separate rendition alone, when there is one.
   */
  private fun hlsJobs(id: String, plan: HlsPlan, soundOnly: Boolean): List<TrackJob> = listOfNotNull(
    TrackJob.Segmented(TrackRole.VIDEO, plan, partFileFor(id), checkpointFileFor(id)).takeUnless { soundOnly && plan.audio != null },
    plan.audio?.let { TrackJob.Segmented(TrackRole.AUDIO, it, audioPartFor(id), audioCheckpointFor(id)) },
  )

  // --- live recording (F6) ---

  /** Stop buttons of the recordings running now. */
  private val recordingControls = ConcurrentHashMap<String, RecordingControl>()

  private inner class RecordingControl : LiveRecordControl {
    private val stop = MutableStateFlow(false)

    fun stop() {
      stop.value = true
    }

    override fun now(): Long = this@DownloadEngine.now()

    override fun freeBytes(): Long = runCatching { freeSpace.bytes() }.getOrDefault(Long.MAX_VALUE)

    override val stopRequested: Boolean get() = stop.value

    override suspend fun pause(ms: Long): Boolean =
      withTimeoutOrNull(ms.coerceAtLeast(0)) { stop.first { it } } != null || stop.value
  }

  /**
   * F6: records a live stream from now until Stop, its end, the maximum length, low storage or a stall
   * ([LiveHlsRecorder]), then finalizes what was recorded like any download. A recording that already has segments
   * on disk (Retry, a restart) is finalized as it is — never continued with a hole in it.
   */
  private suspend fun runRecording(id: String, gen: Long, start: DownloadRow) {
    if (!settings.liveRecording) {
      fail(id, gen, DownloadErrorCode.LIVE_UNSUPPORTED, "Live recording is off")
      return
    }
    LiveCheckpoint.read(liveCheckpointFor(id))?.takeIf { it.partBytes > 0 }?.let { saved ->
      finalizeRecording(id, gen, start, saved.partBytes, saved.container ?: Container.TS, saved.hasDiscontinuities, audio = recordedAudioOf(id))
      return
    }
    val plan = planOrFail(id, gen, start, live = true) ?: return
    // The Stop button exists before the row says RECORDING: a Stop in between is never mistaken for a dead recording.
    val control = RecordingControl()
    recordingControls[id] = control
    if (setState(id, gen, DownloadState.RECORDING) == null) {
      recordingControls.remove(id, control)
      return
    }
    paths.workDir(id).mkdirs()
    val recorded = AtomicLong(0)
    val spec = LiveRecordSpec(
      partFile = partFileFor(id),
      checkpointFile = liveCheckpointFor(id),
      maxDurationUs = settings.liveRecordingMaxMinutes * 60L * 1_000_000L,
      connections = settings.connectionsPerFile,
      // Used only when the stream keeps its sound in a separate rendition (the plan says so).
      audio = LiveRecordSpec(
        partFile = audioPartFor(id),
        checkpointFile = liveAudioCheckpointFor(id),
        maxDurationUs = settings.liveRecordingMaxMinutes * 60L * 1_000_000L,
        connections = settings.connectionsPerFile,
        audioOnly = true,
      ),
    )
    val outcome: LiveRecordOutcome? = try {
      streamWithProgress(id, gen, recorded) { onProgress ->
        hls.record(plan, currentRequest(id, start), spec, bandwidth.throttleFor(id), control) { bytes, recordedUs ->
          recorded.set(recordedUs)
          onProgress(bytes, null)
        }
      }
    } catch (e: NetworkNoLongerAllowed) {
      // Wi-Fi only, or a download rule, ended it: what was recorded is kept.
      null
    } catch (e: MediaRefusedException) {
      fail(id, gen, mapProbeFailure(e.reason), e.message)
      cleanupWork(id)
      return
    } finally {
      recordingControls.remove(id, control)
    }
    val saved = LiveCheckpoint.read(liveCheckpointFor(id))
    finalizeRecording(
      id,
      gen,
      start,
      bytes = outcome?.bytesWritten ?: saved?.partBytes ?: 0L,
      container = outcome?.container ?: saved?.container ?: Container.TS,
      hasDiscontinuities = outcome?.hasDiscontinuities ?: saved?.hasDiscontinuities ?: false,
      reason = outcome?.reason,
      audio = outcome?.audio?.let { RecordedAudio(it.bytesWritten, it.container) } ?: recordedAudioOf(id),
    )
  }

  /**
   * The recorded segments → the library: verified like a downloaded stream, remuxed into an MP4 (an fMP4 or a
   * transport stream), or kept as the transport stream it is when its timeline restarts (discontinuities), as a VOD
   * stream with discontinuities is. A separately recorded audio rendition ([audio]) is merged in, like a download's
   * separate audio. Nothing recorded is a failure.
   */
  private suspend fun finalizeRecording(
    id: String,
    gen: Long,
    start: DownloadRow,
    bytes: Long,
    container: Container,
    hasDiscontinuities: Boolean,
    reason: LiveStopReason? = null,
    audio: RecordedAudio? = null,
  ) {
    if (bytes <= 0L) {
      when (reason) {
        LiveStopReason.LOW_STORAGE -> fail(id, gen, DownloadErrorCode.NO_SPACE, "Not enough free space to record")
        LiveStopReason.STOPPED -> fail(id, gen, DownloadErrorCode.NETWORK, "Stopped before anything was recorded")
        else -> fail(id, gen, DownloadErrorCode.NETWORK, "Nothing was recorded: the stream sent no video")
      }
      cleanupWork(id)
      return
    }
    val part = partFileFor(id)
    // A crash can leave the start of a segment after the last whole one: the checkpoint says what is whole.
    runCatching { java.io.RandomAccessFile(part, "rw").use { if (it.length() > bytes) it.setLength(bytes) } }
    val sound = audio?.takeIf { it.bytes > 0 }
    sound?.let { recorded ->
      runCatching { java.io.RandomAccessFile(audioPartFor(id), "rw").use { if (it.length() > recorded.bytes) it.setLength(recorded.bytes) } }
    }
    val total = bytes + (sound?.bytes ?: 0L)
    persistProgress(id, gen, total, total)
    if (setState(id, gen, DownloadState.PROCESSING) == null) return
    val expectation = VerifyExpectation(container = container.takeIf { it == Container.TS || it == Container.MP4 }, expectedBytes = bytes)
    if (!verifiedOrFail(id, gen, part, expectation)) return
    if (failedAsAudioOnly(id, gen, part, "This stream has no video")) return
    val video = TrackFile(part, MediaProcessor.trackContainer(container))
    if (sound != null) {
      // Two tracks are always merged into one MP4; each keeps the stream's clock, so they stay in sync.
      val input = ProcessingInput.Split(video, TrackFile(audioPartFor(id), MediaProcessor.trackContainer(sound.container)), sameTimeline = true)
      processAndFinalize(id, gen, start, input, keptContainer = container, contentType = null)
      return
    }
    if (hasDiscontinuities && container == Container.TS) {
      finalizeAndComplete(id, gen, start, part, Container.TS, contentType = null)
      return
    }
    processAndFinalize(id, gen, start, ProcessingInput.Single(video), keptContainer = container, contentType = null)
  }

  /** F6: a recording's separate audio rendition as recorded: its whole bytes and the container they confirmed. */
  private data class RecordedAudio(val bytes: Long, val container: Container)

  /** F6: after a process death, finalize what an interrupted recording's checkpoint describes (no new segments). */
  private suspend fun recoverRecording(row: DownloadRow) {
    stopWorker(row.id)
    val gen = mutex.withLock { bumpGenerationLocked(row.id) }
    lateinit var job: Job
    job = scope.launch(start = CoroutineStart.LAZY) {
      try {
        val saved = LiveCheckpoint.read(liveCheckpointFor(row.id))
        finalizeRecording(
          row.id,
          gen,
          row,
          saved?.partBytes ?: 0L,
          saved?.container ?: Container.TS,
          saved?.hasDiscontinuities ?: false,
          audio = recordedAudioOf(row.id),
        )
      } catch (c: kotlinx.coroutines.CancellationException) {
        throw c
      } catch (e: Throwable) {
        fail(row.id, gen, mapThrowable(e))
      } finally {
        activeJobs.remove(row.id, job)
      }
    }
    activeJobs[row.id] = job
    job.start()
  }

  override suspend fun stopRecording(id: String): DownloadRecord {
    val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
    if (row.kind != SourceKind.LIVE || row.state.isTerminal || row.state == DownloadState.PROCESSING) {
      throw InvalidStateException("This download is not recording")
    }
    recordingControls[id]?.let { control ->
      // The recorder notices within one wait and the worker finalizes what was recorded.
      control.stop()
      return recordOf(row)
    }
    if (row.state == DownloadState.RECORDING) {
      recoverRecording(row)
      return recordOf(row)
    }
    // Not recording yet (queued, waiting, preparing): there is nothing to keep.
    cancel(id)
    return recordOf(store.find(id) ?: row)
  }

  // --- split video + audio files ---

  /**
   * A video file and an audio file of one video (a player fed from separate tracks): both classified for their role
   * and checked to be one video's, downloaded one after the other (each resumable), then merged into one file.
   */
  private suspend fun runSplit(id: String, gen: Long, start: DownloadRow) {
    val resolved = splitOrFail(id, gen, start) ?: return
    runTracks(
      id,
      gen,
      start,
      splitJobs(id, resolved, start.soundOnly),
      reResolve = { splitOrFail(id, gen, start, expired = true)?.let { splitJobs(id, it, start.soundOnly) } },
    )
  }

  /** [soundOnly]: the audio file alone. */
  private fun splitJobs(id: String, resolved: SplitResolution.Ready, soundOnly: Boolean): List<TrackJob> = listOfNotNull(
    TrackJob.Whole(TrackRole.VIDEO, resolved.video.finalUrl, partFileFor(id), resolved.video.sizeBytes).takeUnless { soundOnly },
    TrackJob.Whole(TrackRole.AUDIO, resolved.audio.finalUrl, audioPartFor(id), resolved.audio.sizeBytes),
  )

  private suspend fun splitOrFail(id: String, gen: Long, row: DownloadRow, expired: Boolean = false): SplitResolution.Ready? {
    val audioUrl = row.audioUrl ?: run {
      fail(id, gen, DownloadErrorCode.AUDIO_TRACK_MISSING, "No audio file for this video")
      return null
    }
    var attempt = 0
    while (true) {
      val context = currentRequest(id, row)
      var result = split.resolve(row.url, audioUrl, context)
      if (result is SplitResolution.Refused && needsSession(result.failure, context)) {
        result = split.resolve(row.url, audioUrl, context.copy(useCookies = true))
        if (result is SplitResolution.Ready && adoptSession(id, gen) == null) return null
      }
      when (result) {
        is SplitResolution.Ready -> return result
        is SplitResolution.Refused -> {
          if (isTransient(result.failure) && attempt < CLASSIFY_RETRY_DELAYS_MS.size) {
            if (!waitBeforeRetry(id, gen, CLASSIFY_RETRY_DELAYS_MS[attempt++], DownloadState.PROBING)) return null
            continue
          }
          failClassification(id, gen, result.failure, expired)
          return null
        }
      }
    }
  }

  // --- track downloads (HLS, DASH, split) ---

  /** One file of a download's work folder: the video or the separate audio, fetched whole or as segments. */
  private sealed interface TrackJob {
    val role: TrackRole
    val partFile: File
    /** A size to show progress against (a probe's length, a bitrate estimate); null when unknown. */
    val expectedBytes: Long?
    /** See [TrackFile.timeOffsetUs]. */
    val timeOffsetUs: Long

    data class Whole(
      override val role: TrackRole,
      val url: String,
      override val partFile: File,
      override val expectedBytes: Long?,
      override val timeOffsetUs: Long = 0,
    ) : TrackJob

    data class Segmented(
      override val role: TrackRole,
      val plan: HlsPlan,
      override val partFile: File,
      val checkpoint: File,
      override val timeOffsetUs: Long = 0,
    ) : TrackJob {
      override val expectedBytes: Long? get() = plan.estimatedBytes
    }
  }

  private data class TrackResult(val job: TrackJob, val bytes: Long, val container: TrackContainer, val timeOffsetUs: Long)

  /** What is durably on disk for [job] right now (progress and the retry budget's high-water mark). */
  private fun onDisk(job: TrackJob): Long = when (job) {
    is TrackJob.Whole -> PartProgress.bytesOnDisk(job.partFile)
    is TrackJob.Segmented -> HlsCheckpoint.read(job.checkpoint)?.partBytes ?: 0L
  }

  /**
   * Downloads every track of a stream or split download, one after the other, into its own file in the work folder —
   * each resumable (a file from its `.part`, segments from their checkpoint; a finished track is never fetched
   * again) — then verifies the video, and merges or remuxes them into the one file the library keeps. An expired
   * link re-resolves the source through [reResolve] once and continues from the bytes on disk.
   */
  private suspend fun runTracks(
    id: String,
    gen: Long,
    start: DownloadRow,
    first: List<TrackJob>,
    reResolve: suspend () -> List<TrackJob>?,
    keepAsDownloaded: Boolean = false,
    audioContainer: Container? = null,
  ) {
    var jobs = first
    val estimate = jobs.mapNotNull { it.expectedBytes }.takeIf { it.size == jobs.size }?.sum()
    if (setState(id, gen, DownloadState.DOWNLOADING) { it.copy(totalBytes = estimate ?: it.totalBytes) } == null) return
    paths.workDir(id).mkdirs()
    if (!hasRoomFor(id, gen, estimate, partFileFor(id))) return

    val results = transferWithRecovery(
      id = id,
      gen = gen,
      progressBytes = { jobs.sumOf { onDisk(it) } },
      refresh = { status ->
        if (status in SESSION_STATUS && adoptSession(id, gen) == null) return@transferWithRecovery false
        val again = setState(id, gen, DownloadState.PROBING)?.let { reResolve() }
        if (again == null) {
          false
        } else {
          jobs = again
          setState(id, gen, DownloadState.DOWNLOADING) != null
        }
      },
      segmented = jobs.any { it is TrackJob.Segmented },
    ) {
      val context = currentRequest(id, start)
      segmentCounts.track(
        id,
        jobs.filterIsInstance<TrackJob.Segmented>().map { SegmentCounts.Track(it.checkpoint, it.plan.segments.size) },
      )
      streamWithProgress(id, gen) { onProgress ->
        val done = ArrayList<TrackResult>(jobs.size)
        var before = 0L
        for ((index, job) in jobs.withIndex()) {
          val later = jobs.drop(index + 1).sumOf { it.expectedBytes ?: 0L }
          val result = runJob(job, context, bandwidth.throttleFor(id)) { bytes, total ->
            onProgress(before + bytes, total?.let { before + it + later })
          }
          done += result
          before += result.bytes
        }
        done
      }
    } ?: return
    segmentCounts.forget(id)

    val bytes = results.sumOf { it.bytes }
    persistProgress(id, gen, bytes, bytes)
    if (setState(id, gen, DownloadState.PROCESSING) == null) return

    if (audioContainer != null) {
      // A sound-only stream: the segments, joined, are the audio file (packed audio already without its ID3 tags).
      val track = results.first()
      // Fragmented MP4 audio is sniffed as MP4 (it has no M4A brand): any clean container with no encryption passes.
      val expected = audioContainer.takeIf { it != Container.M4A }
      if (!verifiedOrFail(id, gen, track.job.partFile, VerifyExpectation(container = expected, expectedBytes = track.bytes))) return
      finalizeAndComplete(id, gen, start, track.job.partFile, audioContainer, null)
      return
    }
    val separateSound = results.singleOrNull()?.takeIf { start.soundOnly && it.job.role == TrackRole.AUDIO }
    if (separateSound != null) {
      extractSound(id, gen, start, TrackFile(separateSound.job.partFile, separateSound.container), brokenTimeline = keepAsDownloaded)
      return
    }
    val video = results.first { it.job.role == TrackRole.VIDEO }
    val audio = results.firstOrNull { it.job.role == TrackRole.AUDIO }
    // The video track is checked like any finished download (clean container, no encrypted track, a picture).
    val videoContainer = MediaProcessor.keptContainer(video.container)
    val expectation = VerifyExpectation(
      container = videoContainer.takeIf { it == Container.TS || it == Container.MP4 || it == Container.WEBM },
      expectedBytes = if (video.job is TrackJob.Segmented) video.bytes else null,
    )
    if (!verifiedOrFail(id, gen, video.job.partFile, expectation)) return
    if (start.soundOnly) {
      extractSound(id, gen, start, TrackFile(video.job.partFile, video.container), brokenTimeline = keepAsDownloaded)
      return
    }
    if (failedAsAudioOnly(id, gen, video.job.partFile, "This stream has no video")) return

    val videoFile = TrackFile(video.job.partFile, video.container, video.timeOffsetUs)
    val input = if (audio != null) {
      ProcessingInput.Split(videoFile, TrackFile(audio.job.partFile, audio.container, audio.timeOffsetUs))
    } else {
      ProcessingInput.Single(videoFile)
    }
    if (keepAsDownloaded && audio == null) {
      finalizeAndComplete(id, gen, start, video.job.partFile, videoContainer, contentType = null)
      return
    }
    processAndFinalize(id, gen, start, input, keptContainer = videoContainer, contentType = null)
  }

  /**
   * "Connections per file" for a file of [sizeBytes]: one for a file known to be too small to split (its requests stay
   * exactly as they always were), the setting otherwise — the transfer still needs the server to prove its ranges.
   */
  private fun connectionsFor(sizeBytes: Long?): Int =
    if (sizeBytes != null && sizeBytes < RangedDownload.MIN_PARALLEL_BYTES) 1 else settings.connectionsPerFile

  private suspend fun runJob(
    job: TrackJob,
    context: RequestContext,
    throttle: Throttle,
    onProgress: (Long, Long?) -> Unit,
  ): TrackResult =
    when (job) {
      is TrackJob.Whole -> {
        val bytes = TrackDone.length(job.partFile) ?: run {
          val spec = TransferSpec(
            url = job.url,
            context = context,
            partFile = job.partFile,
            connections = connectionsFor(job.expectedBytes),
            throttle = throttle,
          )
          val outcome = transfers.transfer(spec, onProgress)
          TrackDone.mark(job.partFile)
          outcome.bytesWritten
        }
        TrackResult(job, bytes, TrackContainers.sniff(job.partFile), job.timeOffsetUs)
      }
      is TrackJob.Segmented -> {
        val spec = HlsTransferSpec(
          job.plan,
          context,
          job.partFile,
          job.checkpoint,
          job.role,
          connections = settings.connectionsPerFile,
          throttle = throttle,
        )
        val outcome = hls.transfer(spec, onProgress)
        val container = if (outcome.packedAudio) TrackContainer.PACKED_AUDIO else MediaProcessor.trackContainer(outcome.container)
        // Packed audio carries its position on the stream clock in its ID3 tag; everything else in its samples.
        TrackResult(job, outcome.bytesWritten, container, outcome.timestampUs ?: job.timeOffsetUs)
      }
    }

  /** "Audio only": the sound of the downloaded [track] becomes the finished file; the video is never kept. */
  private suspend fun extractSound(id: String, gen: Long, start: DownloadRow, track: TrackFile, brokenTimeline: Boolean = false) =
    processAndFinalize(id, gen, start, ProcessingInput.Sound(track, brokenTimeline), keptContainer = Container.M4A, contentType = null)

  /**
   * Turns the downloaded file(s) into the library file ([MediaProcessing]): kept as downloaded, remuxed, merged or
   * transcoded; a produced file is verified like any download before it is finalized. Progress events carry the
   * stage. A failed merge or conversion keeps the downloaded tracks, so Retry only has to process them again.
   */
  private suspend fun processAndFinalize(
    id: String,
    gen: Long,
    start: DownloadRow,
    input: ProcessingInput,
    keptContainer: Container,
    contentType: String?,
  ) {
    val total = when (input) {
      is ProcessingInput.Single -> input.track.file.length()
      is ProcessingInput.Split -> input.video.file.length() + input.audio.file.length()
      is ProcessingInput.Sound -> input.track.file.length()
    }
    val result = try {
      processing.process(input, paths.workDir(id)) { stage, fraction ->
        progressFlow.tryEmit(
          DownloadProgress(
            id = id,
            phase = ProgressPhase.PROCESSING,
            bytesDone = total,
            totalBytes = total,
            fraction = fraction,
            speedBps = 0,
            etaSeconds = null,
            stage = stage,
          ),
        )
      }
    } catch (c: kotlinx.coroutines.CancellationException) {
      throw c
    } catch (e: Exception) {
      ProcessingResult.Failed(DownloadErrorCode.MUX_FAILED, "Processing failed: ${e.message}")
    }
    when (result) {
      is ProcessingResult.Failed -> {
        fail(id, gen, result.code, result.message)
        if (result.code !in RETRYABLE_PROCESSING) cleanupWork(id)
      }
      is ProcessingResult.Done -> {
        val container = if (result.operation == ProcessingOperation.KEEP) keptContainer else result.container
        if (result.operation != ProcessingOperation.KEEP) {
          // An M4A the app wrote is sniffed as MP4 (no M4A brand): any clean container passes.
          val expected = container.takeIf { it != Container.M4A }
          val verdict = verification.verify(result.file, VerifyExpectation(container = expected, expectedBytes = null))
          if (verdict is VerifyResult.Invalid) {
            val code = if (verdict.reason == ProbeFailure.DRM_PROTECTED) DownloadErrorCode.DRM_PROTECTED else DownloadErrorCode.INVALID_MEDIA
            fail(id, gen, code, "The processed file failed verification")
            cleanupWork(id)
            return
          }
        }
        finalizeAndComplete(id, gen, start, result.file, container, if (result.operation == ProcessingOperation.KEEP) contentType else null)
      }
    }
  }

  // --- classification with transient retry ---

  /**
   * Classifies a progressive source. Transient answers (no connection, 5xx, 408, 429) are waited out with bounded
   * backoff before anything is called failed; a 403 without the browsing session is retried once with it (and the
   * download keeps it), otherwise a 403 is reported as it is (only the live page can mint a new link); protected
   * and unsupported sources fail at once with their own codes.
   */
  private suspend fun probeOrFail(
    id: String,
    gen: Long,
    row: DownloadRow,
    expired: Boolean = false,
  ): ProbeResult.Success? {
    var attempt = 0
    while (true) {
      val context = currentRequest(id, row)
      var result = prober.probe(ProbeRequest(url = row.url, kind = null, manifestText = null, request = context))
      if (needsSession(result, context)) {
        val withSession = context.copy(useCookies = true)
        result = prober.probe(ProbeRequest(url = row.url, kind = null, manifestText = null, request = withSession))
        if (result is ProbeResult.Success && adoptSession(id, gen) == null) return null
      }
      when (result) {
        is ProbeResult.Success -> return result
        is ProbeResult.Failure -> {
          if (isTransient(result) && attempt < CLASSIFY_RETRY_DELAYS_MS.size) {
            if (!waitBeforeRetry(id, gen, CLASSIFY_RETRY_DELAYS_MS[attempt++], DownloadState.PROBING)) return null
            continue
          }
          failClassification(id, gen, result, expired)
          return null
        }
      }
    }
  }

  /** The HLS counterpart of [probeOrFail]: resolves the persisted variant choice to one classified media playlist. */
  private suspend fun planOrFail(id: String, gen: Long, row: DownloadRow, expired: Boolean = false, live: Boolean = false): HlsPlan? {
    var attempt = 0
    while (true) {
      val context = currentRequest(id, row)
      val planner: suspend (RequestContext) -> HlsPlanResult =
        { ctx -> if (live) hls.planLive(row.url, ctx, row.variant) else hls.plan(row.url, ctx, row.variant) }
      var result = planner(context)
      if (result is HlsPlanResult.Refused && needsSession(result.failure, context)) {
        result = planner(context.copy(useCookies = true))
        if (result is HlsPlanResult.Ready && adoptSession(id, gen) == null) return null
      }
      when (result) {
        is HlsPlanResult.Ready -> return result.plan
        is HlsPlanResult.Refused -> {
          if (isTransient(result.failure) && attempt < CLASSIFY_RETRY_DELAYS_MS.size) {
            if (!waitBeforeRetry(id, gen, CLASSIFY_RETRY_DELAYS_MS[attempt++], DownloadState.PROBING)) return null
            continue
          }
          failClassification(id, gen, result.failure, expired)
          return null
        }
      }
    }
  }

  private suspend fun failClassification(id: String, gen: Long, failure: ProbeResult.Failure, expired: Boolean) {
    val code = when {
      // #299: a download started with sign-in that is refused with a 401 needs the user name and password (again).
      failure.httpStatus == 401 && DownloadCredentials.usesSignIn(id) -> DownloadErrorCode.AUTH_REQUIRED
      expired && failure.reason in EXPIRY_FAILURES -> DownloadErrorCode.SOURCE_EXPIRED
      else -> mapProbeFailure(failure.reason)
    }
    val message = if (code == DownloadErrorCode.SOURCE_EXPIRED) EXPIRED_MESSAGE else failure.message
    fail(id, gen, code, message)
  }

  private fun isTransient(failure: ProbeResult.Failure): Boolean = when (failure.reason) {
    ProbeFailure.NETWORK -> true
    ProbeFailure.HTTP_ERROR -> failure.httpStatus.let { it == null || it >= 500 || it == 408 || it == 429 }
    else -> false
  }

  /**
   * Shows the wait as WAITING_RETRY, sleeps [delayMs], waits for a usable network, and moves back to [resumeAs].
   * False when the user superseded the download meanwhile.
   */
  private suspend fun waitBeforeRetry(id: String, gen: Long, delayMs: Long, resumeAs: DownloadState): Boolean {
    if (setState(id, gen, DownloadState.WAITING_RETRY) == null) return false
    retryDelay(delayMs)
    if (!awaitAllowed(id, gen, force = true)) return false
    return setState(id, gen, resumeAs) != null
  }

  /**
   * Runs [attempt] until it completes or fails for a reason that waiting cannot fix. Shared by both source kinds:
   * - a dropped connection, a truncated read or a 5xx/408/429 is retried with capped backoff; the budget of
   *   [MAX_NETWORK_ATTEMPTS] refills whenever [progressBytes] advanced, so a long flaky download is not killed by
   *   blips it survived, while one that keeps failing at the same byte still ends;
   * - a 403/410 re-resolves the source once through [refresh] and continues from the bytes on disk;
   * - the network becoming one this download may not use (Wi-Fi-only) waits without counting as a failure;
   * - a network error while Android says the network has no working internet waits for it (WAITING_NETWORK) and
   *   tries again without counting as a failure, for at most [MAX_INTERNET_WAITS] waits;
   * - a refusal, a 404 or a storage error fails at once with its own code.
   * Returns null when the download failed or was superseded (the row already says so).
   */
  private suspend fun <T> transferWithRecovery(
    id: String,
    gen: Long,
    progressBytes: () -> Long,
    /** Re-resolves the source after a refused/expired link ([MediaHttpException.statusCode]); false stops. */
    refresh: suspend (status: Int) -> Boolean,
    /** A segmented stream: a segment the server will not serve is [DownloadErrorCode.SEGMENT_FAILED]. */
    segmented: Boolean = false,
    attempt: suspend () -> T,
  ): T? {
    var failures = 0
    var highWater = progressBytes()
    var refreshed = false
    var internetWaits = 0
    while (true) {
      val transientCode: DownloadErrorCode
      val transientMessage: String
      try {
        return attempt()
      } catch (e: MediaRefusedException) {
        fail(id, gen, mapProbeFailure(e.reason), e.message)
        return null
      } catch (e: MediaHttpException) {
        if (!refreshed && e.statusCode in REFRESHABLE_STATUS) {
          refreshed = true
          if (!refresh(e.statusCode)) return null
          continue
        }
        if (!e.isTransient) {
          val code = mapHttpStatus(e.statusCode)
          if (segmented && code != DownloadErrorCode.SOURCE_EXPIRED) {
            fail(id, gen, DownloadErrorCode.SEGMENT_FAILED, "A segment of the stream is missing (HTTP ${e.statusCode})")
          } else {
            fail(id, gen, code, "Server returned HTTP ${e.statusCode}")
          }
          return null
        }
        transientCode = DownloadErrorCode.HTTP_ERROR
        transientMessage = "Server returned HTTP ${e.statusCode}"
      } catch (e: NetworkNoLongerAllowed) {
        // Not a failure and not an attempt: the download waits for a connection it may use (or for a rule that
        // stopped it — F3 — to clear), then resumes from the bytes already on disk.
        if (!awaitAllowed(id, gen, force = true)) return null
        if (setState(id, gen, DownloadState.DOWNLOADING) == null) return null
        continue
      } catch (e: MediaNetworkException) {
        // Android reports a network, but it has no working internet behind it (a captive portal, a DNS that answers
        // nothing): wait for it, as for no network at all, instead of spending the retries and failing. Each wait
        // ends when the internet is back or after [internetRecheckMs], then the transfer is tried again — a network
        // that works but never passes Android's check is not held up for long. After [MAX_INTERNET_WAITS] waits
        // (about 15 minutes) errors count as before.
        if (!network.hasWorkingInternet() && internetWaits < MAX_INTERNET_WAITS) {
          internetWaits += 1
          if (awaitWorkingInternet(id, gen) == null) return null
          continue
        }
        transientCode = DownloadErrorCode.NETWORK
        transientMessage = "Network error during download" // the `.part` is kept for resume
      } catch (e: IOException) {
        if (isOutOfSpace(e)) {
          fail(id, gen, DownloadErrorCode.NO_SPACE, "Not enough storage left for this video")
        } else {
          fail(id, gen, DownloadErrorCode.STORAGE_ERROR, "Could not write the download")
        }
        return null
      }

      // Transient: the `.part` is intact, so a dropped connection, a Wi-Fi ⇄ mobile switch or an overloaded server
      // is something to wait out rather than a failure the user has to notice and retry by hand.
      val onDisk = progressBytes()
      if (onDisk > highWater) {
        highWater = onDisk
        failures = 0
      }
      failures += 1
      if (failures > RetryLimit.attempts(retryLimit())) {
        fail(id, gen, transientCode, transientMessage)
        return null
      }
      // A little backoff, so a server that keeps resetting is not hammered between attempts.
      if (!waitBeforeRetry(id, gen, minOf(failures * RETRY_BACKOFF_MS, MAX_RETRY_BACKOFF_MS), DownloadState.DOWNLOADING)) {
        return null
      }
    }
  }

  /** Verifies the assembled `.part`; a protected file fails as protected, anything else invalid as corrupt. */
  private suspend fun verifiedOrFail(id: String, gen: Long, partFile: File, expectation: VerifyExpectation): Boolean {
    val verdict = verification.verify(partFile, expectation)
    if (verdict !is VerifyResult.Invalid) return true
    if (verdict.reason == ProbeFailure.DRM_PROTECTED) {
      fail(id, gen, DownloadErrorCode.DRM_PROTECTED, "This video is protected")
    } else {
      fail(id, gen, DownloadErrorCode.PROCESSING_FAILED, "The downloaded file failed verification")
    }
    cleanupWork(id)
    return false
  }

  /**
   * The verified file decodes with sound and no picture — an audio file, or the audio half of a stream split into
   * separate audio and video: not a video download. The probe already refuses one whose track list is in its first
   * bytes; this catches the rest (a `moov` at the end, WebM, MPEG-TS). True when it failed the download.
   */
  private suspend fun failedAsAudioOnly(id: String, gen: Long, partFile: File, message: String): Boolean {
    val metadata = runCatching { inspector.inspect(partFile) }.getOrNull()
    if (metadata == null || metadata.hasVideo || !metadata.hasAudio) return false
    fail(id, gen, DownloadErrorCode.UNSUPPORTED_FORMAT, message)
    cleanupWork(id)
    return true
  }

  /** Moves the verified `.part` into the library and commits COMPLETED — once, and only for the current worker. */
  private suspend fun finalizeAndComplete(
    id: String,
    gen: Long,
    start: DownloadRow,
    partFile: File,
    container: Container,
    contentType: String?,
  ) {
    val mediaType = MediaTypes.forContainer(container)
    val extension = preferredExtensionFor(id, container, partFile)
      ?: mediaType?.extension ?: container.wire.takeIf { it != Container.UNKNOWN.wire } ?: "bin"
    val dest = paths.newLibraryFile(start.site, start.title, id, extension)
    // Persist the intended final path *before* the move, so a crash between the move and the COMPLETED commit is
    // recoverable at startup by the real file. Superseded (paused/cancelled) → abort and leave temp for cleanup.
    if (setFilePath(id, gen, paths.toStoredPath(dest)) == null) return
    try {
      transfers.finalizeToFile(partFile, dest)
    } catch (e: IOException) {
      fail(id, gen, DownloadErrorCode.STORAGE_ERROR, "Could not save the finished file")
      return
    }

    val toGallery = wantsGallery(start)
    val completed = finalizeLock.withLock {
      // The same bytes reached through another link (another page, a rotated CDN path): the user already has this
      // video. The new copy is discarded — never a second library item, never a `video (1).mp4` in the gallery.
      val audioOnly = mediaType?.mimeType?.startsWith("audio/") == true
      val same = try {
        savedVideos.findByContent(dest, excludeId = id, audioOnly = audioOnly)
      } catch (c: kotlinx.coroutines.CancellationException) {
        throw c
      } catch (e: Exception) {
        null // an unreadable candidate is not a duplicate; the download completes as usual
      }
      if (same != null && !duplicateBypass.contains(id)) {
        dest.delete()
        cleanupWork(id)
        fail(id, gen, DownloadErrorCode.DUPLICATE, DUPLICATE_MESSAGE)
        return
      }

      val metadata = runCatching { inspector.inspect(dest) }.getOrNull()
      // A missing thumbnail is a cosmetic gap, never a reason to fail a verified download.
      val thumbnail = metadata?.let { runCatching { thumbnails.create(id, dest, it) }.getOrNull() }
      val item = buildLibraryItem(start, container, contentType, dest, metadata, thumbnail, galleryPending = toGallery)

      // Atomically: only if still the current, non-terminal owner do we insert the library item AND mark COMPLETED.
      try {
        mutex.withLock {
          val row = store.find(id) ?: return@withLock null
          if (generations[id] != gen || row.state.isTerminal) return@withLock null
          library.insertCompleted(item) // idempotent: a re-run finds the item already there
          saveCompleted(row.copy(state = DownloadState.COMPLETED, bytesDone = dest.length(), totalBytes = dest.length(), errorCode = null, errorMessage = null, updatedAt = now()))
        }
      } catch (c: kotlinx.coroutines.CancellationException) {
        throw c
      } catch (e: Exception) {
        // Library persistence genuinely failed: never claim COMPLETED, and drop the finalized file so it is not orphaned.
        dest.delete()
        cleanupWork(id)
        fail(id, gen, DownloadErrorCode.STORAGE_ERROR, "Could not record the finished file in the library")
        return
      }
    }
    if (completed != null) {
      stateFlow.tryEmit(recordOf(completed))
      cleanupWork(id)
      // After COMPLETED, never before: only the final verified file is ever published, and a gallery failure can
      // no longer touch the download or its library item.
      if (toGallery) gallery.publish(id)
    } else {
      // Lost the race to pause/cancel: no library insert happened, so drop the finalized file we produced.
      dest.delete()
      cleanupWork(id)
    }
  }

  /**
   * #494: the extension [id] asked for when it is a safe alias for [container] ([PreferredExtensions.resolve]); null
   * keeps the usual one. Only an MP4 with a preference is looked at (whether it has a picture).
   */
  private suspend fun preferredExtensionFor(id: String, container: Container, file: File): String? {
    val preferred = preferredExtensions.get(id) ?: return null
    if (container != Container.MP4) return null
    val metadata = runCatching { inspector.inspect(file) }.getOrNull()
    val audioOnly = metadata != null && !metadata.hasVideo && metadata.hasAudio
    return PreferredExtensions.resolve(preferred, container, audioOnly)
  }

  /**
   * Holds the download in WAITING_NETWORK until the network has working internet, or [internetRecheckMs] passed.
   * True when it has, false after the wait ran out, null when the user superseded the download meanwhile.
   */
  private suspend fun awaitWorkingInternet(id: String, gen: Long): Boolean? {
    if (setState(id, gen, DownloadState.WAITING_NETWORK) == null) return null
    val working = withTimeoutOrNull(internetRecheckMs) { network.awaitWorkingInternet() } != null
    val live = store.find(id)?.let { generations[id] == gen && !it.state.isTerminal } ?: false
    if (!live) return null
    if (setState(id, gen, DownloadState.DOWNLOADING) == null) return null
    return working
  }

  /**
   * Holds the download in WAITING_NETWORK until there is a network it is allowed to use. Returns false when the
   * user superseded it meanwhile (paused, cancelled), so the caller stops without touching the row.
   */
  private suspend fun awaitNetwork(id: String, gen: Long, force: Boolean = false): Boolean {
    val wifiOnly = NetworkChoices.effective(networkChoices.wifiOnly(id), settings.wifiOnly)
    if (!force && network.isUsable(wifiOnly)) return true
    if (network.isUsable(wifiOnly)) return true
    if (setState(id, gen, DownloadState.WAITING_NETWORK) == null) return false
    network.awaitUsable(wifiOnly)
    return store.find(id)?.let { generations[id] == gen && !it.state.isTerminal } ?: false
  }

  // --- F3: rules (start time, download hours, roaming, charging, battery) ---

  /** The download's own record, with what holds it (F3) and its start time. */
  private fun recordOf(row: DownloadRow): DownloadRecord {
    val hold = holds[row.id]?.takeIf { row.state == DownloadState.WAITING_CONDITIONS }
    val recordedMs = if (row.kind == SourceKind.LIVE) LiveCheckpoint.read(liveCheckpointFor(row.id))?.recordedUs?.div(1000) else null
    return row.toRecord().copy(waitReason = hold?.reason, waitUntil = hold?.until, startAt = schedules[row.id], recordedMs = recordedMs)
  }

  private fun holdFor(id: String): Hold? = DownloadRules.hold(schedules[id], settings, device.current(), now(), zone())

  /** How long until the time part of the rules next changes for [id] (null: nothing timed). */
  private fun untilNextTimeChange(id: String): Long? =
    DownloadRules.nextTimeChange(schedules[id], settings, now(), zone())?.let { (it - now()).coerceAtLeast(1L) }

  /** Waits for the next change of any rule input, or until the time rules are due. */
  private suspend fun awaitPolicyChange(id: String, version: Long) {
    withTimeoutOrNull(untilNextTimeChange(id) ?: Long.MAX_VALUE) { policyVersion.first { it != version } }
  }

  /** Once per process: the persisted start times (they survive restarts and reboots). */
  private suspend fun loadSchedules() {
    if (!schedulesLoaded.compareAndSet(false, true)) return
    runCatching { store.listSchedules() }.getOrNull()?.let { schedules.putAll(it) }
  }

  /** The rules, then the network: true once the download may run, false when it was superseded meanwhile. */
  private suspend fun awaitAllowed(id: String, gen: Long, force: Boolean = false): Boolean {
    if (!awaitConditions(id, gen)) return false
    return awaitNetwork(id, gen, force)
  }

  /**
   * Holds the download in WAITING_CONDITIONS while a rule holds it, with the rule and its end time in the record
   * ("Scheduled for 02:00", "Waiting for charging"…), then lets it go on. False when the user superseded it.
   */
  private suspend fun awaitConditions(id: String, gen: Long): Boolean {
    loadSchedules()
    var held = false
    while (true) {
      val version = policyVersion.value
      val hold = holdFor(id)
      if (hold == null) {
        holds.remove(id)
        // A start time that has arrived has done its job.
        schedules[id]?.takeIf { it <= now() }?.let {
          schedules.remove(id)
          runCatching { store.saveSchedule(id, null) }
        }
        return !held || setState(id, gen, DownloadState.QUEUED) != null
      }
      val reported = holds.put(id, hold)
      if (!held || reported != hold) {
        if (setState(id, gen, DownloadState.WAITING_CONDITIONS) == null) {
          holds.remove(id)
          return false
        }
      }
      held = true
      awaitPolicyChange(id, version)
      if (store.find(id)?.let { generations[id] == gen && !it.state.isTerminal } != true) {
        holds.remove(id)
        return false
      }
    }
  }

  /** Returns once a rule holds [id]; a running transfer is then stopped and waits (see [streamWithProgress]). */
  private suspend fun awaitHeld(id: String) {
    while (true) {
      val version = policyVersion.value
      if (holdFor(id) != null) return
      awaitPolicyChange(id, version)
    }
  }

  override suspend fun setDownloadStartAt(id: String, startAt: Long?): DownloadRecord {
    loadSchedules()
    val row = store.find(id) ?: throw NotFoundException("Unknown download $id")
    if (row.state.isTerminal) throw InvalidStateException("Cannot schedule a ${row.state.wire} download")
    store.saveSchedule(id, startAt)
    if (startAt == null) schedules.remove(id) else schedules[id] = startAt
    policyVersion.update { it + 1 }
    val later = startAt != null && startAt > now()
    when {
      // A paused download given a start time starts then by itself.
      row.state == DownloadState.PAUSED && later -> restart(id, allowed = setOf(DownloadState.PAUSED), bumpAttempts = false)
      // A running one gives its slot back and waits (its bytes stay); one already waiting just looks again.
      later && row.state in RUNNING && row.state != DownloadState.WAITING_CONDITIONS -> launchWorker(id)
      else -> Unit
    }
    return recordOf(store.find(id) ?: row)
  }

  override suspend fun wakePlan(): WakePlan? {
    loadSchedules()
    val waiting = store.list(now()).filter { it.state == DownloadState.WAITING_CONDITIONS }
    if (waiting.isEmpty()) return null
    val current = settings
    val earliest = waiting.minOf { row -> holdFor(row.id)?.until ?: now() }
    return WakePlan(
      earliestAt = earliest,
      requiresCharging = current.onlyWhileCharging,
      requiresBatteryNotLow = current.pauseOnLowBattery,
      notRoaming = current.notOnRoaming,
      unmetered = current.wifiOnly,
    )
  }

  /** Refuses before the first byte when the volume cannot hold the file, instead of failing near the end. */
  private suspend fun hasRoomFor(id: String, gen: Long, sizeBytes: Long?, partFile: File): Boolean {
    val needed = sizeBytes ?: return true
    val onDisk = PartProgress.bytesOnDisk(partFile)
    val free = runCatching { freeSpace.bytes() }.getOrDefault(Long.MAX_VALUE)
    if (free >= needed - onDisk + FREE_SPACE_MARGIN_BYTES) return true
    fail(id, gen, DownloadErrorCode.NO_SPACE, "Not enough storage left for this video")
    return false
  }

  private fun isOutOfSpace(e: IOException): Boolean {
    val message = generateSequence<Throwable>(e) { it.cause }.mapNotNull { it.message }.joinToString(" ")
    return message.contains("ENOSPC", ignoreCase = true) || message.contains("No space left", ignoreCase = true)
  }

  /** Raised when the network stopped being one this download is allowed to use, mid-transfer. */
  private class NetworkNoLongerAllowed : Exception()

  /**
   * How many downloads may actually run at once. Extra taps stay QUEUED — which is what the word means — so a
   * user who starts ten videos gets a working queue instead of ten transfers fighting for the same connection,
   * the same disk and the same CPU.
   *
   * Internal (not private) only so DownloadEngineSlotsTest can drive it directly.
   */
  internal class Slots(limit: Int) {
    private val lock = Mutex()
    private val waiting = ArrayDeque<kotlinx.coroutines.CompletableDeferred<Unit>>()
    private var limit = limit.coerceAtLeast(1)
    private var used = 0

    /** H4: the download each waiter is; [waiting] keeps their arrival order. */
    private val waiterIds = HashMap<kotlinx.coroutines.CompletableDeferred<Unit>, String>()

    /** H4: the user's queues and start order; null or default = today's first-come order. */
    @Volatile var order: QueueOrderBook? = null

    suspend fun acquire(id: String) {
      val waiter = lock.withLock {
        // A download of a held queue (H4) waits even when a slot is free.
        if (used < limit && !isHeld(id)) {
          used += 1
          return
        }
        kotlinx.coroutines.CompletableDeferred<Unit>().also {
          waiting.addLast(it)
          waiterIds[it] = id
        }
      }
      try {
        waiter.await()
      } catch (c: kotlinx.coroutines.CancellationException) {
        // A download paused or cancelled while queued must not hold a place in the line — nor keep a slot that was
        // handed to it just as it was stopped: that one goes on to the next download (or is freed), or the queue
        // would stall for good. NonCancellable: this coroutine is already cancelled, and a busy lock must not skip it.
        kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) {
          lock.withLock {
            waiterIds.remove(waiter)
            if (!waiting.remove(waiter) && waiter.isCompleted) {
              handOnLocked()
            }
          }
        }
        throw c
      }
    }

    suspend fun release() {
      // Runs in the `finally` of a worker that may have just been paused or cancelled: a busy lock must not skip it.
      kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) {
        lock.withLock { handOnLocked() }
      }
    }

    /**
     * Must be called while holding [lock]: a slot given up moves straight to the next download that may start
     * (H4: [nextLocked]), or is freed.
     */
    private fun handOnLocked() {
      val next = nextLocked()
      if (next != null) {
        // The slot moves straight to the next download: `used` stays as it is.
        next.complete(Unit)
      } else {
        used = (used - 1).coerceAtLeast(0)
      }
    }

    suspend fun setLimit(next: Int) {
      lock.withLock {
        limit = next.coerceAtLeast(1)
        while (used < limit) {
          val waiter = nextLocked() ?: break
          used += 1
          waiter.complete(Unit)
        }
      }
    }

    /** H4: hands free slots to downloads that may start now — after a queue was resumed or a download left one. */
    suspend fun reconsider() {
      lock.withLock {
        while (used < limit) {
          val waiter = nextLocked() ?: break
          used += 1
          waiter.complete(Unit)
        }
      }
    }

    private fun isHeld(id: String): Boolean = order?.snapshot?.isHeld(id) == true

    /**
     * Must be called while holding [lock]: takes the waiter that starts next out of the line. Today's first in line,
     * unless the user set queues or an order — then [QueueOrder.pickNext] (queue, the user's order, then arrival),
     * skipping held queues; null when no waiter may start.
     */
    private fun nextLocked(): kotlinx.coroutines.CompletableDeferred<Unit>? {
      val snapshot = order?.snapshot
      val next = if (snapshot == null || snapshot.isDefault) {
        waiting.firstOrNull()
      } else {
        val candidates = waiting.mapIndexed { index, waiter -> QueueOrder.Candidate(waiterIds[waiter].orEmpty(), index.toLong()) }
        QueueOrder.pickNext(candidates, snapshot)?.let { waiting[it.arrival.toInt()] }
      } ?: return null
      waiting.remove(next)
      waiterIds.remove(next)
      return next
    }
  }

  /**
   * Runs one transfer with its progress pipeline and the Wi-Fi-only watchdog. [block] receives the progress
   * callback to hand to the transfer.
   */
  private suspend fun <T> streamWithProgress(
    id: String,
    gen: Long,
    /** F6: a live recording's recorded length, reported with every sample. */
    recordedUs: AtomicLong? = null,
    block: suspend (onProgress: (Long, Long?) -> Unit) -> T,
  ): T =
    coroutineScope {
      val channel = Channel<ProgressSample>(Channel.CONFLATED)
      val collector = launch { drainProgress(id, gen, channel, recordedUs) }
      val stoppedByPolicy = AtomicBoolean(false)
      val transfer = async {
        block { bytes, total -> channel.trySend(ProgressSample(bytes, total)) }
      }
      // Watches the connection for as long as the transfer runs: Wi-Fi-only must hold a download that is
      // already going, not only refuse to start one.
      val watchdog = launch {
        network.awaitUnusable(NetworkChoices.effective(networkChoices.wifiOnly(id), settings.wifiOnly))
        stoppedByPolicy.set(true)
        transfer.cancel()
      }
      // F3: the same for the download rules — the hours ending, roaming, the charger unplugged, the battery low.
      val ruleWatch = launch {
        awaitHeld(id)
        stoppedByPolicy.set(true)
        transfer.cancel()
      }
      try {
        transfer.await()
      } catch (c: kotlinx.coroutines.CancellationException) {
        if (stoppedByPolicy.get()) throw NetworkNoLongerAllowed() else throw c
      } finally {
        watchdog.cancel()
        ruleWatch.cancel()
        channel.close()
        collector.join()
      }
    }

  /**
   * Persists progress (≤ 2 Hz) and emits it (≤ 4 Hz) with the speed over the last seconds, not the last chunk. The
   * first sample and a restart from zero go out at once; the newest sample is always emitted before the transfer's
   * next state, so the final numbers are never held back.
   */
  private suspend fun drainProgress(id: String, gen: Long, channel: ReceiveChannel<ProgressSample>, recordedUs: AtomicLong? = null) {
    val meter = SpeedMeter()
    var lastBytes = -1L
    var lastPersist = 0L
    var lastEmit = 0L
    var held: DownloadProgress? = null
    for (sample in channel) {
      val t = now()
      val first = lastBytes < 0
      val restarted = sample.bytes < lastBytes // server ignored Range: progress correctly resets, never lies upward
      val speed = meter.add(t, sample.bytes)
      if (first || restarted || t - lastPersist >= PROGRESS_PERSIST_MS) {
        persistProgress(id, gen, sample.bytes, sample.total)
        lastPersist = t
      }
      val progress = buildProgress(id, sample.bytes, sample.total, speed).let { built ->
        recordedUs?.let { built.copy(recordedMs = it.get() / 1000) } ?: built
      }
      if (first || restarted || t - lastEmit >= PROGRESS_EMIT_MS) {
        progressFlow.tryEmit(progress)
        lastEmit = t
        held = null
      } else {
        held = progress
      }
      lastBytes = sample.bytes
    }
    held?.let { progressFlow.tryEmit(it) }
  }

  // --- guarded state writes ---

  /** Persists a state transition if [id] is still owned by [gen] and not already terminal; returns the new row. */
  private suspend fun setState(
    id: String,
    gen: Long,
    state: DownloadState,
    mutate: (DownloadRow) -> DownloadRow = { it },
  ): DownloadRow? {
    val updated = mutex.withLock {
      val row = store.find(id) ?: return null
      if (generations[id] != gen || row.state.isTerminal) return null
      save(mutate(row).copy(state = state, updatedAt = now()))
    }
    stateFlow.tryEmit(recordOf(updated))
    return updated
  }

  private suspend fun fail(id: String, gen: Long, code: DownloadErrorCode, message: String? = null) {
    val failed = mutex.withLock {
      val row = store.find(id) ?: return
      if (generations[id] != gen || row.state.isTerminal) return
      save(row.copy(state = DownloadState.FAILED, errorCode = code, errorMessage = message, updatedAt = now()))
    }
    stateFlow.tryEmit(recordOf(failed))
  }

  private suspend fun persistProgress(id: String, gen: Long, bytes: Long, total: Long?) {
    // Only persists bytes/total; the progress event is emitted by the drain loop. State is left unchanged.
    mutex.withLock {
      val row = store.find(id) ?: return
      if (generations[id] != gen || row.state.isTerminal) return
      store.save(row.copy(bytesDone = bytes, totalBytes = total ?: row.totalBytes, updatedAt = now()))
    }
  }

  /** Records the intended final path if the worker still owns the download; no state change, no event. */
  private suspend fun setFilePath(id: String, gen: Long, path: String): DownloadRow? =
    mutex.withLock {
      val row = store.find(id) ?: return null
      if (generations[id] != gen || row.state.isTerminal) return null
      save(row.copy(filePath = path, updatedAt = now()))
    }

  /** Must be called while holding [mutex]. */
  private suspend fun save(row: DownloadRow): DownloadRow {
    store.save(row)
    return row
  }

  /** COMPLETED is only ever written here: with the completion recorded for JavaScript in the same transaction. */
  private suspend fun saveCompleted(row: DownloadRow): DownloadRow {
    store.saveCompleted(row)
    // A finished download no longer needs its own limit or priority.
    bandwidth.forget(row.id)
    runCatching { store.deleteBandwidth(row.id) }
    // …nor its start time (F3).
    schedules.remove(row.id)
    holds.remove(row.id)
    runCatching { store.saveSchedule(row.id, null) }
    return row
  }

  /** Must be called while holding [mutex]. */
  private fun bumpGenerationLocked(id: String): Long {
    val next = (generations[id] ?: 0L) + 1
    generations[id] = next
    return next
  }

  private fun cleanupWork(id: String) {
    runCatching { paths.workDir(id).deleteRecursively() }
  }

  private fun buildLibraryItem(
    row: DownloadRow,
    container: Container,
    probeContentType: String?,
    dest: File,
    metadata: MediaMetadata?,
    thumbnail: File? = null,
    galleryPending: Boolean = false,
  ): LibraryItem = LibraryItem(
    id = row.id,
    title = row.title,
    site = row.site,
    pageUrl = row.pageUrl,
    sourceUrl = row.url,
    file = dest,
    // The container proven from the bytes names the type; the platform's report only fills in an unknown one.
    // #494: a `.m4v` is recorded as `video/x-m4v`, the type Android pairs with that name, so no copy gets `.mp4` added.
    mimeType = PreferredExtensions.libraryMimeType(
      dest,
      MediaTypes.libraryMimeType(container, metadata?.containerMimeType ?: probeContentType),
    ) ?: "application/octet-stream",
    container = container,
    videoCodec = metadata?.videoCodec,
    audioCodec = metadata?.audioCodec,
    hasAudio = metadata?.hasAudio ?: false,
    width = metadata?.width,
    height = metadata?.height,
    durationMs = metadata?.durationMs,
    sizeBytes = dest.length(),
    thumbnail = thumbnail,
    favorite = false,
    galleryUri = null,
    createdAt = row.createdAt,
    completedAt = now(),
    identityKey = row.identityKey,
    galleryPending = galleryPending,
  )

  private fun buildProgress(id: String, bytes: Long, total: Long?, speedBps: Long): DownloadProgress {
    val fraction = total?.takeIf { it > 0 }?.let { (bytes.toDouble() / it).coerceIn(0.0, 1.0) }
    val eta = if (speedBps > 0 && total != null && total > bytes) (total - bytes) / speedBps else null
    val segments = segmentCounts.of(id)
    return DownloadProgress(
      id = id,
      phase = ProgressPhase.DOWNLOAD,
      bytesDone = bytes,
      totalBytes = total,
      fraction = fraction,
      speedBps = speedBps,
      etaSeconds = eta,
      segmentsDone = segments?.first,
      segmentsTotal = segments?.second,
    )
  }

  /** Test hook: waits until no worker is running. */
  internal suspend fun awaitIdle() {
    while (true) {
      val jobs = activeJobs.values.toList()
      if (jobs.isEmpty()) return
      jobs.joinAll()
    }
  }

  private fun RequestContext.sanitized(): RequestContext =
    copy(headers = headers.filterKeys { it.lowercase() !in SANITIZED_HEADERS })

  private fun mapProbeFailure(reason: ProbeFailure): DownloadErrorCode = when (reason) {
    ProbeFailure.NETWORK -> DownloadErrorCode.NETWORK
    ProbeFailure.HTTP_403 -> DownloadErrorCode.HTTP_403
    ProbeFailure.HTTP_404 -> DownloadErrorCode.HTTP_404
    ProbeFailure.HTTP_ERROR -> DownloadErrorCode.HTTP_ERROR
    ProbeFailure.DRM_PROTECTED -> DownloadErrorCode.DRM_PROTECTED
    ProbeFailure.LIVE_UNSUPPORTED -> DownloadErrorCode.LIVE_UNSUPPORTED
    ProbeFailure.UNSUPPORTED_FORMAT -> DownloadErrorCode.UNSUPPORTED_FORMAT
    ProbeFailure.NOT_MEDIA -> DownloadErrorCode.NOT_MEDIA
    ProbeFailure.POLICY_BLOCKED -> DownloadErrorCode.UNSUPPORTED_FORMAT
    ProbeFailure.VIDEO_TRACK_MISSING -> DownloadErrorCode.VIDEO_TRACK_MISSING
    ProbeFailure.AUDIO_TRACK_MISSING -> DownloadErrorCode.AUDIO_TRACK_MISSING
    ProbeFailure.TRACK_MISMATCH -> DownloadErrorCode.TRACK_MISMATCH
  }

  private fun mapHttpStatus(status: Int): DownloadErrorCode = when (status) {
    404 -> DownloadErrorCode.HTTP_404
    401, 403, 410 -> DownloadErrorCode.SOURCE_EXPIRED
    else -> DownloadErrorCode.HTTP_ERROR
  }

  private fun mapThrowable(e: Throwable): DownloadErrorCode = when (e) {
    is MediaRefusedException -> mapProbeFailure(e.reason)
    is MediaHttpException -> mapHttpStatus(e.statusCode)
    is MediaNetworkException -> DownloadErrorCode.NETWORK
    is IOException -> DownloadErrorCode.STORAGE_ERROR
    else -> DownloadErrorCode.UNKNOWN
  }

  private data class ProgressSample(val bytes: Long, val total: Long?)

  internal companion object {
    const val PART_NAME = "download.part"
    const val HLS_CHECKPOINT_NAME = "hls.checkpoint"
    /** F6: a recording's checkpoint, next to its `.part`. */
    const val LIVE_CHECKPOINT_NAME = "live.checkpoint"
    /** F6: the checkpoint of a recording's separate audio rendition, next to its `audio.part`. */
    const val LIVE_AUDIO_CHECKPOINT_NAME = "audio.live.checkpoint"
    /** The separate audio track of a stream or split download, next to the video's `.part`. */
    const val AUDIO_PART_NAME = "audio.part"
    const val AUDIO_CHECKPOINT_NAME = "audio.checkpoint"

    /**
     * Processing failures a Retry can fix by processing the kept tracks again (codec or muxer hiccups, or a disk that
     * filled up while the merged copy was written — the downloaded tracks stay for when there is room).
     */
    val RETRYABLE_PROCESSING = setOf(DownloadErrorCode.MUX_FAILED, DownloadErrorCode.TRANSCODE_FAILED, DownloadErrorCode.NO_SPACE)
    const val PROGRESS_PERSIST_MS = 500L
    /** Progress events at most 4 times a second per download: enough for a smooth bar, cheap for the bridge. */
    const val PROGRESS_EMIT_MS = 250L
    /** Long enough for a transfer to notice cancellation at its next read, short enough to never hang a tap. */
    const val WORKER_STOP_TIMEOUT_MS = 3_000L

    /**
     * Pausable: anything not yet verifying. Waiting states included — the notification offers Pause there, and a
     * download waiting for a network or a retry is exactly one a user may want to hold.
     */
    /** #347: mirrors one download keeps. */
    const val MAX_MIRRORS = 4

    val PAUSABLE = setOf(
      DownloadState.QUEUED,
      DownloadState.PROBING,
      DownloadState.DOWNLOADING,
      DownloadState.WAITING_NETWORK,
      DownloadState.WAITING_RETRY,
      DownloadState.WAITING_CONDITIONS,
    )

    /** Already-running states: a repeated Resume/Retry is a no-op rather than an error. */
    val RUNNING = setOf(
      DownloadState.QUEUED,
      DownloadState.PROBING,
      DownloadState.DOWNLOADING,
      DownloadState.WAITING_NETWORK,
      DownloadState.WAITING_RETRY,
      DownloadState.WAITING_CONDITIONS,
      DownloadState.RECORDING,
    )
    val SANITIZED_HEADERS = setOf("cookie", "authorization", "proxy-authorization")

    /** How often a transient failure is waited out, without progress in between, before the download fails. */
    const val MAX_NETWORK_ATTEMPTS = 5

    /** A network without working internet is waited for this long at a time, at most [MAX_INTERNET_WAITS] times. */
    const val INTERNET_RECHECK_MS = 30_000L
    const val MAX_INTERNET_WAITS = 30
    const val RETRY_BACKOFF_MS = 250L
    const val MAX_RETRY_BACKOFF_MS = 2_000L

    /** Backoff before re-classifying a source that answered with a transient failure. */
    val CLASSIFY_RETRY_DELAYS_MS = listOf(1_000L, 3_000L, 6_000L)

    /** Signed links expire; these are the answers a fresh probe of the same source can fix. */
    val REFRESHABLE_STATUS = setOf(401, 403, 410)

    /** Refusals the browsing session can answer: a request made without it is retried with it. */
    val SESSION_STATUS = setOf(401, 403)

    val EXPIRY_FAILURES = setOf(ProbeFailure.HTTP_403, ProbeFailure.HTTP_404, ProbeFailure.HTTP_ERROR)

    const val EXPIRED_MESSAGE = "This link expired. Open the page again and start the download from there."

    const val DUPLICATE_MESSAGE = "Video already downloaded"

    /** Space kept free beyond the file itself, for the finalized copy's directory entry and the database. */
    const val FREE_SPACE_MARGIN_BYTES = 32L * 1024 * 1024
  }
}

private fun <T> sharedFlow() = kotlinx.coroutines.flow.MutableSharedFlow<T>(
  extraBufferCapacity = 64,
  onBufferOverflow = kotlinx.coroutines.channels.BufferOverflow.DROP_OLDEST,
)
