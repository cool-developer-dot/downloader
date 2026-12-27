package com.vidorax.media.plan

import com.vidorax.media.model.Container
import com.vidorax.media.model.isAudio
import com.vidorax.media.model.ProbeAudioTrack
import com.vidorax.media.model.ProbeVariant
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SourceKind
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.BasicChallenge
import com.vidorax.media.net.FtpUrl
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.MediaNetworkException
import com.vidorax.media.net.MediaRefusedException
import com.vidorax.media.net.MediaRequest
import com.vidorax.media.safety.ContentSniff
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** A DASH manifest resolved to what a download would fetch. */
internal sealed interface DashResolution {
  /** One complete file that already is the whole video, with that file's own classification. */
  data class Ready(val plan: DashPlan, val media: ProbeResult.Success) : DashResolution

  /**
   * Segments and/or a separate audio track: downloaded track by track and merged. [video]/[audio] are the files'
   * own classifications when the track is one file (null for a segment track, whose init section was checked).
   */
  data class Tracks(val plan: DashPlan, val video: TrackProbe?, val audio: TrackProbe?) : DashResolution

  data class Refused(val failure: ProbeResult.Failure) : DashResolution
}

/** Which half of a split stream a file is expected to be. */
internal enum class TrackRole { VIDEO, AUDIO }

/** One track file classified for its role: where it is, how big, and what its first bytes show. */
internal data class TrackProbe(
  val finalUrl: String,
  val sizeBytes: Long?,
  val resumable: Boolean,
  /** The file's container as downloaded (an audio file may be M4A, WebM, ADTS or MP3). */
  val container: com.vidorax.media.process.TrackContainer,
  val summary: TrackSummary,
)

/** A video file and an audio file checked to be the two tracks of one video. */
internal sealed interface SplitResolution {
  data class Ready(val video: TrackProbe, val audio: TrackProbe) : SplitResolution

  data class Refused(val failure: ProbeResult.Failure) : SplitResolution
}

/**
 * The one classifier every source goes through: a bounded, allowlist decision that ends in exactly one of
 * DOWNLOADABLE (a [ProbeResult.Success]), PROTECTED (`DRM_PROTECTED`), UNSUPPORTED (`UNSUPPORTED_FORMAT`,
 * `LIVE_UNSUPPORTED`, `NOT_MEDIA`, `POLICY_BLOCKED`) or a transient failure (`NETWORK`, `HTTP_403`, `HTTP_ERROR`).
 *
 * Progressive sources are classified from the first [PROBE_BYTES] (headers and magic bytes, never the extension
 * alone — extensionless CDN URLs are the norm). HLS and DASH — requested as such, or discovered because the bytes
 * are a playlist or a manifest — go to [HlsPlanner] and [DashPlanner]. A DASH verdict is only DOWNLOADABLE when the
 * representation it would download is itself classified here as a complete progressive video file.
 */
