package com.vidorax.media.plan

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.exoplayer.dash.manifest.AdaptationSet
import androidx.media3.exoplayer.dash.manifest.BaseUrl
import androidx.media3.exoplayer.dash.manifest.DashManifest
import androidx.media3.exoplayer.dash.manifest.Period
import androidx.media3.exoplayer.dash.manifest.RangedUri
import androidx.media3.exoplayer.dash.manifest.Representation
import androidx.media3.exoplayer.dash.manifest.SegmentBase
import androidx.media3.exoplayer.dash.manifest.UrlTemplate
import com.vidorax.media.model.ProbeFailure
import java.io.StringReader
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory

/**
 * Bytes a stream needs in its file that no server has: the header of a Smooth Streaming track, built from its manifest
 * ([SmoothHeader]). Written where an init section would be; nothing is fetched for it.
 */
internal class InlineBytes(val bytes: ByteArray) {
  override fun equals(other: Any?): Boolean = other is InlineBytes && other.bytes.contentEquals(bytes)
  override fun hashCode(): Int = bytes.contentHashCode()
  override fun toString(): String = "InlineBytes(${bytes.size})"
}

/**
 * What the manifest says about one Smooth Streaming fragment and the fragment itself does not: when it starts. Times
 * are in the track's own timescale, from the start of the file it goes into ([com.vidorax.media.transfer.SmoothFragments]).
 */
internal data class SmoothFragment(
  val startTicks: Long,
  val durationTicks: Long,
  val timescale: Long,
  val video: Boolean,
  /** The stream's first fragment: an encoder's silent lead-in frames, which the manifest leaves out, are in it. */
  val first: Boolean,
)

/**
 * One Smooth Streaming quality level as the DASH representation it is equivalent to — its fragments are listed by a
 * timeline and an URL pattern — together with the two things a DASH one brings along and it does not: the [header]
 * its fragments have to follow, and each fragment's start time.
 */
@OptIn(UnstableApi::class)
internal class SmoothRepresentation(
  format: Format,
  baseUrl: String,
  segments: SegmentBase.SegmentTemplate,
  val header: InlineBytes,
  private val timeline: SmoothTimeline,
  private val video: Boolean,
) : Representation.MultiSegmentRepresentation(0L, format, listOf(BaseUrl(baseUrl)), segments, null, emptyList(), emptyList()) {
  /** The header, in the place of an init section. Its address is only the stream's: nothing is asked for. */
  fun initRef(): HlsSegmentRef = HlsSegmentRef(url = baseUrls[0].url, inline = header)

  fun fragmentRef(media: HlsSegmentRef, segmentNum: Long): HlsSegmentRef {
    val i = segmentNum.toInt()
    return media.copy(
      smooth = SmoothFragment(
        startTicks = timeline.starts[i] - timeline.originTicks,
        durationTicks = timeline.durations[i],
        timescale = timeline.timescale,
        video = video,
        first = i == 0,
      ),
    )
  }
}

/** A `StreamIndex`'s chunks: absolute start times and lengths in [timescale]; the file starts at [originTicks]. */
internal class SmoothTimeline(val timescale: Long, val starts: LongArray, val durations: LongArray, val originTicks: Long)

/**
 * Microsoft Smooth Streaming (MS-SSTR; `….ism/Manifest`): IIS, Azure Media Services, Unified Streaming, Wowza.
 *
 * It is the format DASH grew out of: a list of quality levels, and short fragments of MP4 fetched one by one. The
 * manifest is read here into the DASH manifest it is equivalent to, so everything that is decided about a DASH stream —
 * which quality, which sound, live or not — and how it is downloaded, resumed and merged is the same code. What is
 * different is only in the bytes: a fragment has no init section and does not say when it starts; see
 * [SmoothRepresentation].
 */
@OptIn(UnstableApi::class)
internal object SmoothStreaming {
  sealed interface Parsed {
    class Ok(val manifest: DashManifest) : Parsed

    class Refused(val reason: ProbeFailure, val message: String) : Parsed
  }

  /** `….ism` and `….isml` are the presentation; what a player reads is the manifest under it. Any other link is unchanged. */
  fun manifestUrl(url: String): String {
    val end = url.indexOfFirst { it == '?' || it == '#' }.let { if (it < 0) url.length else it }
    val path = url.substring(0, end)
    if (!PRESENTATION.containsMatchIn(path)) return url
    return path.removeSuffix("/") + "/Manifest" + url.substring(end)
  }

