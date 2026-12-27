package com.vidorax.media.plan

import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.VariantChoice
import java.util.TreeMap
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * F6 for DASH: the representation a live recording follows. A live MPD (`type="dynamic"`) has no playlist of its own
 * per track: the segments available now are worked out from the manifest and the clock each time the window is read
 * ([DashPlanner.liveWindow]), for this representation in every period that lists it.
 */
internal data class DashLiveTrack(
  /** The MPD URL after redirects. */
  val manifestUrl: String,
  /** The picture, else the separate sound. */
  val video: Boolean,
  /** The representation's id ([DashPlanner] names one without an id by its position). */
  val representationId: String,
)

/**
 * Numbers a live DASH window's segments the same way on every reload, for the recorder, which appends by sequence:
 * a segment keeps the number it had (found again by its start time), new ones follow on. Segment numbers from the
 * manifest itself are not used: a `SegmentTimeline` that slides without updating `startNumber` renumbers every
 * segment on each reload, and several periods each count from their own start. When a reload shares no segment with
 * the last one (the recording fell behind the whole window), the numbers skip as many segments as the time between
 * them holds, so the recorder counts them as missed.
 */
internal class DashLiveNumbering {
  private val known = TreeMap<Long, Long>()
  private var lastSequence: Long? = null
  private var lastEndUs: Long? = null

  /** [startsUs] (the segments' start times on one clock, in order) with their [durationsUs] → their sequence numbers. */
  @Synchronized
  fun number(startsUs: List<Long>, durationsUs: List<Long>): List<Long> {
    require(startsUs.size == durationsUs.size)
    if (startsUs.isEmpty()) return emptyList()
    var anchorIndex = startsUs.indexOfFirst { lookup(it) != null }
    val anchorSequence: Long
    if (anchorIndex >= 0) {
      anchorSequence = lookup(startsUs[anchorIndex])!!
    } else {
      anchorIndex = 0
      val previous = lastSequence
      val previousEnd = lastEndUs
      anchorSequence = if (previous == null || previousEnd == null) {
        0L
      } else {
        val positive = durationsUs.filter { it > 0 }
        val averageUs = if (positive.isEmpty()) DEFAULT_SEGMENT_US.toDouble() else positive.average()
        // Negative when the window is older than what was numbered (those are then never appended again).
        previous + 1 + ((startsUs[0] - previousEnd) / averageUs).roundToLong()
      }
    }
    val numbers = startsUs.indices.map { anchorSequence + (it - anchorIndex) }
    for (i in startsUs.indices) known[startsUs[i]] = numbers[i]
    while (known.size > MAX_KNOWN) known.pollFirstEntry()
    val last = numbers.last()
    if (lastSequence == null || last > lastSequence!!) {
      lastSequence = last
      lastEndUs = startsUs.last() + durationsUs.last().coerceAtLeast(0)
    }
    return numbers
  }

  /** The number of the segment that starts at [startUs] (a millisecond of rounding either way). */
  private fun lookup(startUs: Long): Long? {
    val entry = known.floorEntry(startUs + TOLERANCE_US) ?: return null
    return entry.value.takeIf { abs(entry.key - startUs) <= TOLERANCE_US }
  }

  companion object {
    private const val TOLERANCE_US = 1_000L
    private const val MAX_KNOWN = 1_024
    private const val DEFAULT_SEGMENT_US = 2_000_000L
  }
}

/**
 * F6: plans a live stream for recording, HLS or DASH. A link is DASH when the caller knows it is ([dashHint]), when
 * it is named like an MPD, or when it answers with one instead of a playlist.
 */
internal object LivePlans {
  suspend fun plan(
    hls: HlsPlanner,
    dash: DashPlanner?,
    url: String,
    context: RequestContext,
    choice: VariantChoice?,
    dashHint: Boolean = false,
  ): HlsPlanResult {
    if (dash == null) return hls.planLive(url, context, choice)
    if (dashHint || looksLikeDash(url)) return dash.planLive(url, context, choice)
    val result = hls.planLive(url, context, choice)
    if (result is HlsPlanResult.Refused && result.failure.message == HlsPlanner.NOT_A_PLAYLIST) {
      val asDash = dash.planLive(url, context, choice)
      // Not an MPD either: the playlist verdict stands.
      if (asDash is HlsPlanResult.Refused && asDash.failure.message == DashPlanner.NOT_A_MANIFEST) return result
      return asDash
    }
    return result
  }

  /** `….mpd`, a `format=mpd` query/segment (Smooth/Unified Streaming style), or a Smooth Streaming manifest. */
  fun looksLikeDash(url: String): Boolean {
    val lower = url.lowercase()
    return lower.substringBefore('#').substringBefore('?').endsWith(".mpd") || "format=mpd" in lower || SmoothStreaming.looksLikeManifest(url)
  }
}
