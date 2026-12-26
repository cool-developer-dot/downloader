package com.vidorax.media.plan

import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.UrlPolicy
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The DASH planner through real Media3 parsing and real HTTP (MockWebServer): which manifests the engine can finish
 * without muxing, which representation it would download, and the truthful reason for everything else.
 */
@RunWith(RobolectricTestRunner::class)
class DashPlannerTest {
  private lateinit var server: MockWebServer
  private val routes = ConcurrentHashMap<String, () -> MockResponse>()
  private val requests = CopyOnWriteArrayList<RecordedRequest>()
  private val http = HttpClient.create(cookies = { null }, urlPolicy = UrlPolicy.ALLOW_ALL)
  private val planner = DashPlanner(http)

  private val context = RequestContext("VidoraX-Test-UA", "https://page.example/watch/1", null, emptyMap(), useCookies = false)

  @Before fun setUp() {
    server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        requests += request
        return routes[request.requestUrl!!.encodedPath]?.invoke() ?: MockResponse().setResponseCode(404)
      }
    }
    server.start()
  }

  @After fun tearDown() { runCatching { server.shutdown() } }

  private fun manifest(path: String, body: String) {
    // trim(), not trimIndent(): the XML declaration must be the first thing in the document.
    routes[path] = { MockResponse().setHeader("Content-Type", "application/dash+xml").setBody(body.trim()) }
  }

  private fun url(path: String) = server.url(path).toString()

  private fun plan(path: String, choice: VariantChoice? = null) = runBlocking { planner.plan(url(path), context, choice) }

  private fun ready(result: DashPlanResult): DashPlan {
    if (result is DashPlanResult.Refused) fail("expected a plan, got ${result.failure}")
    return (result as DashPlanResult.Ready).plan
  }

  private fun refused(result: DashPlanResult, reason: ProbeFailure): String? {
    if (result !is DashPlanResult.Refused) fail("expected $reason, got a plan")
    result as DashPlanResult.Refused
    assertEquals(reason, result.failure.reason)
    return result.failure.message
  }

  private fun mpd(period: String, attrs: String = """type="static" mediaPresentationDuration="PT10S"""") = """
    <?xml version="1.0" encoding="UTF-8"?>
    <MPD xmlns="urn:mpeg:dash:schema:mpd:2011" $attrs minBufferTime="PT2S" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011">
      $period
    </MPD>
  """

  private fun rep(id: String, width: Int, height: Int, bandwidth: Int, codecs: String, file: String = "$id.mp4") = """
    <Representation id="$id" bandwidth="$bandwidth" width="$width" height="$height" codecs="$codecs">
      <BaseURL>$file</BaseURL>
      <SegmentBase indexRange="700-800"><Initialization range="0-699"/></SegmentBase>
    </Representation>
  """

  private val muxed360 = rep("av-360", 640, 360, 800_000, "avc1.42c01e,mp4a.40.2")
  private val muxed720 = rep("av-720", 1280, 720, 2_500_000, "avc1.64001f,mp4a.40.2")
  private val muxed1080 = rep("av-1080", 1920, 1080, 5_000_000, "avc1.640028,mp4a.40.2")
  private val audioSet = """
    <AdaptationSet mimeType="audio/mp4" contentType="audio" lang="en">
      <Representation id="a-128" bandwidth="128000" codecs="mp4a.40.2" audioSamplingRate="48000">
        <BaseURL>a-128.m4a</BaseURL>
        <SegmentBase indexRange="600-700"><Initialization range="0-599"/></SegmentBase>
      </Representation>
    </AdaptationSet>
  """

  private fun videoSet(vararg reps: String, attrs: String = """mimeType="video/mp4" contentType="video"""") =
    "<AdaptationSet $attrs>${reps.joinToString("")}</AdaptationSet>"

  // ---------- downloadable ----------

  @Test fun aMuxedSingleFileRepresentationIsDownloadable() {
    manifest("/dash/muxed.mpd", mpd("<Period>${videoSet(muxed360)}</Period>"))

    val plan = ready(plan("/dash/muxed.mpd"))

    assertEquals(url("/dash/av-360.mp4"), plan.mediaUrl)
    assertEquals(url("/dash/muxed.mpd"), plan.manifestUrl)
    assertEquals("av-360", plan.selected.id)
    assertEquals(360, plan.selected.height)
    assertEquals(false, plan.selected.needsAudioMux)
    assertEquals(10_000L, plan.durationMs)
    assertEquals("mp4a.40.2", plan.audio?.codec)
    assertEquals(listOf("av-360"), plan.variants.map { it.id })
    assertEquals("only the manifest was fetched: media bytes are the probe's business", 1, requests.size)
  }

  @Test fun multiQualityDashListsEveryDownloadableRepresentationBestFirstAndSelectsExactly() {
    manifest("/dash/multi.mpd", mpd("<Period>${videoSet(muxed360, muxed1080, muxed720)}</Period>"))

    val best = ready(plan("/dash/multi.mpd"))
    assertEquals(listOf("av-1080", "av-720", "av-360"), best.variants.map { it.id })
    assertEquals("av-1080", best.selected.id)
    assertEquals("bandwidth × duration", 5_000_000L / 8 * 10, best.selected.estimatedBytes)

    assertEquals("av-720", ready(plan("/dash/multi.mpd", VariantChoice(null, null, 720))).selected.id)
    assertEquals("av-360", ready(plan("/dash/multi.mpd", VariantChoice(null, null, 480))).selected.id)
    val picked = ready(plan("/dash/multi.mpd", VariantChoice("av-360", null, null)))
    assertEquals("av-360", picked.selected.id)
    assertEquals(url("/dash/av-360.mp4"), picked.mediaUrl)
    assertEquals("below every quality: the smallest", "av-360", ready(plan("/dash/multi.mpd", VariantChoice(null, null, 144))).selected.id)
  }

  @Test fun aTrickModeSetIsASeekAidNotAQuality() {
    val trick = """
      <AdaptationSet id="9" mimeType="video/mp4" contentType="video">
        <EssentialProperty schemeIdUri="http://dashif.org/guidelines/trickmode" value="1"/>
        ${rep("trick-1080", 1920, 1080, 90_000, "avc1.640028")}
      </AdaptationSet>
    """
    manifest("/dash/trick.mpd", mpd("<Period>${videoSet(muxed360, muxed720, attrs = "id=\"1\" mimeType=\"video/mp4\" contentType=\"video\"")}$trick</Period>"))

    val plan = ready(plan("/dash/trick.mpd"))
    assertEquals("keyframes only: never listed or picked", listOf("av-720", "av-360"), plan.variants.map { it.id })
    assertEquals("av-720", plan.selected.id)
  }

  @Test fun videoInAManifestWithoutAnyAudioIsDownloadableAsIs() {
    val silent = rep("v-720", 1280, 720, 2_000_000, "avc1.64001f")
    manifest("/dash/silent.mpd", mpd("<Period>${videoSet(silent)}</Period>"))

    val plan = ready(plan("/dash/silent.mpd"))

    assertEquals("v-720", plan.selected.id)
    assertNull("no audio is claimed", plan.audio)
  }

  @Test fun codecsAndBaseUrlsAreInheritedFromTheManifestTree() {
    val body = mpd(
      """
      <BaseURL>https://cdn.example.com/media/</BaseURL>
      <Period>
        <AdaptationSet mimeType="video/mp4" contentType="video" codecs="avc1.4d401f,mp4a.40.2">
          <Representation id="r1" bandwidth="1000000" width="854" height="480"><BaseURL>clip-480.mp4</BaseURL></Representation>
        </AdaptationSet>
      </Period>
      """,
    )
    manifest("/dash/inherit.mpd", body)

    val plan = ready(plan("/dash/inherit.mpd"))

    assertEquals("https://cdn.example.com/media/clip-480.mp4", plan.mediaUrl)
    assertNotNull("codecs on the AdaptationSet say the file is muxed", plan.audio)
  }

  @Test fun aVideoOnlyRepresentationGetsTheSeparateAudioMergedInAndAMuxedOneKeepsItsOwn() {
    val videoOnly = rep("v-1080", 1920, 1080, 6_000_000, "avc1.640028")
    manifest("/dash/mixed.mpd", mpd("<Period>${videoSet(muxed720, videoOnly)}$audioSet</Period>"))

    val best = ready(plan("/dash/mixed.mpd"))
    assertEquals("the best quality: its sound comes from the audio adaptation set", "v-1080", best.selected.id)
    assertEquals(listOf("v-1080", "av-720"), best.variants.map { it.id })
    assertEquals("a-128", best.audioTrack?.representationId)
    assertEquals(DashTrackSource.File(url("/dash/a-128.m4a")), best.audioTrack?.source)
    assertNull("two files to merge: no single file to download", best.mediaUrl)

    val muxed = ready(plan("/dash/mixed.mpd", VariantChoice("av-720", null, null)))
    assertNull("the muxed file carries its own sound", muxed.audioTrack)
    assertEquals(url("/dash/av-720.mp4"), muxed.mediaUrl)
  }

  @Test fun separateVideoAndAudioFilesAreMerged() {
    val v360 = rep("v-360", 640, 360, 700_000, "avc1.42c01e")
    val v720 = rep("v-720", 1280, 720, 2_000_000, "avc1.64001f")
    manifest("/dash/split.mpd", mpd("<Period>${videoSet(v360, v720)}$audioSet</Period>"))

    val plan = ready(plan("/dash/split.mpd"))
    assertEquals("v-720", plan.selected.id)
    assertEquals(DashTrackSource.File(url("/dash/v-720.mp4")), plan.video.source)
    assertEquals(DashTrackSource.File(url("/dash/a-128.m4a")), plan.audioTrack?.source)
    assertEquals("mp4a.40.2", plan.audio?.codec)
    val picked = ready(plan("/dash/split.mpd", VariantChoice("v-360", "a-128", null)))
    assertEquals("the chosen quality, exactly", "v-360", picked.selected.id)
    assertEquals("a-128", picked.audioTrack?.representationId)
  }

  @Test fun segmentedSeparateAudioAndVideoArePlannedSegmentBySegment() {
    val body = mpd(
      """
      <Period>
        <AdaptationSet mimeType="video/mp4" contentType="video" segmentAlignment="true">
          <SegmentTemplate timescale="1000" duration="2000" initialization="${'$'}RepresentationID${'$'}/init.mp4" media="${'$'}RepresentationID${'$'}/${'$'}Number${'$'}.m4s" startNumber="1"/>
          <Representation id="v1" bandwidth="1500000" width="1280" height="720" codecs="avc1.64001f"/>
        </AdaptationSet>
        <AdaptationSet mimeType="audio/mp4" contentType="audio">
          <SegmentTemplate timescale="1000" duration="2000" initialization="${'$'}RepresentationID${'$'}/init.mp4" media="${'$'}RepresentationID${'$'}/${'$'}Number${'$'}.m4s" startNumber="1"/>
          <Representation id="a1" bandwidth="128000" codecs="mp4a.40.2"/>
        </AdaptationSet>
      </Period>
      """,
    )
    manifest("/dash/segmented-split.mpd", body)

    val plan = ready(plan("/dash/segmented-split.mpd"))
    val video = (plan.video.source as DashTrackSource.Segments).plan
    assertEquals(listOf(url("/dash/v1/init.mp4")), video.inits.map { it.url })
    assertEquals((1..5).map { url("/dash/v1/$it.m4s") }, video.segments.map { it.media.url })
    assertEquals(10_000_000L, video.durationUs)
    val audio = (plan.audioTrack!!.source as DashTrackSource.Segments).plan
    assertEquals((1..5).map { url("/dash/a1/$it.m4s") }, audio.segments.map { it.media.url })
    assertTrue("each track has its own resume identity", video.fingerprint != audio.fingerprint)
  }

  @Test fun segmentedMuxedDashIsReassembledFromItsSegments() {
    val body = mpd(
      """
      <Period>
        <AdaptationSet mimeType="video/mp4" contentType="video">
          <SegmentTemplate timescale="1000" duration="2000" initialization="init.mp4" media="seg-${'$'}Number${'$'}.m4s" startNumber="1"/>
          <Representation id="av" bandwidth="1500000" width="1280" height="720" codecs="avc1.64001f,mp4a.40.2"/>
        </AdaptationSet>
      </Period>
      """,
    )
    manifest("/dash/segmented.mpd", body)

    val plan = ready(plan("/dash/segmented.mpd"))
    assertNull(plan.audioTrack)
    val video = (plan.video.source as DashTrackSource.Segments).plan
    assertEquals(5, video.segments.size)
    assertEquals(url("/dash/seg-1.m4s"), video.segments.first().media.url)
    assertTrue(video.segments.all { it.initIndex == 0 })
  }

  @Test fun anAudioOnlyManifestIsPlannedAsTheAudioFileItIs() {
    manifest("/dash/audio.mpd", mpd("<Period>$audioSet</Period>"))
    val plan = ready(plan("/dash/audio.mpd"))
    assertTrue(plan.audioOnly)
    assertEquals(url("/dash/a-128.m4a"), plan.mediaUrl)
    assertNull(plan.audioTrack)
    assertTrue("no resolutions are offered", plan.variants.isEmpty())
    assertEquals("a-128", plan.audio?.id)
  }

  @Test fun anAudioOnlyManifestInWebmSegmentsIsRefusedByName() {
    manifest(
      "/dash/audio-webm.mpd",
      mpd(
        """<Period><AdaptationSet mimeType="audio/webm" contentType="audio"><SegmentTemplate timescale="1000" duration="2000" initialization="i.webm" media="s${'$'}Number${'$'}.webm" startNumber="1"/><Representation id="o" bandwidth="64000" codecs="opus"/></AdaptationSet></Period>""",
      ),
    )
    assertEquals("audio-only DASH in audio/webm segments is not supported", refused(plan("/dash/audio-webm.mpd"), ProbeFailure.UNSUPPORTED_FORMAT))
  }

  private fun segmentedVideo(id: String, codecs: String = "avc1.64001f", init: String = "init.mp4", pto: Long = 0, start: Int = 1, bandwidth: Int = 800_000) = """
    <AdaptationSet mimeType="video/mp4" contentType="video">
      <SegmentTemplate timescale="1000" duration="2000" presentationTimeOffset="$pto" initialization="$init" media="$id-${'$'}Number${'$'}.m4s" startNumber="$start"/>
      <Representation id="$id" bandwidth="$bandwidth" width="640" height="360" codecs="$codecs"/>
    </AdaptationSet>
  """

  @Test fun periodsThatContinueEachOtherAreJoinedIntoOneSegmentList() {
    // Period 2's media time (PTO 4 s) picks up exactly where period 1's (0..4 s) ended: one stream.
    manifest(
      "/dash/joined.mpd",
      mpd(
        """<Period id="1" duration="PT4S">${segmentedVideo("v", pto = 0, start = 1)}</Period><Period id="2" duration="PT4S">${segmentedVideo("v", pto = 4000, start = 3)}</Period>""",
        """type="static" mediaPresentationDuration="PT8S"""",
      ),
    )
    val plan = ready(plan("/dash/joined.mpd"))
    val segments = (plan.video.source as DashTrackSource.Segments).plan
    assertEquals(4, segments.segments.size)
    assertEquals(1, segments.inits.size)
    assertTrue(segments.segments.all { it.initIndex == 0 })
    assertEquals(8_000_000L, segments.durationUs)
    assertEquals(8_000L, plan.durationMs)
    assertEquals(
      listOf("v-1.m4s", "v-2.m4s", "v-3.m4s", "v-4.m4s"),
      segments.segments.map { it.media.url.substringAfterLast('/') },
    )
  }

  @Test fun aGapBetweenPeriodsIsRefusedNamingTheGap() {
    manifest(
      "/dash/gap.mpd",
      mpd(
        """<Period duration="PT4S">${segmentedVideo("v", pto = 0, start = 1)}</Period><Period duration="PT4S">${segmentedVideo("v", pto = 9000, start = 3)}</Period>""",
        """type="static" mediaPresentationDuration="PT8S"""",
      ),
    )
    val why = refused(plan("/dash/gap.mpd"), ProbeFailure.UNSUPPORTED_FORMAT)!!
    assertTrue(why, why.startsWith("period 2 starts 5000 ms after the previous one's video media ended"))
  }

  @Test fun aPeriodWithAnotherInitSectionIsRefusedNamingIt() {
    manifest(
      "/dash/init.mpd",
      mpd(
        """<Period duration="PT4S">${segmentedVideo("v", init = "a.mp4")}</Period><Period duration="PT4S">${segmentedVideo("v", init = "b.mp4", pto = 4000, start = 3)}</Period>""",
        """type="static" mediaPresentationDuration="PT8S"""",
      ),
    )
    val why = refused(plan("/dash/init.mpd"), ProbeFailure.UNSUPPORTED_FORMAT)!!
    assertTrue(why, why.contains("period 2 has a different video init section"))
  }

  @Test fun aPeriodWithOtherCodecsOrOtherRepresentationsIsRefused() {
    manifest(
      "/dash/codecs.mpd",
      mpd(
        """<Period duration="PT4S">${segmentedVideo("v", codecs = "avc1.64001f")}</Period><Period duration="PT4S">${segmentedVideo("v", codecs = "hvc1.1.6.L93", pto = 4000, start = 3)}</Period>""",
        """type="static" mediaPresentationDuration="PT8S"""",
      ),
    )
    assertEquals("the periods do not share a video representation (different ids or codecs)", refused(plan("/dash/codecs.mpd"), ProbeFailure.UNSUPPORTED_FORMAT))
    manifest(
      "/dash/ids.mpd",
      mpd(
        """<Period duration="PT4S">${segmentedVideo("v")}</Period><Period duration="PT4S">${segmentedVideo("other", pto = 4000, start = 3)}</Period>""",
        """type="static" mediaPresentationDuration="PT8S"""",
      ),
    )
    assertEquals("the periods do not share a video representation (different ids or codecs)", refused(plan("/dash/ids.mpd"), ProbeFailure.UNSUPPORTED_FORMAT))
  }

  @Test fun severalPeriodsOfSingleFilesCannotBeJoined() {
    manifest(
      "/dash/periods.mpd",
      mpd("""<Period id="ad" duration="PT5S">${videoSet(muxed360)}</Period><Period id="main" duration="PT5S">${videoSet(muxed360)}</Period>"""),
    )
    assertEquals("multi-period DASH whose representations are single files cannot be joined", refused(plan("/dash/periods.mpd"), ProbeFailure.UNSUPPORTED_FORMAT))
  }

  @Test fun aLiveManifestIsLive() {
    manifest(
      "/dash/live.mpd",
      mpd(
        "<Period start=\"PT0S\">${videoSet(muxed360)}</Period>",
        attrs = """type="dynamic" availabilityStartTime="2026-01-01T00:00:00Z" minimumUpdatePeriod="PT2S"""",
      ),
    )
    refused(plan("/dash/live.mpd"), ProbeFailure.LIVE_UNSUPPORTED)
  }

  @Test fun aMalformedManifestIsUnsupportedNotTransient() {
    manifest("/dash/broken.mpd", """<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period><AdaptationSet""")
    refused(plan("/dash/broken.mpd"), ProbeFailure.UNSUPPORTED_FORMAT)
  }

  @Test fun anHtmlPageIsNotMedia() {
    routes["/dash/page.mpd"] = { MockResponse().setHeader("Content-Type", "text/html").setBody("<!doctype html><html><body>Sign in</body></html>") }
    refused(plan("/dash/page.mpd"), ProbeFailure.NOT_MEDIA)
  }

  // ---------- protected ----------

  @Test fun widevineContentProtectionIsProtected() {
    val body = mpd(
      """
      <Period>
        <AdaptationSet mimeType="video/mp4" contentType="video" xmlns:cenc="urn:mpeg:cenc:2013">
          <ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011" value="cenc" cenc:default_KID="10000000-1000-1000-1000-100000000001"/>
          <ContentProtection schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"><cenc:pssh>AAAANHBzc2gAAAAA7e+LqXnWSs6jyCfc1R0h7QAAABQIARIQEAAAABAAEAAQABAAAAAAAQ==</cenc:pssh></ContentProtection>
          ${muxed360}
        </AdaptationSet>
      </Period>
      """,
    )
    manifest("/dash/widevine.mpd", body)

    refused(plan("/dash/widevine.mpd"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun aBareCommonEncryptionMarkerIsProtectedEvenWithoutSchemeData() {
    // Media3 attaches no DRM data for this element on its own; the text still says the content is encrypted.
    val body = mpd(
      """
      <Period>
        <AdaptationSet mimeType="video/mp4" contentType="video">
          <ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011" value="cenc"/>
          ${muxed360}
        </AdaptationSet>
      </Period>
      """,
    )
    manifest("/dash/cenc.mpd", body)

    refused(plan("/dash/cenc.mpd"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun theProtectionTextScanIsNamespaceAware() {
    assertTrue(DashProtection.declares("""<dash:ContentProtection schemeIdUri="urn:uuid:x"/>"""))
    assertTrue(DashProtection.declares("""<ContentProtection schemeIdUri="urn:uuid:x">"""))
    assertEquals(false, DashProtection.declares("""<ContentComponent id="1"/><!-- no protection -->"""))
  }

  // ---------- transient / access ----------

  @Test fun aServerErrorIsTransientWithItsStatus() {
    routes["/dash/busy.mpd"] = { MockResponse().setResponseCode(503) }
    val result = plan("/dash/busy.mpd")
    refused(result, ProbeFailure.HTTP_ERROR)
    assertEquals(503, (result as DashPlanResult.Refused).failure.httpStatus)
  }

  @Test fun aDroppedConnectionIsTransient() {
    // DISCONNECT_AT_START is only honoured through Dispatcher.peek(); this one applies to a dispatched response.
    routes["/dash/drop.mpd"] = { MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST) }
    refused(plan("/dash/drop.mpd"), ProbeFailure.NETWORK)
  }

  @Test fun deniedAndMissingManifestsAreReportedAsSuch() {
    routes["/dash/denied.mpd"] = { MockResponse().setResponseCode(403) }
    routes["/dash/gone.mpd"] = { MockResponse().setResponseCode(410) }
    refused(plan("/dash/denied.mpd"), ProbeFailure.HTTP_403)
    refused(plan("/dash/gone.mpd"), ProbeFailure.HTTP_404)
  }

  @Test fun youTubeIsRefusedByPolicyWithoutARequest() {
    val result = runBlocking { planner.plan("https://www.youtube.com/api/manifest/dash/id/1", context, null) }
    refused(result, ProbeFailure.POLICY_BLOCKED)
    assertEquals(0, requests.size)
  }
}
