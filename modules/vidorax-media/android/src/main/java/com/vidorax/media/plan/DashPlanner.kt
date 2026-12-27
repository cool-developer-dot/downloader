package com.vidorax.media.plan

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.exoplayer.dash.DashSegmentIndex
import androidx.media3.exoplayer.dash.manifest.AdaptationSet
import androidx.media3.exoplayer.dash.manifest.DashManifest
import androidx.media3.exoplayer.dash.manifest.DashManifestParser
import androidx.media3.exoplayer.dash.manifest.RangedUri
import androidx.media3.exoplayer.dash.manifest.Representation
import com.vidorax.media.model.Container
import com.vidorax.media.model.ProbeAudioTrack
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.ProbeVariant
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SourceKind
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.HttpResponse
import com.vidorax.media.net.MediaHttpException
import com.vidorax.media.net.MediaNetworkException
import com.vidorax.media.net.MediaRefusedException
import com.vidorax.media.net.MediaRequest
import java.io.ByteArrayInputStream
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Headers.Companion.headersOf

/** Where one DASH track's bytes are: one complete file, or an init section followed by media segments. */
internal sealed interface DashTrackSource {
  /** A `BaseURL` (optionally with `SegmentBase` ranges inside it): the whole file is the track. */
  data class File(val url: String) : DashTrackSource

  /**
   * `SegmentTemplate`/`SegmentList`: the init section and every media segment, in order, as a segment plan the
   * segment transfer downloads into one file (the same plan type as an HLS media playlist).
   */
  data class Segments(val plan: HlsPlan) : DashTrackSource
}

/** One representation the download takes. */
internal data class DashTrack(
  val representationId: String,
  val source: DashTrackSource,
  /** Minus the representation's `presentationTimeOffset`: aligns its sample times with the period's timeline. */
  val timeOffsetUs: Long,
  /** The representation's container (`video/mp4`, `video/webm`, `audio/mp4`…). */
  val containerMimeType: String?,
  val codecs: String?,
)

/**
 * A downloadable DASH stream: the chosen video representation and, when the stream keeps its sound in a separate
 * adaptation set, the audio representation that goes with it.
 */
internal data class DashPlan(
  /** The MPD URL after redirects. */
  val manifestUrl: String,
  val video: DashTrack,
  /** The separate audio track to merge in; null when the video representation carries its own sound or none exists. */
  val audioTrack: DashTrack?,
  val selected: ProbeVariant,
  /** Every downloadable video representation, best first. */
  val variants: List<ProbeVariant>,
  /** The download's audio (its own or the separate track), for the quality sheet. */
  val audio: ProbeAudioTrack?,
  val durationMs: Long?,
  /** The manifest has no picture: [video] is then the audio track itself (the file the download saves). */
  val audioOnly: Boolean = false,
) {
  /**
   * The one complete file that already is the whole video (audio muxed in, or no audio anywhere in the manifest):
   * downloaded and classified exactly like a progressive file. Null when the download needs segments or a merge.
   */
  val mediaUrl: String?
    get() = if (audioTrack == null) (video.source as? DashTrackSource.File)?.url else null
}

internal sealed interface DashPlanResult {
  data class Ready(val plan: DashPlan) : DashPlanResult

  data class Refused(val failure: ProbeResult.Failure) : DashPlanResult
}

/** `ContentProtection` in the manifest text, namespaced or not. */
internal object DashProtection {
  private val ELEMENT = Regex("""<(?:[A-Za-z_][\w.-]*:)?ContentProtection\b""")

  fun declares(manifest: String): Boolean = ELEMENT.containsMatchIn(manifest)
}

/**
 * Plans a DASH download: VOD, unprotected, one period — any representation layout.
 *
 *     MPD URL → fetch (session context, redirects checked) → ContentProtection? → Media3 DashManifestParser
 *       → live? multi-period? → video representations (single file, or SegmentTemplate/SegmentList with a
 *         bounded segment count) → select the exact representation → its own audio, else the best audio
 *         representation of the separate audio adaptation set
 *
 * Parsing is Media3's (segment timelines, `$Number$`/`$Time$` templates, `SegmentBase` ranges); this class decides and
 * lists what to fetch. It never downloads media: single files are classified by [Probe] from their bytes, segment
 * tracks by the first bytes of their init section. Refusals: `ContentProtection`/DRM data → DRM_PROTECTED;
 * `type="dynamic"` → LIVE_UNSUPPORTED; several periods, audio only, unbounded or oversized segment lists →
 * UNSUPPORTED_FORMAT; HTTP/transport failures keep their transient classification.
 */
