package com.vidorax.media.engine

import com.vidorax.media.InvalidStateException
import com.vidorax.media.library.GalleryExport
import com.vidorax.media.library.LibraryStore
import com.vidorax.media.library.MediaInfo
import com.vidorax.media.library.MediaMetadata
import com.vidorax.media.library.SavedCopy
import com.vidorax.media.library.SavedVideoIndex
import com.vidorax.media.model.Container
import com.vidorax.media.model.LibraryItem
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.MediaHttpException
import com.vidorax.media.net.MediaRefusedException
import com.vidorax.media.model.DownloadErrorCode
import com.vidorax.media.model.ProcessingStage
import com.vidorax.media.plan.DashResolution
import com.vidorax.media.plan.SplitResolution
import com.vidorax.media.process.MediaProcessor
import com.vidorax.media.process.ProcessingInput
import com.vidorax.media.process.ProcessingOperation
import com.vidorax.media.process.ProcessingResult
import com.vidorax.media.plan.HlsPlan
import com.vidorax.media.plan.HlsPlanResult
import com.vidorax.media.plan.HlsPlanner
import com.vidorax.media.plan.LivePlans
import com.vidorax.media.plan.DashLiveNumbering
import com.vidorax.media.plan.DashPlanner
import com.vidorax.media.plan.HlsSegmentRef
import com.vidorax.media.plan.LiveWindow
import com.vidorax.media.plan.Probe
import com.vidorax.media.transfer.HlsTransfer
import com.vidorax.media.transfer.HlsTransferOutcome
import com.vidorax.media.transfer.HlsTransferSpec
import com.vidorax.media.transfer.LiveHlsRecorder
import com.vidorax.media.transfer.LiveRecordHost
import com.vidorax.media.transfer.LiveRecordOutcome
import com.vidorax.media.transfer.LiveRecordSpec
import com.vidorax.media.transfer.LiveSegmentIo
import com.vidorax.media.transfer.LiveStopReason
import com.vidorax.media.transfer.FtpTransfer
import com.vidorax.media.transfer.ProgressiveTransfer
import com.vidorax.media.transfer.TransferOutcome
import com.vidorax.media.transfer.Throttle
import com.vidorax.media.transfer.TransferSpec
import com.vidorax.media.verify.VerifyExpectation
import com.vidorax.media.verify.VerifyResult
import com.vidorax.media.verify.Verifier
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

/**
 * The download engine orchestrates side effects through these narrow ports rather than the concrete components
 * directly, so the orchestration logic (state machine, race safety, idempotency) is unit-testable with fakes and
 * without a network, a device, or a real database. The production adapters below just delegate to the already
 * tested progressive foundation — no logic is duplicated. `DownloadEngineApi` remains the one public API.
 */
internal fun interface Prober {
  suspend fun probe(request: ProbeRequest): ProbeResult

  /** F6: a live HLS stream classified for recording ([SourceKind.LIVE]), with the same refusals as a download. */
  suspend fun probeLive(request: ProbeRequest): ProbeResult =
    ProbeResult.Failure(ProbeFailure.LIVE_UNSUPPORTED, null, "Live recording is not available")
}

internal interface Transfers {
  suspend fun transfer(
    spec: TransferSpec,
    onProgress: (bytesDone: Long, totalBytes: Long?) -> Unit,
  ): TransferOutcome.Completed

  fun finalizeToFile(partFile: File, destFile: File)
}

internal fun interface Verification {
  fun verify(file: File, expectation: VerifyExpectation): VerifyResult
}

/**
 * Unencrypted VOD HLS: [plan] resolves and classifies the stream (variant, media playlist, live/DRM/format
 * refusals); [transfer] writes its segments, in order and resumably, into the download's `.part`.
 */