internal class Probe(
  private val http: HttpClient,
  private val hls: HlsPlanner = HlsPlanner(http),
  private val dash: DashPlanner = DashPlanner(http),
  /** #304: `ftp://` / `ftps://` files, classified from the same first bytes. */
  private val ftp: FtpProbe = FtpProbe(),
) {
  suspend fun probe(request: ProbeRequest): ProbeResult =
    withContext(Dispatchers.IO) { withAuthChallenge(probeBlocking(request, request.variant), request) }

  /** F6: a live HLS or DASH stream as a recording would plan it, its first bytes confirmed to be a video. */
  suspend fun probeLive(request: ProbeRequest): ProbeResult =
    when (val result = LivePlans.plan(hls, dash, request.url, request.request, request.variant, dashHint = request.kind == SourceKind.DASH)) {
      is HlsPlanResult.Ready -> hls.confirmMedia(result.plan, request.request) ?: HlsPlanner.toProbeResult(result.plan)
      is HlsPlanResult.Refused -> result.failure
    }

  /** The file a DASH download would fetch, for the engine; [probe] reports the same verdict for the manifest. */
  suspend fun resolveDash(url: String, context: RequestContext, choice: VariantChoice?): DashResolution =
    withContext(Dispatchers.IO) { resolveDashBlocking(url, context, choice) }

  /** The two files of a split download, each classified for its role and checked to belong together. */
  suspend fun resolveSplit(videoUrl: String, audioUrl: String, context: RequestContext): SplitResolution =
    withContext(Dispatchers.IO) { resolveSplitBlocking(videoUrl, audioUrl, context) }

  private suspend fun probeBlocking(request: ProbeRequest, choice: VariantChoice?): ProbeResult {
    // An inline manifest cannot be downloaded later: a download is always re-resolved from a URL.
    if (request.manifestText != null) {
      return failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "Inline DASH manifests are not supported")
    }
    if (isPolicyBlockedHost(request.url)) {
      return failure(ProbeFailure.POLICY_BLOCKED, null, "This source is not supported")
    }
    // #304: an FTP link is one file whatever the request called it (a download re-probes with no kind).
    if (request.kind == SourceKind.FTP || FtpUrl.isFtp(request.url)) {
      if (request.kind != null && request.kind != SourceKind.FTP) {
        return failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "FTP links are single files")
      }
      return ftp.probe(request.url, request.request)
    }
    return when (request.kind) {
      SourceKind.HLS -> planHls(request.url, request.request, choice)
      SourceKind.DASH -> planDash(request.url, request.request, choice)
      SourceKind.SPLIT -> {
        val audioUrl = request.audioUrl ?: return failure(ProbeFailure.AUDIO_TRACK_MISSING, null, "No audio file for this video")
        when (val split = resolveSplitBlocking(request.url, audioUrl, request.request)) {
          is SplitResolution.Ready -> splitResult(split)
          is SplitResolution.Refused -> split.failure
        }
      }
      else -> when (val file = probeFile(request.url, request.request)) {
        is FileProbe.Classified -> file.result
        // The bytes are a playlist or a manifest (an extensionless or mislabelled URL): classify the stream it is.
        FileProbe.HlsPlaylist -> planHls(request.url, request.request, choice)
        FileProbe.DashManifest -> planDash(request.url, request.request, choice)
      }
    }
  }

  private sealed interface FileProbe {
    data class Classified(val result: ProbeResult) : FileProbe

    data object HlsPlaylist : FileProbe

    data object DashManifest : FileProbe
  }

  /** What the first read of a file showed, kept past closing that response. */
  private class FirstRead(
    val status: Int,
    val finalUrl: String,
    val contentType: String?,
    val totalSize: Long?,
    val resumable: Boolean,
    val prefix: ByteArray,
    val redirects: Int,
  )

  /** The first [PROBE_BYTES] of [url] with what the response said about the whole file, or why there are none. */
  private fun readFirst(url: String, context: RequestContext): Any {
    val response = try {
      http.execute(MediaRequest(url = url, context = context, rangeStart = 0L))
    } catch (e: MediaRefusedException) {
      return failure(e.reason, null, "This source is not supported")
    } catch (e: MediaNetworkException) {
      // Transport failure: transient, not a verdict on the media.
      return failure(ProbeFailure.NETWORK, null, "Could not reach the server")
    }
    // The first response is a `bytes=0-` stream: it is closed once its prefix is read, before any further request.
    return response.use {
      when (val status = it.status) {
        // #299: a 401 says whether the server asks for Basic sign-in (realm and origin only, never a secret).
        401 -> return failure(ProbeFailure.HTTP_403, status, "Access denied")
          .copy(authChallenge = BasicChallenge.of(it))
        403 -> return failure(ProbeFailure.HTTP_403, status, "Access denied")
        404, 410 -> return failure(ProbeFailure.HTTP_404, status, "Not found")
        in 200..299 -> Unit
        else -> return failure(ProbeFailure.HTTP_ERROR, status, "Server error")
      }
      // A 206 must start where we asked; mid-file bytes would be classified as something they are not.
      val range = it.contentRange
      if (it.status == 206 && range != null && range.start != 0L) {
        return failure(ProbeFailure.HTTP_ERROR, it.status, "Server returned the wrong byte range")
      }
      val prefix = try {
        it.readPrefix(PROBE_BYTES)
      } catch (e: java.io.IOException) {
        return failure(ProbeFailure.NETWORK, null, "Could not read from the server")
      }
      FirstRead(
        status = it.status,
        finalUrl = it.finalUrl,
        contentType = it.contentType,
        // Content-Range carries the true total on a 206; a 200 gives the full length in Content-Length.
        totalSize = range?.total ?: if (it.status == 200) it.contentLength else null,
        resumable = it.supportsRanges,
        prefix = prefix,
        redirects = it.redirects,
      )
    }
  }

  /** Classifies one file from its first bytes; a playlist or manifest is reported as such, never as a file. */
  private fun probeFile(url: String, context: RequestContext): FileProbe {
    val first = when (val read = readFirst(SmoothStreaming.manifestUrl(url), context)) {
      is ProbeResult.Failure -> return FileProbe.Classified(read)
      else -> read as FirstRead
    }
    val prefix = first.prefix

    if (MediaSniffer.isHlsPlaylist(prefix)) return FileProbe.HlsPlaylist
    if (MediaSniffer.isDashManifest(prefix) || MediaSniffer.isSmoothManifest(prefix)) return FileProbe.DashManifest
    val verdict = MediaSniffer.sniff(prefix, first.contentType, first.finalUrl, first.totalSize)
    // Pages that split a stream into separate audio and video files expose the audio file on its own. After
    // the sniff, so an encrypted one is still reported as protected.
    if (verdict is SniffResult.Supported && !verdict.container.isAudio && MediaSniffer.isAudioOnly(prefix)) {
      return FileProbe.Classified(failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "Audio only: the file has no video track"))
    }
    // MPEG-TS and FLV are also how live channels are sent (IPTV `.ts`, HTTP-FLV): a response with no length is a stream
    // that never ends — unless an FLV's own metadata states a length, or a TS's clock starts near zero as a file's does
    // (some CDNs send files chunked, with no length). Live recording covers HLS only.
    if (verdict is SniffResult.Supported && first.totalSize == null && (
        (verdict.container == Container.TS &&
          (MediaSniffer.transportStreamFirstPtsSeconds(prefix) ?: Double.MAX_VALUE) > FILE_TS_START_MAX_SECONDS) ||
          (verdict.container == Container.FLV && (MediaSniffer.flvMetadataDurationSeconds(prefix) ?: 0.0) <= 0.0)
        )
    ) {
      return FileProbe.Classified(failure(ProbeFailure.LIVE_UNSUPPORTED, null, "Live stream: the server gives no length"))
    }
    if (verdict is SniffResult.Supported && (verdict.container == Container.MP4 || verdict.container == Container.MOV)) {
      trailingMoovVerdict(first.finalUrl, context, prefix, first.totalSize, first.status)?.let { refusal ->
        return FileProbe.Classified(failure(refusal.reason, null, refusal.detail))
      }
    }
    return FileProbe.Classified(
      when (verdict) {
        is SniffResult.Supported -> ProbeResult.Success(
          kind = SourceKind.PROGRESSIVE,
          finalUrl = first.finalUrl,
          contentType = first.contentType,
          container = verdict.container,
          sizeBytes = first.totalSize,
          resumable = first.resumable,
          variants = emptyList(),
          audioTracks = emptyList(),
          durationMs = null,
          redirects = first.redirects,
        )
        // P8 #461: a "video" whose bytes are a program or an archive is not media at all, and says what it is.
        is SniffResult.Unsupported -> ContentSniff.kindOf(prefix)
          ?.let { kind -> failure(ProbeFailure.NOT_MEDIA, null, "Not a video: ${kind.wire}").copy(disguisedAs = kind.wire) }
          ?: failure(verdict.reason, null, verdict.detail)
      },
    )
  }

  /**
   * An MP4/MOV saved without "fast start" keeps its track list after the media data, out of the first read. One
   * bounded range read of the boxes that follow classifies it too: an encrypted file is refused before any of it is
   * downloaded or offered, and the audio half of a split stream is not taken for a video. Only a server that honours
   * ranges is asked; a read that fails, or answers other bytes, proves nothing (the Verifier still checks the file).
   */
  private fun trailingMoovVerdict(
    url: String,
    context: RequestContext,
    prefix: ByteArray,
    totalSize: Long?,
    firstStatus: Int,
  ): SniffResult.Unsupported? {
    if (firstStatus != 206 || totalSize == null) return null
    val offset = MediaSniffer.trailingBoxesOffset(prefix) ?: return null
    if (offset >= totalSize) return null
    val end = minOf(totalSize, offset + TAIL_PROBE_BYTES) - 1
    val response = try {
      http.execute(MediaRequest(url = url, context = context, rangeStart = offset, rangeEnd = end))
    } catch (e: MediaRefusedException) {
      return null
    } catch (e: MediaNetworkException) {
      return null
    }
    return response.use {
      val range = it.contentRange
      if (it.status != 206 || range == null || range.start != offset) return@use null
      val tail = try {
        it.readPrefix(TAIL_PROBE_BYTES.toInt())
      } catch (e: java.io.IOException) {
        return@use null
      }
      MediaSniffer.trailingMoovVerdict(tail)
    }
  }

  private suspend fun planHls(url: String, context: RequestContext, choice: VariantChoice?): ProbeResult =
    when (val result = hls.plan(url, context, choice)) {
      // Before anything is enqueued, the bytes must agree that this playlist is a video (not subtitles or audio).
      is HlsPlanResult.Ready -> hls.audioOnlyContainer(result.plan, context)?.let { HlsPlanner.toProbeResult(result.plan).copy(container = it) }
        ?: hls.confirmMedia(result.plan, context) ?: HlsPlanner.toProbeResult(result.plan)
      is HlsPlanResult.Refused -> result.failure
    }

  private suspend fun planDash(url: String, context: RequestContext, choice: VariantChoice?): ProbeResult =
    when (val resolved = resolveDashBlocking(url, context, choice)) {
      is DashResolution.Ready -> DashPlanner.toProbeResult(resolved.plan, resolved.media)
      is DashResolution.Tracks -> DashPlanner.toProbeResult(resolved.plan, null)
      is DashResolution.Refused -> resolved.failure
    }

  /**
   * The manifest decides which representations; their own bytes decide whether the engine can finish them. One
   * complete muxed file is tested like any progressive source; a track file for its role (a video file must have a
   * picture, an audio file sound, neither encrypted); a segment track by its init section (or first segment).
   */
  private suspend fun resolveDashBlocking(url: String, context: RequestContext, choice: VariantChoice?): DashResolution {
    val plan = when (val planned = dash.plan(url, context, choice)) {
      is DashPlanResult.Ready -> planned.plan
      is DashPlanResult.Refused -> return DashResolution.Refused(planned.failure)
    }
    plan.mediaUrl?.let { single ->
      return when (val file = probeFile(single, context)) {
        is FileProbe.Classified -> when (val result = file.result) {
          // The manifest names a video: a representation whose bytes are an audio file is not it.
          is ProbeResult.Success ->
            if (result.container.isAudio && plan.audioOnly) DashResolution.Ready(plan, result)
            else if (result.container.isAudio) DashResolution.Refused(failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "Audio only: the representation has no video track"))
            else DashResolution.Ready(plan, result)
          is ProbeResult.Failure -> soundTrack(plan, context, result) ?: DashResolution.Refused(result)
        }
        FileProbe.HlsPlaylist, FileProbe.DashManifest ->
          DashResolution.Refused(failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "DASH representation is not a media file"))
      }
    }
    val video = when (val checked = checkDashTrack(plan.video, if (plan.audioOnly) TrackRole.AUDIO else TrackRole.VIDEO, context)) {
      is ProbeResult.Failure -> return DashResolution.Refused(checked)
      else -> checked as TrackProbe?
    }
    val audio = plan.audioTrack?.let { track ->
      when (val checked = checkDashTrack(track, TrackRole.AUDIO, context)) {
        is ProbeResult.Failure -> return DashResolution.Refused(checked)
        else -> checked as TrackProbe?
      }
    }
    return DashResolution.Tracks(plan, video, audio)
  }

  /**
   * A sound-only stream's file under a general MP4 brand (`mp42`, `iso6`): on its own it is refused as "audio only",
   * for only Apple's brand makes a song of an MP4; here the manifest already says it is one. Null when it is not.
   */
  private suspend fun soundTrack(plan: DashPlan, context: RequestContext, refusal: ProbeResult.Failure): DashResolution? {
    if (!plan.audioOnly || refusal.reason != ProbeFailure.UNSUPPORTED_FORMAT) return null
    val track = checkDashTrack(plan.video, TrackRole.AUDIO, context) as? TrackProbe ?: return null
    val isSound = track.container == com.vidorax.media.process.TrackContainer.MP4 && track.summary.hasVideo == false
    return if (isSound) DashResolution.Tracks(plan, track, null) else null
  }

  /** A [TrackProbe] for a single-file track, null for a segment track whose bytes agree, or a [ProbeResult.Failure]. */
  private suspend fun checkDashTrack(track: DashTrack, role: TrackRole, context: RequestContext): Any? =
    when (val source = track.source) {
      is DashTrackSource.File -> probeTrackBlocking(source.url, context, role)
      is DashTrackSource.Segments -> hls.confirmTrack(source.plan, context, role)
    }

  /** Classifies [url] as the [role] track of a split stream: a [TrackProbe] or a [ProbeResult.Failure]. */
  private fun probeTrackBlocking(url: String, context: RequestContext, role: TrackRole): Any {
    if (isPolicyBlockedHost(url)) return failure(ProbeFailure.POLICY_BLOCKED, null, "This source is not supported")
    val first = when (val read = readFirst(url, context)) {
      is ProbeResult.Failure -> return read
      else -> read as FirstRead
    }
    val prefix = first.prefix
    if (MediaSniffer.isHlsPlaylist(prefix) || MediaSniffer.isDashManifest(prefix) || MediaSniffer.isSmoothManifest(prefix)) {
      return failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "a playlist, not a track file")
    }
    val summary = MediaSniffer.trackSummary(prefix, first.totalSize)
    if (summary.encrypted) return failure(ProbeFailure.DRM_PROTECTED, null, "encrypted (DRM) media")
    val verdict = MediaSniffer.sniff(prefix, first.contentType, first.finalUrl, first.totalSize)
    if (verdict is SniffResult.Unsupported && verdict.reason == ProbeFailure.DRM_PROTECTED) {
      return failure(ProbeFailure.DRM_PROTECTED, null, verdict.detail)
    }
    val container = com.vidorax.media.process.TrackContainers.sniff(prefix)
    when (role) {
      TrackRole.VIDEO -> {
        if (verdict !is SniffResult.Supported) return failure(ProbeFailure.VIDEO_TRACK_MISSING, null, "The video file is not a video: ${(verdict as SniffResult.Unsupported).detail}")
        if (summary.hasVideo == false || verdict.container.isAudio) return failure(ProbeFailure.VIDEO_TRACK_MISSING, null, "The video file has no video track")
      }
      TrackRole.AUDIO -> {
        // An audio file's own classification is "audio only": that is exactly what this half must be.
        if (container == com.vidorax.media.process.TrackContainer.UNKNOWN && summary.hasAudio != true) {
          return failure(ProbeFailure.AUDIO_TRACK_MISSING, null, "The audio file is not audio")
        }
        if (summary.hasAudio == false) return failure(ProbeFailure.AUDIO_TRACK_MISSING, null, "The audio file has no audio track")
      }
    }
    return TrackProbe(first.finalUrl, first.totalSize, first.resumable, container, summary)
  }

  private fun resolveSplitBlocking(videoUrl: String, audioUrl: String, context: RequestContext): SplitResolution {
    if (isPolicyBlockedHost(videoUrl) || isPolicyBlockedHost(audioUrl)) {
      return SplitResolution.Refused(failure(ProbeFailure.POLICY_BLOCKED, null, "This source is not supported"))
    }
    if (videoUrl == audioUrl) {
      return SplitResolution.Refused(failure(ProbeFailure.TRACK_MISMATCH, null, "The video and the audio are the same file"))
    }
    val video = when (val v = probeTrackBlocking(videoUrl, context, TrackRole.VIDEO)) {
      is ProbeResult.Failure -> return SplitResolution.Refused(v)
      else -> v as TrackProbe
    }
    val audio = when (val a = probeTrackBlocking(audioUrl, context, TrackRole.AUDIO)) {
      is ProbeResult.Failure -> return SplitResolution.Refused(a)
      else -> a as TrackProbe
    }
    // Never pair the tracks of two different videos: when both headers state a length, the lengths must agree.
    val vd = video.summary.durationUs
    val ad = audio.summary.durationUs
    if (vd != null && ad != null && !com.vidorax.media.process.MediaProcessor.lengthsAgree(vd, ad)) {
      return SplitResolution.Refused(
        failure(ProbeFailure.TRACK_MISMATCH, null, "The audio (${ad / 1000} ms) is not this video's (${vd / 1000} ms)"),
      )
    }
    return SplitResolution.Ready(video, audio)
  }

  private fun splitResult(split: SplitResolution.Ready): ProbeResult.Success {
    val video = split.video
    val audio = split.audio
    val size = if (video.sizeBytes != null && audio.sizeBytes != null) video.sizeBytes + audio.sizeBytes else null
    val variant = ProbeVariant(
      id = video.finalUrl,
      width = video.summary.width,
      height = video.summary.height,
      bitrate = null,
      frameRate = null,
      videoCodec = null,
      needsAudioMux = true,
      estimatedBytes = size,
      decodable = true,
    )
    return ProbeResult.Success(
      kind = SourceKind.SPLIT,
      finalUrl = video.finalUrl,
      contentType = null,
      container = Container.MP4,
      sizeBytes = size,
      resumable = video.resumable && audio.resumable,
      variants = listOf(variant),
      audioTracks = listOf(ProbeAudioTrack(id = audio.finalUrl, language = null, label = null, bitrate = null, codec = null, isDefault = true)),
      durationMs = (video.summary.durationUs ?: audio.summary.durationUs)?.let { it / 1000 },
      mergesAudio = true,
    )
  }

  private fun failure(reason: ProbeFailure, httpStatus: Int?, message: String?): ProbeResult.Failure =
    ProbeResult.Failure(reason = reason, httpStatus = httpStatus, message = message)

  /**
   * #299: a playlist or manifest refused with a 401 by the HLS/DASH planners carries no challenge of its own; one plain
   * request to the same URL reads it. Only for a stream and only after a 401 — a file's first read already looked.
   */
  private fun withAuthChallenge(result: ProbeResult, request: ProbeRequest): ProbeResult {
    if (request.kind != SourceKind.HLS && request.kind != SourceKind.DASH) return result
    if (result !is ProbeResult.Failure || result.httpStatus != 401 || result.authChallenge != null) return result
    val challenge = runCatching {
      http.execute(MediaRequest(url = request.url, context = request.request)).use { BasicChallenge.of(it) }
    }.getOrNull()
    return if (challenge != null) result.copy(authChallenge = challenge) else result
  }

  internal companion object {
    /** 64 KiB: enough for an ftyp+moov header or a manifest, small enough to stay off the heap. */
    const val PROBE_BYTES = 64 * 1024

    /**
     * A transport stream with no length whose clock starts by this time (seconds) is a file, not a live channel. Files
     * start near zero; a live channel at a random point of a 26.5-hour clock is this early about once in 1,600 tunes.
     */
    const val FILE_TS_START_MAX_SECONDS = 60.0

    /**
     * 2 MiB of the boxes after the media data: a `moov` is metadata, and its encryption boxes sit in the sample
     * descriptions near its start, so even a longer one is classified from its head.
     */
    const val TAIL_PROBE_BYTES = 2L * 1024 * 1024

    val BLOCKED_HOSTS = listOf("youtube.com", "youtu.be", "googlevideo.com")

    /** YouTube is refused by product policy, whatever its format. */
    fun isPolicyBlockedHost(url: String): Boolean {
      val host = url.toHttpUrlOrNull()?.host?.lowercase() ?: return false
      return BLOCKED_HOSTS.any { host == it || host.endsWith(".$it") }
    }
  }
}