@OptIn(UnstableApi::class)
internal class DashPlanner(
  private val http: HttpClient,
  private val decoders: DecoderSupport = DecoderSupport.ASSUME_ALL,
) {
  suspend fun plan(url: String, context: RequestContext, choice: VariantChoice?): DashPlanResult =
    withContext(Dispatchers.IO) { planBlocking(url, context, choice) }

  private fun planBlocking(url: String, context: RequestContext, choice: VariantChoice?): DashPlanResult {
    if (Probe.isPolicyBlockedHost(url)) return refuse(ProbeFailure.POLICY_BLOCKED, "This source is not supported")
    val fetched = when (val result = fetchManifest(url, context)) {
      is Fetched.Failed -> return DashPlanResult.Refused(result.failure)
      is Fetched.Ok -> result
    }
    return classify(fetched.finalUrl, fetched.manifest, choice)
  }

  // --- classification ---

  private fun classify(manifestUrl: String, manifest: DashManifest, choice: VariantChoice?): DashPlanResult {
    if (manifest.dynamic) return refuse(ProbeFailure.LIVE_UNSUPPORTED, "live DASH stream")
    if (manifest.periodCount == 0) return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "DASH manifest has no periods")
    val periods = manifest.periodCount

    val sets = manifest.getPeriod(0).adaptationSets
    // The text scan normally refuses first; parsed DRM data is protection too (in any period).
    if ((0 until periods).any { p -> manifest.getPeriod(p).adaptationSets.any { set -> set.representations.any { it.format.drmInitData != null } } }) {
      return refuse(ProbeFailure.DRM_PROTECTED, "DRM-protected DASH")
    }
    val audioSets = sets.filter { it.type == C.TRACK_TYPE_AUDIO }
    val videoSets = sets.filter { it.type == C.TRACK_TYPE_VIDEO }
    if (videoSets.isEmpty() && audioSets.isEmpty()) return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "DASH manifest has no video")

    val periodDurationUs = manifest.getPeriodDurationUs(0).takeIf { it != C.TIME_UNSET && it > 0 }
    // Several periods are one stream when each of them continues the last: the length of all of them is the length.
    val totalUs = if (periods == 1) periodDurationUs else periodLengthsUs(manifest)?.sum()
    if (videoSets.isEmpty()) {
      return planAudioOnly(manifestUrl, manifest, audioSets, choice, periodDurationUs, totalUs)
    }
    // With several periods only a representation that every period lists (same id, same codecs) can be followed.
    val followed = { type: Int, rep: Representation -> periods == 1 || followsThroughPeriods(manifest, type, rep) }
    // A trick-mode set (dashif trickmode property; Media3 flags it trick-play) holds only keyframes for fast seeking:
    // never a quality to download.
    val candidates = videoSets.flatMapIndexed { setIndex, set ->
      set.representations.mapIndexedNotNull { repIndex, rep ->
        if (rep.format.roleFlags and C.ROLE_FLAG_TRICK_PLAY != 0) return@mapIndexedNotNull null
        if (!followed(C.TRACK_TYPE_VIDEO, rep)) return@mapIndexedNotNull null
        Candidate(rep.format.id ?: "rep-$setIndex-$repIndex", rep, trackSource(manifestUrl, rep, periodDurationUs, "video")).also {
          it.decodable = decoders.canDecode(it.format.codecs, it.width, it.height)
        }
      }
    }
    if (candidates.isEmpty() && periods > 1) {
      return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "the periods do not share a video representation (different ids or codecs)")
    }
    if (candidates.isEmpty()) return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "DASH manifest lists no video representations")

    // The quality the user picked is downloaded exactly, or refused with the reason — never swapped for another.
    choice?.videoId?.let { wanted ->
      val match = candidates.firstOrNull { it.id == wanted }
      if (match != null && !match.eligible) return refuse(ProbeFailure.UNSUPPORTED_FORMAT, whyNotEligible(listOf(match)))
    }
    val selected = select(candidates, choice)
      ?: return refuse(ProbeFailure.UNSUPPORTED_FORMAT, whyNotEligible(candidates))
    val videoSource = selected.source ?: return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "unusable representation URL")
    unusable(videoSource)?.let { return it }

    // Sound: the representation's own, else the separate audio adaptation set's best representation.
    val audioTrack: DashTrack?
    val audioInfo: ProbeAudioTrack?
    if (selected.muxedAudio || audioSets.isEmpty()) {
      audioTrack = null
      audioInfo = selected.ownAudio()
    } else {
      val audio = selectAudio(manifestUrl, audioSets.filterFollowed(manifest, periods), choice, periodDurationUs)
        ?: return refuse(ProbeFailure.AUDIO_TRACK_MISSING, noAudioMessage(manifest, "no downloadable audio representation for this video"))
      val source = audio.source ?: return refuse(ProbeFailure.AUDIO_TRACK_MISSING, "unusable audio representation URL")
      unusable(source)?.let { return it }
      audioTrack = audio.toTrack(source)
      audioInfo = audio.info()
    }

    val audioBits = audioTrack?.let { track -> audioSets.flatMap { it.representations }.firstOrNull { it.format.id == track.representationId }?.let { bitrateOf(it.format) } }
    // Playable qualities first (the first is the one offered as "Best"), then the ones this phone cannot decode.
    val variants = candidates.filter { it.eligible }.sortedWith(compareBy<Candidate> { !it.decodable }.then(BEST_FIRST))
      .map { it.toProbeVariant(totalUs, audioBits) }
    val plan = DashPlan(
      manifestUrl = manifestUrl,
      video = selected.toTrack(videoSource),
      audioTrack = audioTrack,
      selected = selected.toProbeVariant(totalUs, audioBits),
      variants = variants,
      audio = audioInfo,
      durationMs = totalUs?.let { it / 1000 },
    )
    return if (periods == 1) DashPlanResult.Ready(plan) else joinPeriods(manifestUrl, manifest, plan, C.TRACK_TYPE_VIDEO)
  }

  /**
   * A manifest with no picture: the best audio representation is the download (a single file, or init + segments
   * that make an M4A). WebM/Ogg audio inside DASH segments is refused by name rather than saved as something else.
   */
  private fun planAudioOnly(
    manifestUrl: String,
    manifest: DashManifest,
    audioSets: List<AdaptationSet>,
    choice: VariantChoice?,
    periodDurationUs: Long?,
    totalUs: Long?,
  ): DashPlanResult {
    val audio = selectAudio(manifestUrl, audioSets.filterFollowed(manifest, manifest.periodCount), choice, periodDurationUs)
      ?: return refuse(ProbeFailure.AUDIO_TRACK_MISSING, noAudioMessage(manifest, "no downloadable audio representation"))
    val source = audio.source ?: return refuse(ProbeFailure.AUDIO_TRACK_MISSING, "unusable audio representation URL")
    unusable(source)?.let { return it }
    val track = audio.toTrack(source)
    if (source is DashTrackSource.Segments && !isMp4Audio(track.containerMimeType)) {
      return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "audio-only DASH in ${track.containerMimeType ?: "an unknown container"} segments is not supported")
    }
    val plan = DashPlan(
      manifestUrl = manifestUrl,
      video = track,
      audioTrack = null,
      selected = ProbeVariant(
        id = audio.id, width = null, height = null, bitrate = audio.bitrate, frameRate = null, videoCodec = null,
        needsAudioMux = false,
        estimatedBytes = audio.bitrate?.let { bits -> totalUs?.let { HlsPlanner.estimateBytes(bits, it) } },
        decodable = true,
      ),
      variants = emptyList(),
      audio = audio.info(),
      durationMs = totalUs?.let { it / 1000 },
      audioOnly = true,
    )
    return if (manifest.periodCount == 1) DashPlanResult.Ready(plan) else joinPeriods(manifestUrl, manifest, plan, C.TRACK_TYPE_AUDIO)
  }

  private fun noAudioMessage(manifest: DashManifest, single: String) =
    if (manifest.periodCount > 1) "the periods do not share an audio representation (different ids or codecs)" else single

  private fun isMp4Audio(mime: String?) = mime == MimeTypes.AUDIO_MP4 || mime == "audio/x-m4a"

  private fun List<AdaptationSet>.filterFollowed(manifest: DashManifest, periods: Int): List<AdaptationSet> =
    if (periods == 1) this else map { set ->
      AdaptationSet(
        set.id, set.type, set.representations.filter { followsThroughPeriods(manifest, C.TRACK_TYPE_AUDIO, it) },
        set.accessibilityDescriptors, set.essentialProperties, set.supplementalProperties,
      )
    }

  // --- several periods ---

  /** Every period's length, or null when one of them has none (an open-ended last period of a live-style manifest). */
  private fun periodLengthsUs(manifest: DashManifest): List<Long>? {
    val lengths = (0 until manifest.periodCount).map { manifest.getPeriodDurationUs(it) }
    return if (lengths.any { it == C.TIME_UNSET || it <= 0 }) null else lengths
  }

  private fun representationIn(manifest: DashManifest, period: Int, type: Int, id: String?): Representation? {
    if (id == null) return null
    return manifest.getPeriod(period).adaptationSets.filter { it.type == type }
      .flatMap { it.representations }.firstOrNull { it.format.id == id }
  }

  /** The representation exists, with the same codecs and container, in every period. */
  private fun followsThroughPeriods(manifest: DashManifest, type: Int, rep: Representation): Boolean {
    val id = rep.format.id ?: return false
    return (1 until manifest.periodCount).all { p ->
      val other = representationIn(manifest, p, type, id) ?: return@all false
      other.format.codecs == rep.format.codecs && other.format.containerMimeType == rep.format.containerMimeType
    }
  }

  /**
   * Joins the periods of the chosen track(s) into one segment list — only when each period provably continues the
   * one before: same representation and codecs, the very same init section (so one init serves every fragment),
   * and a media timeline that picks up where the last one ended. Anything else is refused with the reason,
   * never joined into a file that jumps, repeats or breaks.
   */
  private fun joinPeriods(manifestUrl: String, manifest: DashManifest, plan: DashPlan, primaryType: Int): DashPlanResult {
    val lengths = periodLengthsUs(manifest) ?: return refuse(ProbeFailure.UNSUPPORTED_FORMAT, "multi-period DASH with a period of unknown length cannot be joined")
    val primary = when (val joined = joinTrack(manifestUrl, manifest, lengths, primaryType, plan.video, if (primaryType == C.TRACK_TYPE_AUDIO) "audio" else "video")) {
      is Joined.Failed -> return refuse(ProbeFailure.UNSUPPORTED_FORMAT, joined.reason)
      is Joined.Ok -> joined.track
    }
    val audioTrack = plan.audioTrack?.let { track ->
      when (val joined = joinTrack(manifestUrl, manifest, lengths, C.TRACK_TYPE_AUDIO, track, "audio")) {
        is Joined.Failed -> return refuse(ProbeFailure.UNSUPPORTED_FORMAT, joined.reason)
        is Joined.Ok -> joined.track
      }
    }
    unusable(primary.source)?.let { return it }
    audioTrack?.let { unusable(it.source) }?.let { return it }
    return DashPlanResult.Ready(plan.copy(video = primary, audioTrack = audioTrack))
  }

  private sealed interface Joined {
    class Ok(val track: DashTrack) : Joined

    class Failed(val reason: String) : Joined
  }

  private fun joinTrack(manifestUrl: String, manifest: DashManifest, lengths: List<Long>, type: Int, first: DashTrack, role: String): Joined {
    val firstSegments = (first.source as? DashTrackSource.Segments)?.plan
      ?: return Joined.Failed("multi-period DASH whose representations are single files cannot be joined")
    val id = first.representationId
    var previous = representationIn(manifest, 0, type, id) as? Representation.MultiSegmentRepresentation
      ?: return Joined.Failed("period 1 has no segmented representation '$id'")
    val segments = ArrayList(firstSegments.segments)
    var previousEndUs = mediaEndUs(previous, lengths[0])
    for (p in 1 until manifest.periodCount) {
      val rep = representationIn(manifest, p, type, id)
        ?: return Joined.Failed("period ${p + 1} has no $role representation '$id'")
      if (rep.format.codecs != previous.format.codecs) {
        return Joined.Failed("period ${p + 1} changes the $role codecs (${previous.format.codecs} -> ${rep.format.codecs})")
      }
      val multi = rep as? Representation.MultiSegmentRepresentation
        ?: return Joined.Failed("period ${p + 1} lists the $role representation '$id' as a single file")
      if (initOf(multi) != initOf(previous)) {
        return Joined.Failed("period ${p + 1} has a different $role init section than period $p, so the periods cannot be one file")
      }
      val startUs = mediaStartUs(multi)
      val gapUs = startUs - previousEndUs
      if (kotlin.math.abs(gapUs) > MAX_PERIOD_JOIN_GAP_US) {
        val what = if (gapUs > 0) "starts ${gapUs / 1000} ms after the previous one's $role media ended" else "restarts its $role media time ${-gapUs / 1000} ms before the previous one's end"
        return Joined.Failed("period ${p + 1} $what: the periods were cut separately, not as one continuous timeline")
      }
      val source = trackSource(manifestUrl, multi, lengths[p], role) as? DashTrackSource.Segments
        ?: return Joined.Failed("period ${p + 1} lists no bounded $role segments")
      segments += source.plan.segments
      previous = multi
      previousEndUs = mediaEndUs(multi, lengths[p])
    }
    val duration = segments.sumOf { it.durationUs }
    val rep0 = representationIn(manifest, 0, type, id)!!
    val joined = firstSegments.copy(
      segments = segments,
      durationUs = duration,
      fingerprint = fingerprint(role, rep0, segments, firstSegments.inits.firstOrNull()),
      estimatedBytes = firstSegments.estimatedBytes?.let { it * duration / firstSegments.durationUs.coerceAtLeast(1) },
    )
    return Joined.Ok(first.copy(source = DashTrackSource.Segments(joined)))
  }

  /** Where the init section is: a URL plus byte range, so two periods with equal inits compare equal. */
  private fun initOf(rep: Representation.MultiSegmentRepresentation): Triple<String, Long, Long>? =
    rep.initializationUri?.let { Triple(it.resolveUriString(rep.baseUrls.firstOrNull()?.url ?: ""), it.start, it.length) }

  /** The media time (as the samples are stamped) of the representation's first segment. */
  private fun mediaStartUs(rep: Representation.MultiSegmentRepresentation): Long {
    val index = rep.index ?: return 0
    return index.getTimeUs(index.firstSegmentNum) + rep.presentationTimeOffsetUs
  }

  private fun mediaEndUs(rep: Representation.MultiSegmentRepresentation, periodUs: Long): Long {
    val index = rep.index ?: return 0
    val last = index.firstSegmentNum + index.getSegmentCount(periodUs) - 1
    return index.getTimeUs(last) + index.getDurationUs(last, periodUs) + rep.presentationTimeOffsetUs
  }

  /** A track whose bytes live on a blocked or private host. */
  private fun unusable(source: DashTrackSource): DashPlanResult.Refused? {
    val urls = when (source) {
      is DashTrackSource.File -> listOf(source.url)
      is DashTrackSource.Segments -> source.plan.inits.map { it.url } + source.plan.segments.map { it.media.url }
    }
    for (url in urls.distinct()) {
      if (Probe.isPolicyBlockedHost(url)) return refuse(ProbeFailure.POLICY_BLOCKED, "This source is not supported")
      // A public manifest must not point the downloader at the user's own network.
      if (!http.allows(url)) return refuse(ProbeFailure.POLICY_BLOCKED, "representation on a non-public address")
    }
    return null
  }

  /**
   * One representation's bytes: its single file, or its init section + segments as a segment plan. Null when the
   * segment list is unbounded (a live-style template), empty, too long, or its URLs are not http(s).
   */
  private fun trackSource(manifestUrl: String, rep: Representation, periodDurationUs: Long?, role: String): DashTrackSource? {
    if (rep is Representation.SingleSegmentRepresentation) {
      val url = rep.uri.toString()
      return if (isHttp(url)) DashTrackSource.File(url) else null
    }
    val multi = rep as? Representation.MultiSegmentRepresentation ?: return null
    val base = multi.baseUrls.firstOrNull()?.url ?: return null
    val index: DashSegmentIndex = multi.index ?: return null
    val periodUs = periodDurationUs ?: return null
    val first = index.firstSegmentNum
    val count = index.getSegmentCount(periodUs)
    if (count == DashSegmentIndex.INDEX_UNBOUNDED.toLong() || count <= 0 || count > MAX_SEGMENTS) return null
    val smooth = multi as? SmoothRepresentation
    val init = if (smooth != null) smooth.initRef() else multi.initializationUri?.let { ref(it, base) ?: return null }
    val segments = ArrayList<HlsPlannedSegment>(count.toInt())
    for (n in first until first + count) {
      val listed = ref(index.getSegmentUrl(n), base) ?: return null
      val media = smooth?.fragmentRef(listed, n) ?: listed
      segments += HlsPlannedSegment(media, index.getDurationUs(n, periodUs).coerceAtLeast(0), if (init != null) 0 else null)
    }
    val webm = MimeTypes.isMatroska(rep.format.containerMimeType)
    val bits = bitrateOf(rep.format)
    val plan = HlsPlan(
      sourceUrl = manifestUrl,
      mediaPlaylistUrl = manifestUrl,
      inits = listOfNotNull(init),
      segments = segments,
      durationUs = segments.sumOf { it.durationUs }.takeIf { it > 0 } ?: periodUs,
      selected = null,
      variants = emptyList(),
      containerHint = if (webm) Container.WEBM else Container.MP4,
      hasDiscontinuities = false,
      fingerprint = fingerprint(role, rep, segments, init),
      estimatedBytes = bits?.let { HlsPlanner.estimateBytes(it, periodUs) },
    )
    return DashTrackSource.Segments(plan)
  }

  private fun ref(ranged: RangedUri, base: String): HlsSegmentRef? {
    val url = ranged.resolveUriString(base)
    if (!isHttp(url)) return null
    val length = ranged.length.takeIf { it != C.LENGTH_UNSET.toLong() }
    val offset = if (length != null || ranged.start > 0) ranged.start else null
    return HlsSegmentRef(url = url, byteRangeOffset = offset, byteRangeLength = length)
  }

  /** A Smooth Streaming fragment is stamped with the file's own time as it is written: nothing is left to shift. */
  private fun timeOffsetUs(rep: Representation): Long = if (rep is SmoothRepresentation) 0L else -rep.presentationTimeOffsetUs

  private fun isHttp(url: String): Boolean =
    url.startsWith("https://", ignoreCase = true) || url.startsWith("http://", ignoreCase = true)

  private fun fingerprint(role: String, rep: Representation, segments: List<HlsPlannedSegment>, init: HlsSegmentRef?): String {
    val text = buildString {
      append("dash-v1|").append(role).append('|').append(rep.format.id).append('|').append(rep.format.bitrate)
      append('|').append(rep.format.codecs).append("|n:").append(segments.size).append('|')
      for (segment in segments) {
        append(segment.durationUs).append(',').append(segment.media.byteRangeOffset).append(',')
          .append(segment.media.byteRangeLength).append(';')
      }
      append("|init:").append(init?.byteRangeOffset).append(',').append(init?.byteRangeLength)
      init?.inline?.let { append("|smooth-v1:").append(it.hashCode()) }
    }
    return MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
  }

  private inner class Candidate(val id: String, val representation: Representation, val source: DashTrackSource?) {
    val format: Format get() = representation.format

    /** The representation's own codecs name an audio codec: its file carries the sound. */
    val muxedAudio: Boolean get() = MimeTypes.getAudioMediaMimeType(format.codecs) != null

    val height: Int? get() = format.height.takeIf { it != Format.NO_VALUE && it > 0 }
    val width: Int? get() = format.width.takeIf { it != Format.NO_VALUE && it > 0 }
    val bitrate: Long? get() = bitrateOf(format)
    val peakBitrate: Long?
      get() = listOf(format.peakBitrate, format.bitrate, format.averageBitrate)
        .firstOrNull { it != Format.NO_VALUE && it > 0 }?.toLong()
    var decodable: Boolean = true

    /** F6: a segmented representation of a live manifest, recorded from its window rather than downloaded. */
    var live: Boolean = false

    /** A representation whose codec this phone cannot decode is still offered (flagged [decodable] = false). */
    val eligible: Boolean get() = source != null || live

    fun toTrack(source: DashTrackSource) = DashTrack(
      representationId = id,
      source = source,
      timeOffsetUs = timeOffsetUs(representation),
      containerMimeType = format.containerMimeType,
      codecs = format.codecs,
    )

    fun toProbeVariant(durationUs: Long?, audioBits: Long?): ProbeVariant = ProbeVariant(
      id = id,
      width = width,
      height = height,
      bitrate = peakBitrate,
      frameRate = format.frameRate.takeIf { it > 0f }?.toDouble(),
      videoCodec = HlsCodecs.videoTokens(format.codecs).joinToString(",").ifBlank { null },
      needsAudioMux = false,
      estimatedBytes = bitrate?.let { bits -> durationUs?.let { HlsPlanner.estimateBytes(bits + (audioBits ?: 0L), it) } },
      decodable = decodable,
    )

    fun ownAudio(): ProbeAudioTrack? {
      if (!muxedAudio) return null
      val codec = HlsCodecs.tokens(format.codecs).firstOrNull { MimeTypes.getAudioMediaMimeType(it) != null }
      return ProbeAudioTrack(
        id = "$id:audio",
        language = format.language,
        label = null,
        bitrate = null,
        codec = codec,
        isDefault = true,
      )
    }
  }

  private inner class AudioCandidate(val id: String, val representation: Representation, val source: DashTrackSource?) {
    val format: Format get() = representation.format
    val bitrate: Long? get() = bitrateOf(format)
    val main: Boolean get() = format.roleFlags and C.ROLE_FLAG_MAIN != 0
    val plain: Boolean get() = format.roleFlags == 0

    /** AAC merges into an MP4 as it is; Opus/Vorbis too (or into WebM); anything else has to be converted. */
    val codecRank: Int
      get() = when (MimeTypes.getAudioMediaMimeType(format.codecs) ?: format.sampleMimeType) {
        MimeTypes.AUDIO_AAC -> 3
        MimeTypes.AUDIO_OPUS, MimeTypes.AUDIO_VORBIS -> 2
        else -> 1
      }

    fun toTrack(source: DashTrackSource) = DashTrack(
      representationId = id,
      source = source,
      timeOffsetUs = timeOffsetUs(representation),
      containerMimeType = format.containerMimeType,
      codecs = format.codecs,
    )

    fun info() = ProbeAudioTrack(
      id = id,
      language = format.language,
      label = format.label,
      bitrate = bitrate,
      codec = HlsCodecs.tokens(format.codecs).firstOrNull() ?: format.sampleMimeType,
      isDefault = main || plain,
    )
  }

  /**
   * The audio representation to merge in: the one asked for, else the main (or unlabelled) adaptation set's best
   * codec for an MP4 and then its highest bitrate — commentary and description tracks only when nothing else exists.
   */
  private fun selectAudio(
    manifestUrl: String,
    sets: List<AdaptationSet>,
    choice: VariantChoice?,
    periodDurationUs: Long?,
  ): AudioCandidate? {
    val candidates = sets.flatMapIndexed { setIndex, set ->
      set.representations.mapIndexed { repIndex, rep ->
        AudioCandidate(rep.format.id ?: "audio-$setIndex-$repIndex", rep, trackSource(manifestUrl, rep, periodDurationUs, "audio"))
      }
    }.filter { it.source != null }
    return pickAudio(candidates, choice)
  }

  private fun pickAudio(candidates: List<AudioCandidate>, choice: VariantChoice?): AudioCandidate? {
    if (candidates.isEmpty()) return null
    choice?.audioId?.let { wanted -> candidates.firstOrNull { it.id == wanted }?.let { return it } }
    return candidates.sortedWith(
      compareByDescending<AudioCandidate> { it.main }
        .thenByDescending { it.plain }
        .thenByDescending { it.codecRank }
        .thenByDescending { it.bitrate ?: 0L },
    ).first()
  }

  private fun select(candidates: List<Candidate>, choice: VariantChoice?): Candidate? {
    val savable = candidates.filter { it.eligible }
    if (savable.isEmpty()) return null
    // The quality the user picked is theirs, playable here or not; otherwise one this phone plays, when there is one.
    choice?.videoId?.let { wanted -> savable.firstOrNull { it.id == wanted }?.let { return it } }
    val eligible = savable.filter { it.decodable }.ifEmpty { savable }
    val maxHeight = choice?.maxHeight
    if (maxHeight != null) {
      val fitting = eligible.filter { (it.height ?: 0) <= maxHeight }
      if (fitting.isNotEmpty()) return fitting.sortedWith(BEST_FIRST).first()
      return eligible.minWithOrNull(compareBy<Candidate> { it.height ?: Int.MAX_VALUE }.thenBy { it.bitrate ?: 0L })
    }
    return eligible.sortedWith(BEST_FIRST).first()
  }

  private fun whyNotEligible(candidates: List<Candidate>): String = when {
    candidates.all { it.source == null } -> UNRESOLVABLE_SEGMENTS
    else -> "no representation this device can decode"
  }

  // --- F6: live (type="dynamic") ---

  /**
   * F6: a live DASH stream to record — the quality the user picked (else the best this phone plays) and the same
   * protection refusals as [plan]. The plan has the shape of a live HLS plan, so the live recorder records it:
   * [HlsPlan.dashLive] names the representation, whose available segments [liveWindow] works out from the manifest on
   * every reload; a separate audio representation is [HlsPlan.audio], recorded beside the picture and merged in.
   * [HlsPlan.segments] is the window now, so the first bytes can be checked before the recording is offered.
   */
  suspend fun planLive(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult =
    withContext(Dispatchers.IO) { planLiveBlocking(url, context, choice) }

  private fun planLiveBlocking(url: String, context: RequestContext, choice: VariantChoice?): HlsPlanResult {
    if (Probe.isPolicyBlockedHost(url)) return liveRefuse(ProbeFailure.POLICY_BLOCKED, "This source is not supported")
    val fetched = when (val result = fetchManifest(url, context)) {
      is Fetched.Failed -> return HlsPlanResult.Refused(result.failure)
      is Fetched.Ok -> result
    }
    val manifest = fetched.manifest
    val manifestUrl = fetched.finalUrl
    if (!manifest.dynamic) return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, NOT_LIVE)
    if (manifest.periodCount == 0) return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, "DASH manifest has no periods")
    if ((0 until manifest.periodCount).any { p -> manifest.getPeriod(p).adaptationSets.any { set -> set.representations.any { it.format.drmInitData != null } } }) {
      return liveRefuse(ProbeFailure.DRM_PROTECTED, "DRM-protected DASH")
    }
    // What is on air now: the last period.
    val sets = manifest.getPeriod(manifest.periodCount - 1).adaptationSets
    val videoSets = sets.filter { it.type == C.TRACK_TYPE_VIDEO }
    val audioSets = sets.filter { it.type == C.TRACK_TYPE_AUDIO }
    if (videoSets.isEmpty() && audioSets.isEmpty()) return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, "DASH manifest has no video")
    val nowUs = (System.currentTimeMillis() + fetched.clockOffsetMs) * 1000

    val audioCandidates = audioSets.flatMapIndexed { setIndex, set ->
      set.representations.mapIndexedNotNull { repIndex, rep ->
        if (!recordable(rep)) return@mapIndexedNotNull null
        AudioCandidate(rep.format.id ?: "audio-$setIndex-$repIndex", rep, null)
      }
    }
    if (videoSets.isEmpty()) {
      val audio = pickAudio(audioCandidates, choice)
        ?: return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, NOT_RECORDABLE)
      val plan = liveTrackPlan(manifestUrl, manifest, audio.id, video = false, nowUs)
        ?: return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, NOT_RECORDABLE)
      return HlsPlanResult.Ready(plan.copy(audioInfo = audio.info(), audioOnly = true))
    }
    val candidates = videoSets.flatMapIndexed { setIndex, set ->
      set.representations.mapIndexedNotNull { repIndex, rep ->
        if (rep.format.roleFlags and C.ROLE_FLAG_TRICK_PLAY != 0) return@mapIndexedNotNull null
        if (!recordable(rep)) return@mapIndexedNotNull null
        Candidate(rep.format.id ?: "rep-$setIndex-$repIndex", rep, null).also {
          it.live = true
          it.decodable = decoders.canDecode(it.format.codecs, it.width, it.height)
        }
      }
    }
    val selected = select(candidates, choice) ?: return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, NOT_RECORDABLE)
    val audioPlan: HlsPlan?
    val audioInfo: ProbeAudioTrack?
    if (selected.muxedAudio || audioSets.isEmpty()) {
      audioPlan = null
      audioInfo = selected.ownAudio()
    } else {
      val audio = pickAudio(audioCandidates, choice)
        ?: return liveRefuse(ProbeFailure.AUDIO_TRACK_MISSING, "no recordable audio representation for this live video")
      audioPlan = liveTrackPlan(manifestUrl, manifest, audio.id, video = false, nowUs)
        ?: return liveRefuse(ProbeFailure.AUDIO_TRACK_MISSING, "no recordable audio representation for this live video")
      audioInfo = audio.info()
    }
    val video = liveTrackPlan(manifestUrl, manifest, selected.id, video = true, nowUs)
      ?: return liveRefuse(ProbeFailure.UNSUPPORTED_FORMAT, NOT_RECORDABLE)
    val variants = candidates.sortedWith(compareBy<Candidate> { !it.decodable }.then(BEST_FIRST)).map { it.toProbeVariant(null, null) }
    return HlsPlanResult.Ready(
      video.copy(selected = selected.toProbeVariant(null, null), variants = variants, audio = audioPlan, audioInfo = audioInfo),
    )
  }

  /**
   * F6: [track]'s segments available now — for its representation in every period that lists it, on one clock (the
   * server's, from its `Date` header), the newest [MAX_LIVE_WINDOW] — numbered by [numbering]. A manifest that turned
   * static is the end of the stream: its window is ended. Throws like a transfer: [MediaNetworkException],
   * [MediaHttpException] or [MediaRefusedException] (now protected, or the representation is gone).
   */
  suspend fun liveWindow(track: DashLiveTrack, context: RequestContext, numbering: DashLiveNumbering): LiveWindow =
    withContext(Dispatchers.IO) {
      val fetched = when (val result = fetchManifest(track.manifestUrl, context)) {
        is Fetched.Ok -> result
        is Fetched.Failed -> {
          val failure = result.failure
          throw when (failure.reason) {
            ProbeFailure.NETWORK -> MediaNetworkException(failure.message ?: "Could not reach the server")
            ProbeFailure.HTTP_403, ProbeFailure.HTTP_404, ProbeFailure.HTTP_ERROR ->
              MediaHttpException.of(failure.httpStatus ?: 500, track.manifestUrl)
            else -> MediaRefusedException(failure.reason, failure.message ?: "live manifest refused")
          }
        }
      }
      val nowUs = (System.currentTimeMillis() + fetched.clockOffsetMs) * 1000
      val window = timedWindow(fetched.manifest, track.representationId, track.video, nowUs)
        ?: throw MediaRefusedException(ProbeFailure.UNSUPPORTED_FORMAT, "the live representation is no longer in the manifest")
      val numbers = numbering.number(window.map { it.startUs }, window.map { it.durationUs })
      val segments = window.mapIndexed { i, timed ->
        LiveSegment(sequence = numbers[i], media = timed.media, durationUs = timed.durationUs, discontinuity = 0, init = timed.init)
      }
      val targetUs = (window.maxOfOrNull { it.durationUs } ?: 0L).coerceAtLeast(MIN_LIVE_TARGET_US)
      LiveWindow(segments, targetUs, ended = !fetched.manifest.dynamic)
    }

  /** A live track's plan: shaped like a live HLS media playlist, its segments the window now. Null when it has none to record. */
  private fun liveTrackPlan(manifestUrl: String, manifest: DashManifest, id: String, video: Boolean, nowUs: Long): HlsPlan? {
    val window = timedWindow(manifest, id, video, nowUs) ?: return null
    val init = window.firstNotNullOfOrNull { it.init }
    val segments = window.map { HlsPlannedSegment(it.media, it.durationUs, if (it.init != null) 0 else null) }
    val rep = representationAt(manifest, manifest.periodCount - 1, video, id) ?: return null
    val targetUs = (window.maxOfOrNull { it.durationUs } ?: 0L).coerceAtLeast(MIN_LIVE_TARGET_US)
    val role = if (video) "live-video" else "live-audio"
    val fingerprint = MessageDigest.getInstance("SHA-256")
      .digest("dash-live-v1|$role|$id|${rep.format.codecs}|${rep.format.bitrate}".toByteArray())
      .joinToString("") { "%02x".format(it) }
    return HlsPlan(
      sourceUrl = manifestUrl,
      mediaPlaylistUrl = manifestUrl,
      inits = listOfNotNull(init),
      segments = segments,
      durationUs = segments.sumOf { it.durationUs },
      selected = null,
      variants = emptyList(),
      containerHint = Container.MP4,
      hasDiscontinuities = false,
      fingerprint = fingerprint,
      estimatedBytes = null,
      live = HlsLiveInfo(targetUs, ended = false),
      dashLive = DashLiveTrack(manifestUrl, video, id),
    )
  }

  private class TimedSegment(val startUs: Long, val durationUs: Long, val media: HlsSegmentRef, val init: HlsSegmentRef?)

  /**
   * The segments of representation [id] available at [nowUs], oldest first, across every period that lists it (with
   * the same codecs as the newest), the newest [MAX_LIVE_WINDOW] of them. Null when no period lists it.
   */
  private fun timedWindow(manifest: DashManifest, id: String, video: Boolean, nowUs: Long): List<TimedSegment>? {
    if (manifest.periodCount == 0) return null
    val newest = representationAt(manifest, manifest.periodCount - 1, video, id) ?: return null
    val out = ArrayList<TimedSegment>()
    for (p in 0 until manifest.periodCount) {
      val rep = representationAt(manifest, p, video, id) as? Representation.MultiSegmentRepresentation ?: continue
      if (rep.format.codecs != newest.format.codecs) continue
      val index = rep.index ?: continue
      val base = rep.baseUrls.firstOrNull()?.url ?: continue
      val period = manifest.getPeriod(p)
      val periodStartUs = Util.msToUs(period.startMs) +
        if (manifest.availabilityStartTimeMs != C.TIME_UNSET) Util.msToUs(manifest.availabilityStartTimeMs) else 0L
      val periodDurationUs = manifest.getPeriodDurationUs(p)
      val first: Long
      val count: Long
      if (manifest.dynamic) {
        first = index.getFirstAvailableSegmentNum(periodDurationUs, nowUs)
        count = index.getAvailableSegmentCount(periodDurationUs, nowUs)
      } else {
        first = index.firstSegmentNum
        count = index.getSegmentCount(periodDurationUs)
      }
      if (count <= 0 || count == DashSegmentIndex.INDEX_UNBOUNDED.toLong()) continue
      val smooth = rep as? SmoothRepresentation
      val init = if (smooth != null) smooth.initRef() else rep.initializationUri?.let { ref(it, base) }
      // Only the newest segments matter (the recorder starts near the live edge): an open template counts from 1970.
      val from = maxOf(first, first + count - MAX_LIVE_WINDOW)
      // The last segment of a list in a period of no known length has no computable length: it lasts like the one before.
      var lastDurationUs: Long? = null
      for (n in from until first + count) {
        val listed = ref(index.getSegmentUrl(n), base)?.takeIf { http.allows(it.url) } ?: continue
        val media = smooth?.fragmentRef(listed, n) ?: listed
        val durationUs = index.getDurationUs(n, periodDurationUs).takeIf { it != C.TIME_UNSET && it > 0 }
          ?: lastDurationUs ?: runCatching { index.getTimeUs(n + 1) - index.getTimeUs(n) }.getOrNull()?.takeIf { it > 0 } ?: continue
        lastDurationUs = durationUs
        out += TimedSegment(periodStartUs + index.getTimeUs(n), durationUs, media, init?.takeIf { http.allows(it.url) })
      }
    }
    out.sortBy { it.startUs }
    return out.takeLast(MAX_LIVE_WINDOW)
  }

  /** The representation [id] of the picture or the sound in period [period] (by id, or by the position-based name). */
  private fun representationAt(manifest: DashManifest, period: Int, video: Boolean, id: String): Representation? {
    val type = if (video) C.TRACK_TYPE_VIDEO else C.TRACK_TYPE_AUDIO
    val prefix = if (video) "rep" else "audio"
    manifest.getPeriod(period).adaptationSets.filter { it.type == type }.forEachIndexed { setIndex, set ->
      set.representations.forEachIndexed { repIndex, rep ->
        if ((rep.format.id ?: "$prefix-$setIndex-$repIndex") == id) return rep
      }
    }
    return null
  }

  /** Segmented MP4 (init + `SegmentTemplate`/`SegmentList`/`SegmentTimeline`): what the live recorder appends. */
  private fun recordable(rep: Representation): Boolean =
    rep is Representation.MultiSegmentRepresentation && rep.index != null &&
      !MimeTypes.isMatroska(rep.format.containerMimeType) && !MimeTypes.isText(rep.format.containerMimeType)

  private fun liveRefuse(reason: ProbeFailure, message: String) = HlsPlanResult.Refused(failure(reason, null, message))

  // --- fetching ---

  private sealed interface Fetched {
    /** [clockOffsetMs]: the server's clock minus this phone's (its `Date` header), when they differ by more than a moment. */
    class Ok(val finalUrl: String, val manifest: DashManifest, val clockOffsetMs: Long = 0) : Fetched

    class Failed(val failure: ProbeResult.Failure) : Fetched
  }

  private fun fetchManifest(url: String, context: RequestContext): Fetched {
    val response = try {
      http.execute(MediaRequest(url = SmoothStreaming.manifestUrl(url), context = context))
    } catch (e: MediaRefusedException) {
      return Fetched.Failed(failure(e.reason, null, e.message))
    } catch (e: MediaNetworkException) {
      return Fetched.Failed(failure(ProbeFailure.NETWORK, null, "Could not reach the server"))
    }
    response.use {
      when (val status = it.status) {
        in 200..299 -> Unit
        403, 401 -> return Fetched.Failed(failure(ProbeFailure.HTTP_403, status, "Access denied"))
        404, 410 -> return Fetched.Failed(failure(ProbeFailure.HTTP_404, status, "Not found"))
        else -> return Fetched.Failed(failure(ProbeFailure.HTTP_ERROR, status, "Server error"))
      }
      val bytes = try {
        it.readBounded(MAX_MANIFEST_BYTES)
      } catch (e: java.io.IOException) {
        return Fetched.Failed(failure(ProbeFailure.NETWORK, null, "Could not read the manifest"))
      } ?: return Fetched.Failed(failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "DASH manifest is too large"))

      if (MediaSniffer.isSmoothManifest(bytes)) return readSmooth(it, bytes)
      if (!MediaSniffer.isDashManifest(bytes)) {
        val verdict = MediaSniffer.sniff(bytes, it.contentType, it.finalUrl, bytes.size.toLong())
        val reason = (verdict as? SniffResult.Unsupported)?.reason ?: ProbeFailure.UNSUPPORTED_FORMAT
        return Fetched.Failed(failure(reason, null, NOT_A_MANIFEST))
      }
      // Decided from the text as well as the parse: Media3 records no DRM data for a ContentProtection element
      // without scheme data (a bare mp4protection, an unknown system), and that is still protected content.
      if (DashProtection.declares(String(bytes, Charsets.UTF_8))) {
        return Fetched.Failed(failure(ProbeFailure.DRM_PROTECTED, null, "DRM-protected DASH (ContentProtection)"))
      }
      val manifest = try {
        DashManifestParser().parse(Uri.parse(it.finalUrl), ByteArrayInputStream(bytes))
      } catch (e: Exception) {
        // ParserException and friends: a malformed manifest is a verdict on the source, not a network error.
        return Fetched.Failed(failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "malformed DASH manifest"))
      }
      return Fetched.Ok(it.finalUrl, manifest, clockOffsetMs(it.header("Date")))
    }
  }

  /** Smooth Streaming, read into the DASH manifest it is equivalent to ([SmoothStreaming]). */
  private fun readSmooth(response: HttpResponse, bytes: ByteArray): Fetched {
    val parsed = try {
      SmoothStreaming.parse(response.finalUrl, bytes)
    } catch (e: Exception) {
      return Fetched.Failed(failure(ProbeFailure.UNSUPPORTED_FORMAT, null, "malformed Smooth Streaming manifest"))
    }
    return when (parsed) {
      is SmoothStreaming.Parsed.Ok -> Fetched.Ok(response.finalUrl, parsed.manifest, clockOffsetMs(response.header("Date")))
      is SmoothStreaming.Parsed.Refused -> Fetched.Failed(failure(parsed.reason, null, parsed.message))
    }
  }

  // --- helpers ---

  private fun refuse(reason: ProbeFailure, message: String) = DashPlanResult.Refused(failure(reason, null, message))

  private fun failure(reason: ProbeFailure, status: Int?, message: String?) =
    ProbeResult.Failure(reason = reason, httpStatus = status, message = message)

  companion object {
    /** Manifests are text; a VOD MPD is a few KB. Anything much larger is not a manifest worth reading. */
    const val MAX_MANIFEST_BYTES = 4 * 1024 * 1024
    /** Same bound as an HLS playlist: even hours of 2 s segments stay well under it. */
    const val MAX_SEGMENTS = HlsPlanner.MAX_SEGMENTS
    const val UNRESOLVABLE_SEGMENTS = "DASH representations list no bounded set of segments"
    /** A period may start this far from where the previous one's media ended (a frame or two of rounding) and still be one stream. */
    const val MAX_PERIOD_JOIN_GAP_US = 250_000L

    /** F6: the most segments a live window lists (the recorder starts a few from the live edge). */
    const val MAX_LIVE_WINDOW = 120
    private const val MIN_LIVE_TARGET_US = 1_000_000L
    const val NOT_LIVE = "not a live DASH stream"
    /** The refusal of a link whose answer is not an MPD. */
    const val NOT_A_MANIFEST = "The link did not return a DASH manifest"
    private const val NOT_RECORDABLE = "a live DASH stream whose representations are not segmented MP4 cannot be recorded"

    /** A phone clock this close to the server's is trusted as it is (the `Date` header has whole seconds only). */
    private const val CLOCK_TOLERANCE_MS = 1_500L

    /** The server's clock minus this phone's, from a `Date` header; 0 when it is missing or within [CLOCK_TOLERANCE_MS]. */
    fun clockOffsetMs(dateHeader: String?, nowMs: Long = System.currentTimeMillis()): Long {
      val serverMs = dateHeader?.let { runCatching { headersOf("Date", it).getDate("Date")?.time }.getOrNull() } ?: return 0
      val offset = serverMs - nowMs
      return if (kotlin.math.abs(offset) <= CLOCK_TOLERANCE_MS) 0 else offset
    }

    private val BEST_FIRST = compareByDescending<Candidate> { it.height != null }
      .thenByDescending { it.height ?: 0 }
      .thenByDescending { it.bitrate ?: 0L }

    fun bitrateOf(format: Format): Long? =
      listOf(format.averageBitrate, format.bitrate, format.peakBitrate).firstOrNull { it != Format.NO_VALUE && it > 0 }?.toLong()

    /**
     * The manifest's verdict. [media] is the chosen file's own classification when the download is one complete
     * file; for segment or merged downloads the size is the bitrate estimate and the output is an MP4.
     */
    fun toProbeResult(plan: DashPlan, media: ProbeResult.Success?): ProbeResult.Success = ProbeResult.Success(
      kind = SourceKind.DASH,
      finalUrl = plan.manifestUrl,
      contentType = "application/dash+xml",
      container = media?.container ?: if (plan.audioOnly) Container.M4A else Container.MP4,
      sizeBytes = media?.sizeBytes ?: plan.selected.estimatedBytes,
      resumable = media?.resumable ?: true,
      variants = plan.variants,
      audioTracks = listOfNotNull(plan.audio),
      durationMs = plan.durationMs,
      mergesAudio = plan.audioTrack != null,
    )
  }
}