internal interface HlsDownloads {
  suspend fun plan(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult

  suspend fun transfer(spec: HlsTransferSpec, onProgress: (bytesDone: Long, totalBytes: Long?) -> Unit): HlsTransferOutcome

  /** The audio container when [plan] is a stream of sound only (an audio file in segments); null for a video. */
  suspend fun audioOnlyContainer(plan: HlsPlan, context: RequestContext): Container? = null

  /** F6: a live stream to record (same choice and refusals as [plan]; a playlist without an end is what is wanted). */
  suspend fun planLive(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult =
    HlsPlanResult.Refused(ProbeResult.Failure(ProbeFailure.LIVE_UNSUPPORTED, null, "Live recording is not available"))

  /** F6: records [plan]'s live playlist until [control] stops it or the stream ends ([LiveHlsRecorder]). */
  suspend fun record(
    plan: HlsPlan,
    context: RequestContext,
    spec: LiveRecordSpec,
    throttle: Throttle,
    control: LiveRecordControl,
    onProgress: (bytes: Long, recordedUs: Long) -> Unit,
  ): LiveRecordOutcome = throw MediaRefusedException(ProbeFailure.LIVE_UNSUPPORTED, "Live recording is not available")

  companion object {
    /** A host without HLS support: every HLS source is refused as unsupported, never half-downloaded. */
    val UNSUPPORTED = object : HlsDownloads {
      override suspend fun plan(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult =
        HlsPlanResult.Refused(ProbeResult.Failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "HLS is not available"))

      override suspend fun transfer(spec: HlsTransferSpec, onProgress: (Long, Long?) -> Unit): HlsTransferOutcome =
        throw MediaRefusedException(ProbeFailure.UNSUPPORTED_FORMAT, "HLS is not available")
    }
  }
}

/**
 * DASH: [resolve] classifies the manifest and what it would download — one complete file (the download then runs as
 * the progressive file it is), or a video track and an optional separate audio track (single files or segments),
 * downloaded one after the other and merged. Live and protected manifests are refused with their own codes.
 */
internal fun interface DashDownloads {
  suspend fun resolve(url: String, context: RequestContext, choice: VariantChoice?): DashResolution

  companion object {
    /** A host without DASH support: every DASH source is refused as unsupported, never half-downloaded. */
    val UNSUPPORTED = DashDownloads { _, _, _ ->
      DashResolution.Refused(ProbeResult.Failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "DASH is not available"))
    }
  }
}

/** A split source (separate video and audio files): both classified for their role and checked to belong together. */
internal fun interface SplitDownloads {
  suspend fun resolve(videoUrl: String, audioUrl: String, context: RequestContext): SplitResolution

  companion object {
    val UNSUPPORTED = SplitDownloads { _, _, _ ->
      SplitResolution.Refused(ProbeResult.Failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "Merging tracks is not available"))
    }
  }
}

/**
 * Turns the downloaded track files into the one file the library keeps: keep, remux, merge or transcode, then
 * re-read it (see [MediaProcessor]). [onProgress] reports the stage and its fraction.
 */
internal fun interface MediaProcessing {
  suspend fun process(
    input: ProcessingInput,
    workDir: File,
    onProgress: (ProcessingStage, Double?) -> Unit,
  ): ProcessingResult

  companion object {
    /**
     * No processing layer (unit tests of the engine's other steps): one downloaded file is kept exactly as it is, and
     * separately downloaded tracks cannot be merged.
     */
    val PASSTHROUGH = MediaProcessing { input, _, _ ->
      when (input) {
        is ProcessingInput.Single ->
          ProcessingResult.Done(input.track.file, MediaProcessor.keptContainer(input.track.container), ProcessingOperation.KEEP)
        is ProcessingInput.Split -> ProcessingResult.Failed(DownloadErrorCode.MUX_FAILED, "merging is not available")
        is ProcessingInput.Sound -> ProcessingResult.Failed(DownloadErrorCode.MUX_FAILED, "taking the sound out is not available")
      }
    }
  }
}

internal class RealMediaProcessing(private val processor: MediaProcessor) : MediaProcessing {
  override suspend fun process(input: ProcessingInput, workDir: File, onProgress: (ProcessingStage, Double?) -> Unit): ProcessingResult =
    processor.process(input, workDir, onProgress)
}

internal class RealSplitDownloads(private val probe: Probe) : SplitDownloads {
  override suspend fun resolve(videoUrl: String, audioUrl: String, context: RequestContext): SplitResolution =
    probe.resolveSplit(videoUrl, audioUrl, context)
}