  /** `….ism/Manifest` (not the HLS or DASH forms some servers make of the same stream, which say so in the link). */
  fun looksLikeManifest(url: String): Boolean =
    MANIFEST.containsMatchIn(manifestUrl(url).substringBefore('#').substringBefore('?'))

  /** The manifest's text: these are as often UTF-16 as UTF-8, with or without a byte order mark. */
  fun decode(bytes: ByteArray): String {
    val b0 = bytes.getOrNull(0)?.toInt()?.and(0xFF) ?: return ""
    val b1 = bytes.getOrNull(1)?.toInt()?.and(0xFF) ?: return ""
    return when {
      b0 == 0xFF && b1 == 0xFE -> String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE)
      b0 == 0xFE && b1 == 0xFF -> String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
      b0 != 0 && b1 == 0 -> String(bytes, Charsets.UTF_16LE)
      b0 == 0 && b1 != 0 -> String(bytes, Charsets.UTF_16BE)
      else -> String(bytes, Charsets.UTF_8).removePrefix("\uFEFF")
    }
  }

  /** Throws for text that is not well-formed (the caller refuses it as a malformed manifest). */
  fun parse(url: String, bytes: ByteArray): Parsed {
    val document = read(decode(bytes))
    if (document.protected) return Parsed.Refused(ProbeFailure.DRM_PROTECTED, "DRM-protected Smooth Streaming")
    val streams = document.streams.filter { (it.video || it.audio) && it.starts.isNotEmpty() && it.levels.isNotEmpty() }
    if (streams.isEmpty()) return Parsed.Refused(ProbeFailure.UNSUPPORTED_FORMAT, "Smooth Streaming manifest has no video")

    // What was recorded from a live channel starts at the channel's clock: a file starts at zero.
    val originUs = if (document.live) 0L else streams.minOf { Util.scaleLargeTimestamp(it.starts.first(), C.MICROS_PER_SECOND, it.timescale) }
    val sets = ArrayList<AdaptationSet>()
    val refused = LinkedHashMap<String, String>()
    for ((type, name) in listOf(C.TRACK_TYPE_VIDEO to "video", C.TRACK_TYPE_AUDIO to "sound")) {
      val ofType = streams.filter { it.video == (type == C.TRACK_TYPE_VIDEO) }
      val converted = ofType.mapIndexed { i, stream -> representations(url, stream, originUs, document.live, main = i == 0) }
      converted.filter { it.isNotEmpty() }.forEach { sets += AdaptationSet(AdaptationSet.ID_UNSET, type, it, emptyList(), emptyList(), emptyList()) }
      // A picture or a sound this app has no use for is a reason to refuse, never to save the other half alone.
      if (ofType.isNotEmpty() && converted.all { it.isEmpty() }) {
        refused[name] = ofType.flatMap { it.levels }.mapNotNull { it.fourCC }.distinct().joinToString("/").ifEmpty { "an unnamed codec" }
      }
    }
    refused.entries.firstOrNull()?.let { (track, codec) ->
      return Parsed.Refused(ProbeFailure.UNSUPPORTED_FORMAT, "Smooth Streaming $track in $codec, which cannot be saved as an MP4")
    }

    val listedMs = document.duration?.takeIf { it > 0 }?.let { Util.scaleLargeTimestamp(it, 1000, document.timescale) }
    val chunksEndUs = streams.maxOf { Util.scaleLargeTimestamp(it.starts.last() + it.durations.last(), C.MICROS_PER_SECOND, it.timescale) }
    val durationMs = if (document.live) C.TIME_UNSET else listedMs ?: ((chunksEndUs - originUs) / 1000)
    return Parsed.Ok(
      DashManifest(
        C.TIME_UNSET, durationMs, C.TIME_UNSET, document.live, C.TIME_UNSET, C.TIME_UNSET, C.TIME_UNSET, C.TIME_UNSET,
        null, null, null, null, listOf(Period(null, 0L, sets)),
      ),
    )
  }

  private fun representations(url: String, stream: Stream, originUs: Long, live: Boolean, main: Boolean): List<Representation> {
    val pattern = stream.url ?: return emptyList()
    val starts = stream.starts.toLongArray()
    val durations = stream.durations.toLongArray()
    val timeline = SmoothTimeline(stream.timescale, starts, durations, Util.scaleLargeTimestamp(originUs, stream.timescale, C.MICROS_PER_SECOND))
    val elements = starts.indices.map { SegmentBase.SegmentTimelineElement(starts[it], durations[it]) }
    val lengthTicks = if (live) 0L else starts.last() + durations.last() - timeline.originTicks
    return stream.levels.mapIndexedNotNull { i, level ->
      val header = SmoothHeader.of(level, stream, lengthTicks) ?: return@mapIndexedNotNull null
      val format = Format.Builder()
        .setId("${stream.name ?: if (stream.video) "video" else "audio"}-${stream.index}-$i-${level.bitrate}")
        .setContainerMimeType(if (stream.video) MimeTypes.VIDEO_MP4 else MimeTypes.AUDIO_MP4)
        .setSampleMimeType(MimeTypes.getMediaMimeType(header.codecs))
        .setCodecs(header.codecs)
        .setAverageBitrate(level.bitrate)
        .setPeakBitrate(level.bitrate)
        .setLanguage(stream.language)
        // The first sound listed is the one a player starts with; the others are other languages or commentary.
        .setRoleFlags(if (!stream.video && main) C.ROLE_FLAG_MAIN else 0)
        .apply {
          if (stream.video) {
            setWidth(header.width ?: Format.NO_VALUE)
            setHeight(header.height ?: Format.NO_VALUE)
          } else {
            setChannelCount(level.channels ?: Format.NO_VALUE)
            setSampleRate(level.samplingRate ?: Format.NO_VALUE)
          }
        }
        .build()
      val segments = SegmentBase.SegmentTemplate(
        RangedUri("", 0L, 0L), // no init section: see SmoothRepresentation.initRef
        stream.timescale, timeline.originTicks, 0L, C.INDEX_UNSET.toLong(), C.TIME_UNSET, elements, 0L,
        null, UrlTemplate.compile(fragmentPattern(pattern, level)), C.TIME_UNSET, C.TIME_UNSET,
      )
      SmoothRepresentation(format, url, segments, InlineBytes(header.bytes), timeline, stream.video)
    }
  }

  /** `QualityLevels({bitrate})/Fragments(video={start time})` for one level, as the template the DASH index fills in. */
  private fun fragmentPattern(pattern: String, level: Level): String {
    val attributes = level.attributes.joinToString(",") { "${it.first}=${it.second}" }
    val filled = pattern
      .replace(",{CustomAttributes}", if (attributes.isEmpty()) "" else ",$attributes", ignoreCase = true)
      .replace("{CustomAttributes}", attributes, ignoreCase = true)
      .replace("{bitrate}", level.bitrate.toString(), ignoreCase = true)
    return filled.replace("$", "$$").replace(START_TIME, "\\\$Time\\\$")
  }

  // --- the document ---

  class Level(
    val fourCC: String?,
    val bitrate: Int,
    val codecPrivateData: ByteArray,
    val width: Int?,
    val height: Int?,
    val samplingRate: Int?,
    val channels: Int?,
    val nalLengthSize: Int,
  ) {
    val attributes = ArrayList<Pair<String, String>>()
  }

  class Stream(
    val index: Int,
    val type: String,
    val name: String?,
    val language: String?,
    val url: String?,
    val timescale: Long,
    val width: Int?,
    val height: Int?,
  ) {
    val video = type == "video"
    val audio = type == "audio"
    val levels = ArrayList<Level>()
    val starts = ArrayList<Long>()
    val durations = ArrayList<Long>()
  }

  private class Document(val streams: List<Stream>, val live: Boolean, val duration: Long?, val timescale: Long, val protected: Boolean)

  private fun read(text: String): Document {
    val parser = XmlPullParserFactory.newInstance().newPullParser()
    parser.setInput(StringReader(text))
    val streams = ArrayList<Stream>()
    var timescale = DEFAULT_TIMESCALE
    var duration: Long? = null
    var live = false
    var protected = false
    var stream: Stream? = null
    var level: Level? = null
    // A chunk may leave out its length (the next one's start says it) or its start (the last one's end does).
    var openStart: Long? = null
    var next = 0L

    fun closeOpen(at: Long?) {
      val start = openStart ?: return
      openStart = null
      val s = stream ?: return
      val length = (at ?: return) - start
      if (length > 0) {
        s.starts += start
        s.durations += length
      }
    }

    while (true) {
      when (parser.next()) {
        XmlPullParser.END_DOCUMENT -> return Document(streams, live, duration, timescale, protected)
        XmlPullParser.START_TAG -> when (parser.name) {
          "SmoothStreamingMedia" -> {
            timescale = parser.long("TimeScale")?.takeIf { it > 0 } ?: DEFAULT_TIMESCALE
            duration = parser.long("Duration")
            live = parser.text("IsLive").equals("true", ignoreCase = true)
          }
          "Protection" -> protected = true
          "StreamIndex" -> {
            stream = Stream(
              index = streams.size,
              type = parser.text("Type")?.lowercase().orEmpty(),
              name = parser.text("Name"),
              language = parser.text("Language"),
              url = parser.text("Url"),
              timescale = parser.long("TimeScale")?.takeIf { it > 0 } ?: timescale,
              width = parser.size("MaxWidth") ?: parser.size("DisplayWidth"),
              height = parser.size("MaxHeight") ?: parser.size("DisplayHeight"),
            ).also { streams += it }
            openStart = null
            next = 0L
          }
          "QualityLevel" -> {
            level = Level(
              // Older encoders name a sound by its wave format only: 255 is AAC.
              fourCC = parser.text("FourCC") ?: if (parser.long("AudioTag") == 255L) "AACL" else null,
              bitrate = parser.long("Bitrate")?.coerceIn(0, Int.MAX_VALUE.toLong())?.toInt() ?: 0,
              codecPrivateData = hex(parser.text("CodecPrivateData").orEmpty()),
              width = parser.size("MaxWidth") ?: parser.size("Width"),
              height = parser.size("MaxHeight") ?: parser.size("Height"),
              samplingRate = parser.size("SamplingRate"),
              channels = parser.size("Channels"),
              nalLengthSize = parser.long("NALUnitLengthField")?.toInt()?.takeIf { it in setOf(1, 2, 4) } ?: 4,
            ).also { stream?.levels?.add(it) }
          }
          "Attribute" -> {
            val name = parser.text("Name")
            val value = parser.text("Value")
            if (name != null && value != null) level?.attributes?.add(name to value)
          }
          "c" -> {
            val s = stream ?: continue
            val start = parser.long("t") ?: next
            closeOpen(start)
            val length = parser.long("d")?.takeIf { it > 0 }
            if (length == null) {
              openStart = start
              next = start
            } else {
              val repeat = (parser.long("r") ?: 1L).coerceAtLeast(1L)
              next = start
              for (i in 0 until repeat) {
                // A list this long is not a manifest; the planner refuses it by its count.
                if (s.starts.size >= MAX_CHUNKS) break
                s.starts += next
                s.durations += length
                next += length
              }
            }
          }
        }
        XmlPullParser.END_TAG -> when (parser.name) {
          "QualityLevel" -> level = null
          "StreamIndex" -> {
            val s = stream
            if (s != null) closeOpen(duration?.takeIf { it > 0 }?.let { Util.scaleLargeTimestamp(it, s.timescale, timescale) })
            stream = null
          }
        }
      }
    }
  }

  private fun XmlPullParser.text(name: String): String? = getAttributeValue(null, name)?.trim()?.takeIf { it.isNotEmpty() }

  private fun XmlPullParser.long(name: String): Long? = text(name)?.toLongOrNull()

  private fun XmlPullParser.size(name: String): Int? = long(name)?.takeIf { it in 1..0xFFFFFF }?.toInt()

  private fun hex(text: String): ByteArray {
    if (text.length % 2 != 0 || text.any { Character.digit(it, 16) < 0 }) return ByteArray(0)
    return ByteArray(text.length / 2) { ((Character.digit(text[it * 2], 16) shl 4) or Character.digit(text[it * 2 + 1], 16)).toByte() }
  }

  private const val DEFAULT_TIMESCALE = 10_000_000L
  private const val MAX_CHUNKS = 500_000
  private val PRESENTATION = Regex("""\.isml?/?$""", RegexOption.IGNORE_CASE)
  private val MANIFEST = Regex("""\.isml?/manifest$""", RegexOption.IGNORE_CASE)
  private val START_TIME = Regex("""\{start[ _]time\}""", RegexOption.IGNORE_CASE)
}
