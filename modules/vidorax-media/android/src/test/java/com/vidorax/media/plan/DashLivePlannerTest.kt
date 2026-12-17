package com.vidorax.media.plan

import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.UrlPolicy
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * F6 for DASH: a live MPD (`type="dynamic"`) planned for recording through real Media3 parsing and real HTTP — the
 * quality picked, the separate sound, the segments available now worked out from the clock, the same numbers for the
 * same segments on every reload, and the end of the stream when the manifest turns static.
 */
@RunWith(RobolectricTestRunner::class)
class DashLivePlannerTest {
  private lateinit var server: MockWebServer
  private val routes = ConcurrentHashMap<String, () -> MockResponse>()
  private val http = HttpClient.create(cookies = { null }, urlPolicy = UrlPolicy.ALLOW_ALL)
  private val planner = DashPlanner(http)
  private val hls = HlsPlanner(http)
  private val context = RequestContext("VidoraX-Test-UA", "https://page.example/live", null, emptyMap(), useCookies = false)

  @Before fun setUp() {
    server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse =
        routes[request.requestUrl!!.encodedPath]?.invoke() ?: MockResponse().setResponseCode(404)
    }
    server.start()
  }

  @After fun tearDown() { runCatching { server.shutdown() } }

  private fun url(path: String) = server.url(path).toString()

  private fun serve(path: String, body: () -> String) {
    routes[path] = { MockResponse().setHeader("Content-Type", "application/dash+xml").setBody(body().trim()) }
  }

  private fun iso(ms: Long): String =
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))

  /**
   * A live stream that started [secondsAgo] ago: 2 s segments, 30 s of time shift, two qualities and separate sound.
   * Static (the stream ended, as a server says it): the same timeline with its length, [secondsAgo].
   */
  private fun templateLive(secondsAgo: Long, type: String = "dynamic") = """
    <?xml version="1.0" encoding="UTF-8"?>
    <MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="$type" availabilityStartTime="${iso(System.currentTimeMillis() - secondsAgo * 1000)}"
         ${if (type == "dynamic") "minimumUpdatePeriod=\"PT2S\" timeShiftBufferDepth=\"PT30S\"" else "mediaPresentationDuration=\"PT${secondsAgo}S\""}
         minBufferTime="PT2S" profiles="urn:mpeg:dash:profile:isoff-live:2011">
      <Period id="p0" start="PT0S">
        <AdaptationSet mimeType="video/mp4" contentType="video" segmentAlignment="true">
          <SegmentTemplate timescale="1000" duration="2000" startNumber="1" initialization="%RepresentationID%/init.mp4" media="%RepresentationID%/%Number%.m4s"/>
          <Representation id="v-360" bandwidth="800000" width="640" height="360" codecs="avc1.42c01e"/>
          <Representation id="v-720" bandwidth="2500000" width="1280" height="720" codecs="avc1.64001f"/>
        </AdaptationSet>
        <AdaptationSet mimeType="audio/mp4" contentType="audio" lang="en">
          <SegmentTemplate timescale="1000" duration="2000" startNumber="1" initialization="%RepresentationID%/init.mp4" media="%RepresentationID%/%Number%.m4s"/>
          <Representation id="a-128" bandwidth="128000" codecs="mp4a.40.2" audioSamplingRate="48000"/>
        </AdaptationSet>
      </Period>
    </MPD>
  """.replace('%', '$')

  private fun ready(result: HlsPlanResult): HlsPlan {
    if (result is HlsPlanResult.Refused) fail("expected a plan, got ${result.failure}")
    return (result as HlsPlanResult.Ready).plan
  }

  private fun segmentNumber(url: String) = url.substringAfterLast('/').substringBefore('.').toLong()

  // ---------- planning ----------

  @Test fun aLiveManifestIsPlannedForRecordingWithTheBestQualityAndItsSeparateSound() {
    serve("/live/stream.mpd") { templateLive(secondsAgo = 100) }

    val plan = ready(runBlocking { planner.planLive(url("/live/stream.mpd"), context, null) })

    assertNotNull("a live plan", plan.live)
    assertEquals(DashLiveTrack(url("/live/stream.mpd"), video = true, representationId = "v-720"), plan.dashLive)
    assertEquals("v-720", plan.selected?.id)
    assertEquals(listOf(720, 360), plan.variants.map { it.height })
    val audio = checkNotNull(plan.audio) { "the separate sound is recorded beside the picture" }
    assertEquals(DashLiveTrack(url("/live/stream.mpd"), video = false, representationId = "a-128"), audio.dashLive)
    assertEquals("a-128", plan.audioInfo?.id)
    // 100 s in, 2 s segments numbered from 1: segment 50 ends at 100 s, the newest complete one (a moment either way).
    val last = segmentNumber(plan.segments.last().media.url)
    assertTrue("newest complete segment, got $last", last in 48..51)
    assertTrue("only what the 30 s time shift keeps: ${plan.segments.size}", plan.segments.size in 13..16)
    assertEquals(url("/live/v-720/init.mp4"), plan.inits.single().url)
    assertEquals(2_000_000L, plan.live!!.targetDurationUs)
    val probe = HlsPlanner.toProbeResult(plan)
    assertEquals(com.vidorax.media.model.SourceKind.LIVE, probe.kind)
    assertEquals("application/dash+xml", probe.contentType)
    assertTrue(probe.mergesAudio)
  }

  @Test fun thePickedQualityIsTheOneRecorded() {
    serve("/live/stream.mpd") { templateLive(secondsAgo = 100) }

    val plan = ready(runBlocking { planner.planLive(url("/live/stream.mpd"), context, VariantChoice(videoId = "v-360", audioId = null, maxHeight = null)) })

    assertEquals("v-360", plan.dashLive?.representationId)
    assertTrue(plan.segments.last().media.url.contains("/v-360/"))
  }

  @Test fun aStaticManifestIsNotALiveStream() {
    serve("/vod/stream.mpd") { templateLive(secondsAgo = 100, type = "static") }

    val result = runBlocking { planner.planLive(url("/vod/stream.mpd"), context, null) }

    assertTrue(result is HlsPlanResult.Refused)
    assertEquals(DashPlanner.NOT_LIVE, (result as HlsPlanResult.Refused).failure.message)
  }

  @Test fun aProtectedLiveManifestIsRefusedAsDrm() {
    serve("/live/drm.mpd") {
      templateLive(secondsAgo = 100).replace(
        "<AdaptationSet mimeType=\"video/mp4\"",
        "<AdaptationSet mimeType=\"video/mp4\"><ContentProtection schemeIdUri=\"urn:mpeg:dash:mp4protection:2011\" value=\"cenc\"/></AdaptationSet><AdaptationSet mimeType=\"video/mp4\"",
      )
    }

    val result = runBlocking { planner.planLive(url("/live/drm.mpd"), context, null) }

    assertEquals(ProbeFailure.DRM_PROTECTED, (result as HlsPlanResult.Refused).failure.reason)
  }

  // ---------- the window ----------

  @Test fun reloadsKeepEachSegmentsNumberAndTheEndOfTheStreamEndsTheWindow() = runBlocking {
    var type = "dynamic"
    serve("/live/stream.mpd") { templateLive(secondsAgo = 100, type = type) }
    val plan = ready(planner.planLive(url("/live/stream.mpd"), context, null))
    val numbering = DashLiveNumbering()

    val first = planner.liveWindow(plan.dashLive!!, context, numbering)
    val second = planner.liveWindow(plan.dashLive!!, context, numbering)

    assertFalse(first.ended)
    val firstByUrl = first.segments.associate { it.media.url to it.sequence }
    for (segment in second.segments) {
      firstByUrl[segment.media.url]?.let { assertEquals("same segment, same number: ${segment.media.url}", it, segment.sequence) }
    }
    assertEquals("numbers follow the manifest's order", first.segments.map { it.sequence }, first.segments.map { it.sequence }.sorted())
    assertEquals(url("/live/v-720/init.mp4"), first.segments.first().init?.url)

    type = "static"
    // The stream ended: the manifest lists the whole timeline with its length; the segments already seen keep their numbers.
    val ended = planner.liveWindow(plan.dashLive!!, context, numbering)
    assertTrue("the manifest turned static: the stream ended", ended.ended)
    val lastSeen = first.segments.last()
    assertEquals(lastSeen.sequence, ended.segments.single { it.media.url == lastSeen.media.url }.sequence)
  }

  @Test fun aRepresentationThatLeavesTheManifestEndsTheRecordingWithARefusal() = runBlocking {
    var body = templateLive(secondsAgo = 100)
    serve("/live/stream.mpd") { body }
    val plan = ready(planner.planLive(url("/live/stream.mpd"), context, null))
    body = body.replace("id=\"v-720\"", "id=\"v-1080\"")

    try {
      planner.liveWindow(plan.dashLive!!, context, DashLiveNumbering())
      fail("the representation is gone")
    } catch (e: com.vidorax.media.net.MediaRefusedException) {
      assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, e.reason)
    }
  }

  // ---------- numbering ----------

  @Test fun numbersStayWithTheirSegmentsWhenATimelineSlides() {
    val numbering = DashLiveNumbering()
    val s = 1_000_000L

    assertEquals(listOf(0L, 1L, 2L, 3L), numbering.number(listOf(0, 2 * s, 4 * s, 6 * s), List(4) { 2 * s }))
    // The window slid by two segments (a timeline whose startNumber did not move): the same segments keep their numbers.
    assertEquals(listOf(2L, 3L, 4L, 5L), numbering.number(listOf(4 * s, 6 * s, 8 * s, 10 * s), List(4) { 2 * s }))
    // Nothing in common (the recording fell behind): the four segments between 12 s and 20 s are skipped in the numbers.
    assertEquals(listOf(10L, 11L), numbering.number(listOf(20 * s, 22 * s), List(2) { 2 * s }))
    // An old window again: old numbers, never appended twice.
    assertEquals(listOf(0L, 1L), numbering.number(listOf(0, 2 * s), List(2) { 2 * s }))
  }

  @Test fun aMillisecondOfRoundingIsTheSameSegment() {
    val numbering = DashLiveNumbering()
    numbering.number(listOf(1_000_000L, 3_000_000L), listOf(2_000_000L, 2_000_000L))
    assertEquals(listOf(1L, 2L), numbering.number(listOf(3_000_400L, 5_000_000L), listOf(2_000_000L, 2_000_000L)))
  }

  // ---------- HLS or DASH ----------

  @Test fun aLinkNamedLikeAnMpdOrAnsweringWithOneIsPlannedAsDash() = runBlocking {
    serve("/live/stream.mpd") { templateLive(secondsAgo = 100) }
    serve("/live/stream") { templateLive(secondsAgo = 100) }

    val named = ready(LivePlans.plan(hls, planner, url("/live/stream.mpd"), context, null))
    val unnamed = ready(LivePlans.plan(hls, planner, url("/live/stream"), context, null))

    assertNotNull(named.dashLive)
    assertNotNull("an extensionless link answering with an MPD", unnamed.dashLive)
    assertTrue(LivePlans.looksLikeDash("https://cdn.example/x/Manifest.MPD?token=1"))
    assertTrue(LivePlans.looksLikeDash("https://cdn.example/x.ism/manifest(format=mpd-time-cmaf)"))
    assertFalse(LivePlans.looksLikeDash("https://cdn.example/x/index.m3u8"))
  }

  @Test fun aLinkThatIsNeitherKeepsThePlaylistVerdict() = runBlocking {
    routes["/live/page"] = { MockResponse().setHeader("Content-Type", "text/html").setBody("<!doctype html><html><body>hi</body></html>") }

    val result = LivePlans.plan(hls, planner, url("/live/page"), context, null)

    assertEquals(HlsPlanner.NOT_A_PLAYLIST, (result as HlsPlanResult.Refused).failure.message)
  }

  // ---------- the server's clock ----------

  @Test fun theServersDateCorrectsAPhoneClockThatIsOff() {
    val serverMs = 1_765_792_800_000L // a whole second
    val date = SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US).apply { timeZone = TimeZone.getTimeZone("GMT") }.format(Date(serverMs))

    assertEquals(10_000L, DashPlanner.clockOffsetMs(date, nowMs = serverMs - 10_000))
    assertEquals(-60_000L, DashPlanner.clockOffsetMs(date, nowMs = serverMs + 60_000))
    assertEquals("within a second or so the phone's clock is kept", 0L, DashPlanner.clockOffsetMs(date, nowMs = serverMs + 900))
    assertEquals(0L, DashPlanner.clockOffsetMs(null))
    assertEquals(0L, DashPlanner.clockOffsetMs("not a date"))
  }
}