internal fun interface MediaInspector {
  fun inspect(file: File): MediaMetadata
}

/** Writes the library thumbnail for a finished file; null when the file has no decodable frame. */
internal fun interface ThumbnailMaker {
  fun create(id: String, file: File, metadata: MediaMetadata): File?
}

internal fun interface LibraryWriter {
  /** Inserts a completed item; returns false when an item with that id already exists (idempotent completion). */
  suspend fun insertCompleted(item: LibraryItem): Boolean
}

/** Videos the user already has, so the same video is never downloaded twice (library/SavedVideoIndex). */
internal interface SavedVideos {
  /** A library item with its file, or a VidoraX gallery copy that still exists, for this source identity. */
  suspend fun findByIdentity(identityKey: String): SavedCopy?

  /** A library item (other than [excludeId]) or a VidoraX gallery copy with exactly the bytes of [file]. */
  suspend fun findByContent(file: File, excludeId: String, audioOnly: Boolean): SavedCopy?

  /** Items saved before identities existed get the identity of their recorded source. */
  suspend fun backfillIdentities()

  companion object {
    /** Nothing is ever known as saved: every download is new (tests that are not about duplicates). */
    val NONE = object : SavedVideos {
      override suspend fun findByIdentity(identityKey: String): SavedCopy? = null
      override suspend fun findByContent(file: File, excludeId: String, audioOnly: Boolean): SavedCopy? = null
      override suspend fun backfillIdentities() = Unit
    }
  }
}

/** The device-gallery copy of a completed download. Never throws: a failed copy never touches the download. */
internal interface GalleryPublisher {
  /** Copies the completed library item [id] into the gallery and records the copy on it. */
  suspend fun publish(id: String)

  /** After a restart: finishes the copies a process death interrupted. */
  suspend fun resumePending()

  companion object {
    val NONE = object : GalleryPublisher {
      override suspend fun publish(id: String) = Unit
      override suspend fun resumePending() = Unit
    }
  }
}

// --- production adapters over the tested progressive foundation ---

internal class RealProber(private val probe: Probe) : Prober {
  override suspend fun probe(request: ProbeRequest): ProbeResult = probe.probe(request)

  override suspend fun probeLive(request: ProbeRequest): ProbeResult = probe.probeLive(request)
}

internal class RealTransfers(
  private val transfer: ProgressiveTransfer,
  /** #304: an `ftp://`/`ftps://` file goes over FTP, one connection; everything else over HTTP. */
  private val ftp: FtpTransfer = FtpTransfer(),
) : Transfers {
  override suspend fun transfer(
    spec: TransferSpec,
    onProgress: (Long, Long?) -> Unit,
  ): TransferOutcome.Completed =
    if (com.vidorax.media.net.FtpUrl.isFtp(spec.url)) ftp.transfer(spec, onProgress) else transfer.transfer(spec, onProgress)

  override fun finalizeToFile(partFile: File, destFile: File) = transfer.finalizeToFile(partFile, destFile)
}

internal object RealVerification : Verification {
  override fun verify(file: File, expectation: VerifyExpectation): VerifyResult = Verifier.verify(file, expectation)
}

internal class RealHlsDownloads(
  private val planner: HlsPlanner,
  private val hls: HlsTransfer,
  /** F6: live DASH streams are planned and windowed here; null records live HLS only. */
  private val dash: DashPlanner? = null,
) : HlsDownloads {
  override suspend fun plan(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult =
    planner.plan(url, context, choice)

  override suspend fun transfer(spec: HlsTransferSpec, onProgress: (Long, Long?) -> Unit): HlsTransferOutcome =
    hls.transfer(spec, onProgress)

  override suspend fun audioOnlyContainer(plan: HlsPlan, context: RequestContext): Container? =
    planner.audioOnlyContainer(plan, context)

  override suspend fun planLive(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult =
    LivePlans.plan(planner, dash, url, context, choice)

  override suspend fun record(
    plan: HlsPlan,
    context: RequestContext,
    spec: LiveRecordSpec,
    throttle: Throttle,
    control: LiveRecordControl,
    onProgress: (Long, Long) -> Unit,
  ): LiveRecordOutcome {
    val audioPlan = plan.audio
    val audioSpec = spec.audio
    if (audioPlan == null || audioSpec == null) {
      return recordTrack(plan, { it }, plan, context, spec.copy(audio = null), throttle, control, onProgress)
    }
    // The sound is its own live playlist: both are recorded at once and end together — whichever stops first (Stop,
    // its end, the maximum length, a stall, low storage) stops the other within a moment — then merged when finalized.
    val shared = SharedLiveStop(control)
    val videoBytes = AtomicLong(0)
    val audioBytes = AtomicLong(0)
    val videoUs = AtomicLong(0)
    val report = { onProgress(videoBytes.get() + audioBytes.get(), videoUs.get()) }
    return coroutineScope {
      val video = async {
        recordTrack(plan, { it }, plan, context, spec.copy(audio = null), throttle, shared) { bytes, us ->
          videoBytes.set(bytes)
          videoUs.set(us)
          report()
        }.also { shared.ended(it.reason) }
      }
      val audio = async {
        recordTrack(audioPlan, { it.audio }, plan, context, audioSpec.copy(audio = null, audioOnly = true), throttle, shared) { bytes, _ ->
          audioBytes.set(bytes)
          report()
        }.also { shared.ended(it.reason) }
      }
      val videoOutcome = video.await()
      val audioOutcome = audio.await()
      videoOutcome.copy(reason = shared.firstReason ?: videoOutcome.reason, audio = audioOutcome)
    }
  }

  /**
   * Records one live media playlist ([track]: the video, or the separate audio rendition) into [spec]'s `.part`.
   * [pick] finds the same track in a fresh plan of [whole] when the signed playlist link expires.
   */
  private suspend fun recordTrack(
    track: HlsPlan,
    pick: (HlsPlan) -> HlsPlan?,
    whole: HlsPlan,
    context: RequestContext,
    spec: LiveRecordSpec,
    throttle: Throttle,
    control: LiveRecordControl,
    onProgress: (Long, Long) -> Unit,
  ): LiveRecordOutcome {
    var playlistUrl = track.mediaPlaylistUrl
    // Segments without a token of their own get the playlist's: after a re-plan, the fresh playlist's.
    var io = hls.liveIo(playlistUrl, context, throttle)
    var replanned = false
    // A live DASH track's window is worked out from its manifest each time, numbered the same way on every reload.
    val dashTrack = track.dashLive
    val numbering = DashLiveNumbering()
    val host = object : LiveRecordHost {
      override suspend fun window(): LiveWindow = if (dashTrack != null) {
        checkNotNull(dash) { "live DASH without a DASH planner" }.liveWindow(dashTrack, context, numbering)
      } else try {
        planner.liveWindow(playlistUrl, context)
      } catch (e: MediaHttpException) {
        // A signed playlist link that expired during a long recording: ask the source for a fresh one, once — the
        // same variant (and the same audio rendition), never another quality.
        if (e.statusCode !in setOf(401, 403) || replanned) throw e
        replanned = true
        val same = whole.selected?.let { VariantChoice(videoId = it.id, audioId = whole.audioInfo?.id, maxHeight = null) }
        val fresh = (planner.planLive(whole.sourceUrl, context, same) as? HlsPlanResult.Ready)?.plan?.let(pick) ?: throw e
        playlistUrl = fresh.mediaPlaylistUrl
        io = hls.liveIo(playlistUrl, context, throttle)
        planner.liveWindow(playlistUrl, context)
      }

      override fun now(): Long = control.now()

      override fun freeBytes(): Long = control.freeBytes()

      override val stopRequested: Boolean get() = control.stopRequested

      override suspend fun pause(ms: Long): Boolean = control.pause(ms)
    }
    val current = object : LiveSegmentIo {
      override suspend fun append(raf: RandomAccessFile, writeAt: Long, ref: HlsSegmentRef, onBytes: (Long) -> Unit): Long =
        io.append(raf, writeAt, ref, onBytes)

      override suspend fun fetch(ref: HlsSegmentRef, file: File): File = io.fetch(ref, file)

      override suspend fun appendFetched(raf: RandomAccessFile, writeAt: Long, file: File, url: String, onBytes: (Long) -> Unit): Long =
        io.appendFetched(raf, writeAt, file, url, onBytes)
    }
    return LiveHlsRecorder(current).record(spec, host, onProgress)
  }
}

/** F6: what the engine gives a recording — its clock, the free space, and the Stop button. */
internal interface LiveRecordControl {
  fun now(): Long

  fun freeBytes(): Long

  val stopRequested: Boolean

  /** Waits [ms] or until Stop; true when stopped. */
  suspend fun pause(ms: Long): Boolean
}

/**
 * F6: the control two tracks of one recording (a video and its separate audio rendition) share: Stop for both, and
 * once either track has stopped (Stop, maximum length, low storage, a stall, a format change), a stop for the other,
 * so they cover the same stretch of the stream. When the stream itself ended, the other track still records up to its
 * own playlist's end (its last segment is the stream's too), for at most [ENDED_GRACE_MS].
 * [firstReason] is why the first one ended (the recording's reason).
 */
internal class SharedLiveStop(private val control: LiveRecordControl) : LiveRecordControl {
  private class First(val reason: LiveStopReason, val atMs: Long)

  private val first = AtomicReference<First?>(null)

  val firstReason: LiveStopReason? get() = first.get()?.reason

  fun ended(reason: LiveStopReason) {
    first.compareAndSet(null, First(reason, control.now()))
  }

  override fun now(): Long = control.now()

  override fun freeBytes(): Long = control.freeBytes()

  override val stopRequested: Boolean
    get() {
      if (control.stopRequested) return true
      val ended = first.get() ?: return false
      return ended.reason != LiveStopReason.ENDED || control.now() - ended.atMs >= ENDED_GRACE_MS
    }

  override suspend fun pause(ms: Long): Boolean {
    // In slices, so the other track ending is noticed within one of them.
    var left = ms.coerceAtLeast(0)
    while (true) {
      if (stopRequested) return true
      if (left <= 0) return false
      val step = minOf(left, PAUSE_SLICE_MS)
      if (control.pause(step)) return true
      left -= step
    }
  }

  internal companion object {
    const val PAUSE_SLICE_MS = 250L

    /** How long the other track may still record after one track saw the stream end (its playlist's next reload). */
    const val ENDED_GRACE_MS = 30_000L
  }
}

internal class RealDashDownloads(private val probe: Probe) : DashDownloads {
  override suspend fun resolve(url: String, context: RequestContext, choice: VariantChoice?): DashResolution =
    probe.resolveDash(url, context, choice)
}

internal class RealMediaInspector(private val mediaInfo: MediaInfo) : MediaInspector {
  override fun inspect(file: File): MediaMetadata = withProgramStreamFacts(file, mediaInfo.read(file))
}

/**
 * F4: Android's reader says little about MPEG program streams (no length; for MPEG-1 system streams not even the
 * video). What it leaves out is filled from the stream's own bytes ([MpegProgramStream.inspect]); what it says wins.
 */
internal fun withProgramStreamFacts(file: File, metadata: MediaMetadata): MediaMetadata {
  if (metadata.durationMs != null && metadata.width != null && metadata.hasVideo) return metadata
  val ps = com.vidorax.media.plan.MpegProgramStream.inspect(file) ?: return metadata
  return metadata.copy(
    durationMs = metadata.durationMs ?: ps.durationMs,
    width = metadata.width ?: ps.width,
    height = metadata.height ?: ps.height,
    hasVideo = metadata.hasVideo || ps.hasVideo,
    videoCodec = metadata.videoCodec ?: ps.videoCodec,
  )
}

internal class RealThumbnails(private val thumbnails: com.vidorax.media.library.Thumbnails) : ThumbnailMaker {
  override fun create(id: String, file: File, metadata: MediaMetadata): File? = thumbnails.create(id, file, metadata)
}

internal class RealSavedVideos(private val index: SavedVideoIndex) : SavedVideos {
  override suspend fun findByIdentity(identityKey: String): SavedCopy? = index.findByIdentity(identityKey)

  override suspend fun findByContent(file: File, excludeId: String, audioOnly: Boolean): SavedCopy? =
    index.findByContent(file, excludeId, audioOnly)

  override suspend fun backfillIdentities() =
    index.backfillIdentities { sourceUrl, pageUrl -> DownloadIdentity.of(sourceUrl, variant = null, pageUrl = pageUrl) }
}

internal class RealGalleryPublisher(private val gallery: GalleryExport) : GalleryPublisher {
  override suspend fun publish(id: String) = gallery.publishCompleted(id)

  override suspend fun resumePending() = gallery.resumePending()
}

internal class RealLibraryWriter(private val library: LibraryStore) : LibraryWriter {
  override suspend fun insertCompleted(item: LibraryItem): Boolean =
    try {
      library.insert(item)
      true
    } catch (e: InvalidStateException) {
      // Already present: a duplicate/stale completion callback. The verified file is in the library already.
      false
    }
}

/**
 * What the engine needs to know about connectivity, so "wait for the network" and Wi-Fi-only are decisions the
 * engine makes rather than errors the user has to recover from by hand.
 */
/**
 * #446: a client on mobile data beside Wi-Fi (net/MultiNetwork), for "use Wi-Fi and mobile data together". [acquire]
 * holds the mobile network until the lease is released; null when there is none to add (no mobile data, refused).
 */
internal fun interface SecondNetwork {
  suspend fun acquire(): SecondNetworkLease?

  companion object {
    val NONE = SecondNetwork { null }
  }
}

internal class SecondNetworkLease(val client: com.vidorax.media.net.HttpClient, private val onRelease: () -> Unit) {
  private val released = java.util.concurrent.atomic.AtomicBoolean(false)

  fun release() {
    if (released.compareAndSet(false, true)) onRelease()
  }
}

internal interface NetworkGate {
  /** True when a transfer may run right now under [wifiOnly]. */
  fun isUsable(wifiOnly: Boolean): Boolean

  /** Suspends until [isUsable] holds; returns immediately when it already does. */
  suspend fun awaitUsable(wifiOnly: Boolean)

  /**
   * Suspends until [isUsable] stops holding. This is what turns Wi-Fi-only into a promise: a transfer already
   * running when the phone falls back to mobile data is stopped, not left spending the user's data.
   */
  suspend fun awaitUnusable(wifiOnly: Boolean)

  /**
   * False when the network Android reports has no working internet behind it — it failed Android's own check (a
   * captive portal, a DNS that answers nothing). Hosts without that information say true.
   */
  fun hasWorkingInternet(): Boolean = true

  /** Suspends until [hasWorkingInternet] holds; returns at once when it already does. */
  suspend fun awaitWorkingInternet() = Unit

  companion object {
    /** No connectivity information (unit tests, and any host that does not provide one): never blocks. */
    val ALWAYS_USABLE = object : NetworkGate {
      override fun isUsable(wifiOnly: Boolean) = true

      override suspend fun awaitUsable(wifiOnly: Boolean) = Unit

      override suspend fun awaitUnusable(wifiOnly: Boolean) = kotlinx.coroutines.awaitCancellation()
    }
  }
}

/** F3: battery level, charging and roaming as the download rules need them. */
internal interface DeviceConditions {
  fun current(): DeviceSnapshot

  /** The latest snapshot, emitted again whenever battery, charging or roaming change. */
  val changes: kotlinx.coroutines.flow.Flow<DeviceSnapshot>

  companion object {
    /** No device information (unit tests, a host without sensors): never holds a download. */
    val UNKNOWN = object : DeviceConditions {
      override fun current() = DeviceSnapshot.UNKNOWN

      override val changes: kotlinx.coroutines.flow.Flow<DeviceSnapshot> = kotlinx.coroutines.flow.emptyFlow()
    }
  }
}

/** Free bytes on the volume that holds the work and library folders. */
internal fun interface FreeSpace {
  fun bytes(): Long
}
