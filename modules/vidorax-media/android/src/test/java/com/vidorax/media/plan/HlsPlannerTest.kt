package com.vidorax.media.plan

import com.vidorax.media.model.Container
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SourceKind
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
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The HLS planner through real Media3 parsing and real HTTP (MockWebServer): what gets downloaded, and what is
 * refused, for every playlist shape the product distinguishes.
 */
@RunWith(RobolectricTestRunner::class)
class HlsPlannerTest {
  private lateinit var server: MockWebServer
  private val routes = ConcurrentHashMap<String, () -> MockResponse>()
  private val requests = CopyOnWriteArrayList<RecordedRequest>()
  private val http = HttpClient.create(cookies = { url -> if (url.contains("/private/")) "sid=user" else null }, urlPolicy = UrlPolicy.ALLOW_ALL)
  private val planner = HlsPlanner(http)

  private val context = RequestContext(
    userAgent = "VidoraX-Test-UA",
    referer = "https://page.example/watch/1",
    origin = null,
    headers = emptyMap(),
    useCookies = false,
  )

  @Before fun setUp() {
    server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        requests += request
        val path = request.requestUrl!!.encodedPath
        val query = request.requestUrl!!.encodedQuery
        return routes["$path?$query"]?.invoke() ?: routes[path]?.invoke() ?: MockResponse().setResponseCode(404)
      }
    }
    server.start()
  }

  @After fun tearDown() { runCatching { server.shutdown() } }

  private fun playlist(path: String, body: String) {
    routes[path] = { MockResponse().setHeader("Content-Type", "application/vnd.apple.mpegurl").setBody(body.trimIndent()) }
  }

  private fun url(path: String) = server.url(path).toString()

  private fun plan(path: String, choice: VariantChoice? = null, ctx: RequestContext = context, p: HlsPlanner = planner) =
    runBlocking { p.plan(url(path), ctx, choice) }

  private fun ready(result: HlsPlanResult): HlsPlan {
    if (result is HlsPlanResult.Refused) fail("expected a plan, got ${result.failure}")
    return (result as HlsPlanResult.Ready).plan
  }

  private fun refused(result: HlsPlanResult, reason: ProbeFailure): String? {
    if (result !is HlsPlanResult.Refused) fail("expected $reason, got a plan")
    result as HlsPlanResult.Refused
    assertEquals(reason, result.failure.reason)
    return result.failure.message
  }

  private val vod = """
    #EXTM3U
    #EXT-X-VERSION:3
    #EXT-X-TARGETDURATION:4
    #EXT-X-MEDIA-SEQUENCE:0
    #EXTINF:4.0,
    seg0.ts?token=abc
    #EXTINF:4.0,
    /abs/seg1.ts
    #EXTINF:2.5,
    https://cdn2.example.net/seg2.ts?sig=xyz&exp=99
    #EXT-X-ENDLIST
  """

  // ---------- media playlists ----------

  @Test fun aMediaPlaylistResolvesEverySegmentInOrderWithItsTokens() {
    playlist("/v/index.m3u8", vod)
    val plan = ready(plan("/v/index.m3u8"))

    assertEquals(
      listOf(url("/v/seg0.ts?token=abc"), url("/abs/seg1.ts"), "https://cdn2.example.net/seg2.ts?sig=xyz&exp=99"),
      plan.segments.map { it.media.url },
    )
    assertEquals(Container.TS, plan.containerHint)
    assertEquals(10_500_000L, plan.durationUs)
    assertNull("a media playlist enqueued directly has no variant to choose", plan.selected)
    assertTrue(plan.inits.isEmpty())
    assertEquals(url("/v/index.m3u8"), plan.mediaPlaylistUrl)
  }

  @Test fun aRedirectedPlaylistResolvesAgainstWhereItActuallyLives() {
    routes["/short"] = { MockResponse().setResponseCode(302).setHeader("Location", "/real/path/index.m3u8?t=1") }
    playlist("/real/path/index.m3u8", vod)
    val plan = ready(plan("/short"))
    assertEquals(url("/real/path/seg0.ts?token=abc"), plan.segments[0].media.url)
    assertEquals(url("/real/path/index.m3u8?t=1"), plan.sourceUrl)
  }

  @Test fun byteRangesAreExactIncludingImplicitOffsets() {
    playlist(
      "/br/index.m3u8",
      """
      #EXTM3U
      #EXT-X-VERSION:4
      #EXT-X-TARGETDURATION:4
      #EXTINF:4.0,
      #EXT-X-BYTERANGE:1000@0
      all.ts
      #EXTINF:4.0,
      #EXT-X-BYTERANGE:1500
      all.ts
      #EXTINF:4.0,
      #EXT-X-BYTERANGE:500@9000
      all.ts
      #EXT-X-ENDLIST
      """,
    )
    val segments = ready(plan("/br/index.m3u8")).segments.map { it.media.byteRangeOffset to it.media.byteRangeLength }
    assertEquals(listOf(0L to 1000L, 1000L to 1500L, 9000L to 500L), segments)
  }

  @Test fun anInitSectionIsSharedByTheSegmentsThatMapIt() {
    playlist(
      "/f/index.m3u8",
      """
      #EXTM3U
      #EXT-X-VERSION:7
      #EXT-X-TARGETDURATION:4
      #EXT-X-MAP:URI="init.mp4"
      #EXTINF:4.0,
      s0.m4s
      #EXTINF:4.0,
      s1.m4s
      #EXT-X-ENDLIST
      """,
    )
    val plan = ready(plan("/f/index.m3u8"))
    assertEquals(Container.MP4, plan.containerHint)
    assertEquals(listOf(url("/f/init.mp4")), plan.inits.map { it.url })
    assertEquals(listOf(0, 0), plan.segments.map { it.initIndex })
  }

  @Test fun anFmp4StreamThatSwitchesInitSectionsIsRefused() {
    playlist(
      "/f2/index.m3u8",
      """
      #EXTM3U
      #EXT-X-VERSION:7
      #EXT-X-TARGETDURATION:4
      #EXT-X-MAP:URI="a.mp4"
      #EXTINF:4.0,
      s0.m4s
      #EXT-X-DISCONTINUITY
      #EXT-X-MAP:URI="b.mp4"
      #EXTINF:4.0,
      s1.m4s
      #EXT-X-ENDLIST
      """,
    )
    refused(plan("/f2/index.m3u8"), ProbeFailure.UNSUPPORTED_FORMAT)
  }

  @Test fun aTransportStreamWithADiscontinuityIsStillDownloadable() {
    playlist(
      "/d/index.m3u8",
      """
      #EXTM3U
      #EXT-X-TARGETDURATION:4
      #EXTINF:4.0,
      a.ts
      #EXT-X-DISCONTINUITY
      #EXTINF:4.0,
      b.ts
      #EXT-X-ENDLIST
      """,
    )
    val plan = ready(plan("/d/index.m3u8"))
    assertTrue(plan.hasDiscontinuities)
    assertEquals(Container.TS, plan.containerHint)
  }

  // ---------- refusals ----------

  @Test fun aLivePlaylistIsUnsupportedNotAFailure() {
    playlist("/live.m3u8", vod.replace("#EXT-X-ENDLIST", ""))
    refused(plan("/live.m3u8"), ProbeFailure.LIVE_UNSUPPORTED)

    playlist("/event.m3u8", vod.replace("#EXT-X-ENDLIST", "").replace("#EXT-X-VERSION:3", "#EXT-X-VERSION:3\n#EXT-X-PLAYLIST-TYPE:EVENT"))
    refused(plan("/event.m3u8"), ProbeFailure.LIVE_UNSUPPORTED)
  }

  @Test fun aClearKeyAes128StreamIsPlannedWithItsKeysAndIvs() {
    // No IV on the tag: each segment's is its media sequence number (RFC 8216 §5.2), 16 bytes big-endian.
    playlist("/aes.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=AES-128,URI=\"k.key\""))
    val planned = ready(plan("/aes.m3u8"))
    assertEquals(3, planned.segments.size)
    for ((index, segment) in planned.segments.withIndex()) {
      val key = segment.media.key!!
      assertTrue(key.url.endsWith("/k.key"))
      assertEquals(index.toByte(), key.iv[15])
      assertEquals(16, key.iv.size)
    }
    assertEquals("nothing but the playlist is fetched while planning", listOf("/aes.m3u8"), requests.map { it.requestUrl!!.encodedPath })
  }

  @Test fun anExplicitIvIsUsedWhateverItsWritten() {
    playlist("/iv.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=AES-128,URI=\"k.key\",IV=0x000102030405060708090A0B0C0D0E0F"))
    val iv = ready(plan("/iv.m3u8")).segments[0].media.key!!.iv
    assertEquals((0..15).map { it.toByte() }, iv.toList())
    assertEquals(listOf<Byte>(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1, 0x2), HlsKeys.parseIv("0x102")!!.toList())
    assertEquals(null, HlsKeys.parseIv("0xZZ"))
    assertEquals(null, HlsKeys.parseIv("0x" + "11".repeat(17)))
  }

  @Test fun anAes128KeyOfAnotherKeyFormatIsStillProtected() {
    playlist(
      "/fmt.m3u8",
      vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=AES-128,URI=\"k.key\",KEYFORMAT=\"com.example.drm\",KEYFORMATVERSIONS=\"1\""),
    )
    refused(plan("/fmt.m3u8"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun sampleAesAndDrmKeyFormatsAreProtected() {
    playlist(
      "/sa.m3u8",
      vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://key\",KEYFORMAT=\"com.apple.streamingkeydelivery\",KEYFORMATVERSIONS=\"1\""),
    )
    refused(plan("/sa.m3u8"), ProbeFailure.DRM_PROTECTED)

    playlist(
      "/wv.m3u8",
      vod.replace(
        "#EXT-X-MEDIA-SEQUENCE:0",
        "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI=\"data:text/plain;base64,AAAAW3Bzc2gAAAAA7e+LqXnWSs6jyCfc1R0h7QAAADsIARIQ62dqu8s0Xpa7z2FmMPGj2hoNd2lkZXZpbmVfdGVzdCIQZmtqM2xqYVNkZmFsa3IzaioCSEQyAA==\",KEYFORMAT=\"urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed\",KEYFORMATVERSIONS=\"1\"",
      ),
    )
    refused(plan("/wv.m3u8"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun sampleAesWithAnIdentityKeyIsProtectedAlthoughMedia3RecordsNothing() {
    playlist("/sai.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"k\",IV=0x1"))
    refused(plan("/sai.m3u8"), ProbeFailure.DRM_PROTECTED)
    playlist("/unknown.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:URI=\"k\""))
    refused(plan("/unknown.m3u8"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun aPublicPlaylistCannotPointSegmentsIntoThePrivateNetwork() {
    val guarded = HlsPlanner(HttpClient.create(urlPolicy = UrlPolicy { it.port == server.port || UrlPolicy.PUBLIC_ONLY.allows(it) }))
    playlist("/ssrf.m3u8", vod.replace("/abs/seg1.ts", "http://192.168.1.1/router.ts"))
    refused(plan("/ssrf.m3u8", p = guarded), ProbeFailure.POLICY_BLOCKED)
    assertEquals(listOf("/ssrf.m3u8"), requests.map { it.requestUrl!!.encodedPath })
  }

  @Test fun aKeyThatStartsHalfwayThroughStillMakesTheStreamProtected() {
    playlist(
      "/late.m3u8",
      """
      #EXTM3U
      #EXT-X-TARGETDURATION:4
      #EXTINF:4.0,
      a.ts
      #EXT-X-KEY:METHOD=AES-128,URI="k"
      #EXTINF:4.0,
      b.ts
      #EXT-X-ENDLIST
      """,
    )
    val planned = ready(plan("/late.m3u8"))
    assertEquals(null, planned.segments[0].media.key)
    assertTrue("the key applies from the segment after its tag", planned.segments[1].media.key != null)
  }

  @Test fun methodNoneIsNotEncryption() {
    playlist("/none.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=NONE"))
    assertEquals(3, ready(plan("/none.m3u8")).segments.size)
  }

  @Test fun gapsAreRefused() {
    playlist("/gap.m3u8", vod.replace("/abs/seg1.ts", "#EXT-X-GAP\n/abs/seg1.ts"))
    refused(plan("/gap.m3u8"), ProbeFailure.UNSUPPORTED_FORMAT)
  }

  @Test fun anHtmlPageIsNotMediaAndGarbageIsUnsupported() {
    routes["/login"] = { MockResponse().setHeader("Content-Type", "text/html").setBody("<!DOCTYPE html><html>Sign in</html>") }
    refused(plan("/login"), ProbeFailure.NOT_MEDIA)

    routes["/bad.m3u8"] = { MockResponse().setBody("#EXTM3U\n#EXT-X-TARGETDURATION:abc\n#EXTINF:x,\n") }
    refused(plan("/bad.m3u8"), ProbeFailure.UNSUPPORTED_FORMAT)
  }

  @Test fun httpAndTransportFailuresKeepTheirTransientMeaning() {
    routes["/403"] = { MockResponse().setResponseCode(403) }
    routes["/503"] = { MockResponse().setResponseCode(503) }
    assertEquals(403, (plan("/403") as HlsPlanResult.Refused).failure.httpStatus)
    refused(plan("/403"), ProbeFailure.HTTP_403)
    refused(plan("/missing.m3u8"), ProbeFailure.HTTP_404)
    val serverError = plan("/503") as HlsPlanResult.Refused
    assertEquals(ProbeFailure.HTTP_ERROR, serverError.failure.reason)
    assertEquals(503, serverError.failure.httpStatus)

    val gone = url("/x.m3u8")
    server.shutdown()
    val offline = runBlocking { planner.plan(gone, context, null) }
    refused(offline, ProbeFailure.NETWORK)
  }

  @Test fun youtubeIsRefusedByPolicyWithoutARequest() {
    refused(runBlocking { planner.plan("https://manifest.googlevideo.com/api/hls/x.m3u8", context, null) }, ProbeFailure.POLICY_BLOCKED)
    assertTrue(requests.isEmpty())
  }

  // ---------- multivariant ----------

  private val master = """
    #EXTM3U
    #EXT-X-STREAM-INF:BANDWIDTH=800000,AVERAGE-BANDWIDTH=700000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
    low/index.m3u8
    #EXT-X-STREAM-INF:BANDWIDTH=5000000,AVERAGE-BANDWIDTH=4000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",FRAME-RATE=30
    hi/index.m3u8?t=hi
    #EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2"
    https://cdn.example.org/mid/index.m3u8
    #EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=90000,RESOLUTION=1920x1080,CODECS="avc1.640028",URI="hi/keyframes.m3u8"
  """

  private fun serveVariants() {
    playlist("/m/master.m3u8", master)
    playlist("/m/low/index.m3u8", vod)
    playlist("/m/hi/index.m3u8", vod)
  }

  @Test fun theBestDecodableVariantIsChosenAndEveryVariantIsDescribed() {
    serveVariants()
    val plan = ready(plan("/m/master.m3u8"))

    assertEquals(url("/m/hi/index.m3u8?t=hi"), plan.selected!!.id)
    assertEquals(1080, plan.selected!!.height)
    // The keyframes-only (I-frame) playlist is a seek aid, not a quality.
    assertEquals(listOf(1080, 720, 360), plan.variants.map { it.height })
    assertEquals(listOf(5_000_000L, 2_500_000L, 800_000L), plan.variants.map { it.bitrate })
    assertEquals(30.0, plan.variants[0].frameRate!!, 0.01)
    assertEquals("avc1.640028", plan.variants[0].videoCodec)
    assertTrue(plan.variants.none { it.needsAudioMux })
    assertEquals(url("/m/hi/seg0.ts?token=abc"), plan.segments[0].media.url)
    // 4 Mbit/s average over 10.5 s.
    assertEquals(5_250_000L, plan.estimatedBytes)
  }

  @Test fun anIFramePlaylistIsNeverOfferedAsAQuality() {
    // Dolby's sample master lists key-frame-only playlists beside the real ones; picking 1080p must not land on one.
    playlist(
      "/m/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2"
      real/index.m3u8
      #EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=300000,RESOLUTION=1920x1080,CODECS="avc1.640028",URI="trick/iframes.m3u8"
      """,
    )
    playlist("/m/real/index.m3u8", vod)
    val plan = ready(plan("/m/master.m3u8"))

    assertEquals(listOf(720), plan.variants.map { it.height })
    assertEquals(url("/m/real/index.m3u8"), plan.selected!!.id)
  }

  @Test fun maxHeightPicksTheBestVariantThatFits() {
    serveVariants()
    val plan = ready(plan("/m/master.m3u8", VariantChoice(videoId = null, audioId = null, maxHeight = 480)))
    assertEquals(360, plan.selected!!.height)
    assertEquals(url("/m/low/seg0.ts?token=abc"), plan.segments[0].media.url)
  }

  @Test fun theExactVariantAskedForIsTheOneDownloadedEvenAfterItsTokenRotated() {
    serveVariants()
    val choice = VariantChoice(videoId = url("/m/low/index.m3u8?t=OLD"), audioId = null, maxHeight = null)
    assertEquals(360, ready(plan("/m/master.m3u8", choice)).selected!!.height)
  }

  @Test fun aVariantWithSeparateAudioIsPlannedWithItsAudioRendition() {
    playlist(
      "/a/master.m3u8",
      """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",DEFAULT=YES,URI="audio/index.m3u8"
      #EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="aud"
      hi/index.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
      low/index.m3u8
      """,
    )
    playlist("/a/low/index.m3u8", vod)
    playlist("/a/hi/index.m3u8", vod)
    playlist("/a/audio/index.m3u8", vod)
    val auto = ready(plan("/a/master.m3u8"))
    assertEquals("the best quality, its sound merged from the rendition", 1080, auto.selected!!.height)
    val audio = checkNotNull(auto.audio)
    assertEquals(url("/a/audio/index.m3u8"), audio.mediaPlaylistUrl)
    assertEquals(url("/a/audio/seg0.ts?token=abc"), audio.segments.first().media.url)
    assertEquals("en", auto.audioInfo?.label)
    assertTrue(HlsPlanner.toProbeResult(auto).mergesAudio)

    val muxed = ready(plan("/a/master.m3u8", VariantChoice(videoId = url("/a/low/index.m3u8"), audioId = null, maxHeight = null)))
    assertNull("a variant with its own sound needs no rendition", muxed.audio)
  }

  @Test fun onlySeparateAudioVariantsDownloadTheDefaultRendition() {
    playlist(
      "/sep/master.m3u8",
      """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="fr",URI="fr.m3u8"
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",DEFAULT=YES,URI="en.m3u8"
      #EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028",AUDIO="aud"
      v.m3u8
      """,
    )
    playlist("/sep/v.m3u8", vod)
    playlist("/sep/en.m3u8", vod)
    playlist("/sep/fr.m3u8", vod)
    assertEquals(url("/sep/en.m3u8"), ready(plan("/sep/master.m3u8")).audio?.mediaPlaylistUrl)
    val french = VariantChoice(videoId = null, audioId = url("/sep/fr.m3u8"), maxHeight = null)
    assertEquals("the rendition asked for", url("/sep/fr.m3u8"), ready(plan("/sep/master.m3u8", french)).audio?.mediaPlaylistUrl)
  }

  @Test fun ofEqualQualitiesTheVariantWhoseSoundAnMp4CarriesWins() {
    // A stream offering each quality with AAC and with AC-3 sound (the AC-3 one at a higher bandwidth).
    playlist(
      "/ac3/master.m3u8",
      """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="English",DEFAULT=YES,URI="aac.m3u8"
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="ac3",NAME="English",DEFAULT=YES,URI="ac3.m3u8"
      #EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.64002a,ac-3",AUDIO="ac3"
      v1080-ac3.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=7600000,RESOLUTION=1920x1080,CODECS="avc1.64002a,mp4a.40.2",AUDIO="aac"
      v1080-aac.m3u8
      """,
    )
    playlist("/ac3/v1080-ac3.m3u8", vod)
    playlist("/ac3/v1080-aac.m3u8", vod)
    playlist("/ac3/aac.m3u8", vod)
    playlist("/ac3/ac3.m3u8", vod)
    assertEquals(url("/ac3/aac.m3u8"), ready(plan("/ac3/master.m3u8")).audio?.mediaPlaylistUrl)
  }

  @Test fun aLiveOrEncryptedAudioRenditionRefusesTheStream() {
    playlist(
      "/lv/master.m3u8",
      """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",DEFAULT=YES,URI="a.m3u8"
      #EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028",AUDIO="aud"
      v.m3u8
      """,
    )
    playlist("/lv/v.m3u8", vod)
    playlist("/lv/a.m3u8", vod.replace("#EXT-X-ENDLIST", ""))
    refused(plan("/lv/master.m3u8"), ProbeFailure.LIVE_UNSUPPORTED)
    playlist("/lv/a.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"k\",KEYFORMAT=\"com.apple.streamingkeydelivery\""))
    refused(plan("/lv/master.m3u8"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun anAudioGroupWithoutItsOwnPlaylistIsMuxedAudio() {
    playlist(
      "/mux/master.m3u8",
      """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",DEFAULT=YES
      #EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="aud"
      v.m3u8
      """,
    )
    playlist("/mux/v.m3u8", vod)
    assertEquals(1080, ready(plan("/mux/master.m3u8")).selected!!.height)
  }

  @Test fun aMultivariantOfSoundOnlyVariantsIsPlannedAsAnAudioStream() {
    playlist(
      "/ao/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.5"
      a.m3u8
      """,
    )
    playlist("/ao/a.m3u8", "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\ns0.aac\n#EXT-X-ENDLIST\n")
    val planned = plan("/ao/master.m3u8")
    assertTrue(planned is HlsPlanResult.Ready && planned.plan.audioOnly)
  }

  @Test fun aMixedMultivariantStaysAVideoAndItsAudioOnlyVariantIsNotOffered() {
    playlist(
      "/mx/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.5"
      a.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
      v.m3u8
      """,
    )
    playlist("/mx/v.m3u8", "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\ns0.ts\n#EXT-X-ENDLIST\n")
    val planned = plan("/mx/master.m3u8")
    assertTrue(planned is HlsPlanResult.Ready && !planned.plan.audioOnly && planned.plan.selected?.height == 360)
    assertEquals("only the video is listed", listOf(360), ready(planned).variants.map { it.height })
  }

  @Test fun aVariantThisDeviceCannotDecodeIsSkipped() {
    playlist(
      "/codec/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=3840x2160,CODECS="hvc1.2.4.L153.B0,mp4a.40.2"
      uhd.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2"
      hd.m3u8
      """,
    )
    playlist("/codec/hd.m3u8", vod)
    val noHevc = HlsPlanner(http, DecoderSupport { codecs, _, _ -> codecs?.contains("hvc1") != true })
    val plan = ready(plan("/codec/master.m3u8", p = noHevc))
    assertEquals(720, plan.selected!!.height)
    assertFalse(plan.variants.first { it.height == 2160 }.decodable)
    // The playable quality is listed first (it is the one offered as "Best"); the other is still offered.
    assertEquals(listOf(720, 2160), plan.variants.map { it.height })
  }

  @Test fun aStreamThisDeviceCannotDecodeIsStillOfferedAndDownloadable() {
    // Dolby Vision profile 5 (dvh1.05) on a phone without a Dolby Vision decoder: offered, flagged, never refused.
    playlist(
      "/dv/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=23822059,RESOLUTION=3840x2160,CODECS="dvh1.05.06,mp4a.40.2"
      uhd.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=23114479,RESOLUTION=1920x1080,CODECS="dvh1.05.04,mp4a.40.2"
      hd.m3u8
      """,
    )
    playlist("/dv/uhd.m3u8", vod)
    playlist("/dv/hd.m3u8", vod)
    val noDolbyVision = HlsPlanner(http, DecoderSupport { codecs, _, _ -> codecs?.contains("dvh1") != true })
    val best = ready(plan("/dv/master.m3u8", p = noDolbyVision))
    assertEquals(2160, best.selected!!.height)
    assertFalse(best.selected!!.decodable)
    assertEquals(listOf(2160, 1080), best.variants.map { it.height })
    // The quality the user picked is the one downloaded, playable here or not.
    val picked = ready(plan("/dv/master.m3u8", p = noDolbyVision, choice = VariantChoice(videoId = url("/dv/hd.m3u8"), audioId = null, maxHeight = null)))
    assertEquals(1080, picked.selected!!.height)
  }

  @Test fun aSessionKeyInTheMultivariantPlaylistIsProtected() {
    playlist(
      "/sk/master.m3u8",
      """
      #EXTM3U
      #EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="skd://k",KEYFORMAT="com.apple.streamingkeydelivery",KEYFORMATVERSIONS="1"
      #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
      v.m3u8
      """,
    )
    refused(plan("/sk/master.m3u8"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun aProtectedVariantPlaylistIsProtectedEvenWhenTheMasterLooksClean() {
    playlist("/ev/master.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nv.m3u8")
    playlist("/ev/v.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://k\",KEYFORMAT=\"com.apple.streamingkeydelivery\""))
    refused(plan("/ev/master.m3u8"), ProbeFailure.DRM_PROTECTED)
  }

  @Test fun anAes128VariantPlaylistIsPlanned() {
    playlist("/ea/master.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nv.m3u8")
    playlist("/ea/v.m3u8", vod.replace("#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\""))
    assertTrue(ready(plan("/ea/master.m3u8")).segments.all { it.media.key != null })
  }

  @Test fun aVariantThatIsItselfAMultivariantPlaylistIsRefused() {
    playlist("/nest/master.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nagain.m3u8")
    playlist("/nest/again.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nx.m3u8")
    refused(plan("/nest/master.m3u8"), ProbeFailure.UNSUPPORTED_FORMAT)
  }

  // ---------- session context, tokens ----------

  @Test fun theDownloadsRequestContextReachesEveryPlaylistRequest() {
    playlist("/private/master.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nv.m3u8")
    playlist("/private/v.m3u8", vod)
    ready(plan("/private/master.m3u8", ctx = context.copy(useCookies = true)))

    assertEquals(2, requests.size)
    for (request in requests) {
      assertEquals("VidoraX-Test-UA", request.getHeader("User-Agent"))
      assertEquals("https://page.example/watch/1", request.getHeader("Referer"))
      assertEquals("sid=user", request.getHeader("Cookie"))
    }
  }

  @Test fun aChildPlaylistThatNeedsTheParentsTokenGetsIt() {
    playlist("/tok/master.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nv.m3u8")
    routes["/tok/v.m3u8"] = { MockResponse().setResponseCode(403) }
    routes["/tok/v.m3u8?auth=T0K"] = { MockResponse().setBody(vod.trimIndent()) }

    val plan = ready(plan("/tok/master.m3u8?auth=T0K"))
    assertEquals(url("/tok/v.m3u8?auth=T0K"), plan.mediaPlaylistUrl)
    assertEquals(listOf("/tok/master.m3u8", "/tok/v.m3u8", "/tok/v.m3u8"), requests.map { it.requestUrl!!.encodedPath })
  }

  @Test fun theFingerprintFollowsTheStreamNotItsTokens() {
    playlist("/fp/a.m3u8", vod)
    playlist("/fp/b.m3u8", vod.replace("token=abc", "token=ROTATED").replace("sig=xyz", "sig=NEW"))
    playlist("/fp/c.m3u8", vod.replace("#EXTINF:2.5,", "#EXTINF:3.5,"))
    val a = ready(plan("/fp/a.m3u8")).fingerprint
    assertEquals(a, ready(plan("/fp/b.m3u8")).fingerprint)
    assertNotEquals(a, ready(plan("/fp/c.m3u8")).fingerprint)
  }

  @Test fun differentVariantsOfOneStreamHaveDifferentFingerprints() {
    serveVariants()
    val best = ready(plan("/m/master.m3u8")).fingerprint
    val low = ready(plan("/m/master.m3u8", VariantChoice(null, null, 360))).fingerprint
    assertNotEquals(best, low)
  }

  // ---------- the bytes must agree: a video, not subtitles or audio ----------

  private fun confirm(path: String): ProbeFailure? = runBlocking { planner.confirmMedia(ready(plan(path)), context)?.reason }

  private fun serveBytes(path: String, bytes: ByteArray) {
    routes[path] = { MockResponse().setBody(okio.Buffer().write(bytes)) }
  }

  private fun fixture(path: String): ByteArray =
    checkNotNull(javaClass.getResourceAsStream(path)) { "missing fixture $path" }.use { it.readBytes() }

  private fun vodPlaylist(vararg segments: String, map: String? = null) = buildString {
    append("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:6\n#EXT-X-PLAYLIST-TYPE:VOD\n")
    if (map != null) append("#EXT-X-MAP:URI=\"$map\"\n")
    for (segment in segments) append("#EXTINF:6.0,\n$segment\n")
    append("#EXT-X-ENDLIST\n")
  }

  private fun lastRange(path: String) = requests.last { it.requestUrl!!.encodedPath == path }.getHeader("Range")

  @Test fun aSubtitlePlaylistIsNotAVideo() {
    playlist("/sub/prog_index.m3u8", vodPlaylist("fileSequence0.webvtt", "fileSequence1.webvtt"))
    serveBytes("/sub/fileSequence0.webvtt", "\uFEFFWEBVTT\nX-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000\n\n".toByteArray())

    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, confirm("/sub/prog_index.m3u8"))
    assertEquals("only the head of the first segment is read", "bytes=0-4095", lastRange("/sub/fileSequence0.webvtt"))
    assertEquals(0, requests.count { it.requestUrl!!.encodedPath == "/sub/fileSequence1.webvtt" })
  }

  @Test fun theAudioRenditionOfASplitStreamIsNotAVideo() {
    // One file per rendition, the init section a byte range at its start (the layout Apple's examples use).
    val init = fixture("/media/hls-fmp4/audio-init.mp4")
    val fragment = fixture("/media/hls-fmp4/audio0.m4s")
    playlist(
      "/a1/prog_index.m3u8",
      "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:6\n#EXT-X-PLAYLIST-TYPE:VOD\n" +
        "#EXT-X-MAP:URI=\"main.mp4\",BYTERANGE=\"${init.size}@0\"\n" +
        "#EXTINF:6.0,\n#EXT-X-BYTERANGE:${fragment.size}@${init.size}\nmain.mp4\n#EXT-X-ENDLIST\n",
    )
    serveBytes("/a1/main.mp4", init + fragment)

    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, confirm("/a1/prog_index.m3u8"))
    assertEquals("exactly the init section", "bytes=0-${init.size - 1}", lastRange("/a1/main.mp4"))
  }

  @Test fun aVideoRenditionIsConfirmedFromItsInitSectionAlone() {
    playlist("/v/index.m3u8", vodPlaylist("seg0.m4s", "seg1.m4s", map = "init.mp4"))
    serveBytes("/v/init.mp4", fixture("/media/hls-fmp4/video-init.mp4"))

    assertNull(confirm("/v/index.m3u8"))
    assertEquals(listOf("/v/index.m3u8", "/v/init.mp4"), requests.map { it.requestUrl!!.encodedPath })
  }

  @Test fun anMpegTsVideoIsConfirmedFromItsFirstBytes() {
    playlist("/ts/index.m3u8", vodPlaylist("seg0.ts", "seg1.ts"))
    serveBytes("/ts/seg0.ts", fixture("/media/hls-ts/seg0.ts"))

    assertNull(confirm("/ts/index.m3u8"))
  }

  @Test fun packedAudioIsNotAVideo() {
    playlist("/aac/index.m3u8", vodPlaylist("seg0.aac"))
    val adts = byteArrayOf(0xFF.toByte(), 0xF1.toByte(), 0x50, 0x80.toByte(), 0x02, 0x1F, 0xFC.toByte())
    serveBytes("/aac/seg0.aac", adts + ByteArray(64))

    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, confirm("/aac/index.m3u8"))
  }

  @Test fun commonEncryptionInTheInitSectionIsProtected() {
    playlist("/cenc/index.m3u8", vodPlaylist("seg0.m4s", map = "init.mp4"))
    val pssh = byteArrayOf(0, 0, 0, 32) + "pssh".toByteArray() + ByteArray(24)
    serveBytes("/cenc/init.mp4", fixture("/media/hls-fmp4/video-init.mp4") + pssh)

    assertEquals(ProbeFailure.DRM_PROTECTED, confirm("/cenc/index.m3u8"))
  }

  @Test fun aFirstSegmentThatCannotBeReadIsNoVerdict() {
    playlist("/gone/index.m3u8", vodPlaylist("seg0.ts")) // the segment answers 404

    assertNull("the transfer checks the bytes again; classification does not guess", confirm("/gone/index.m3u8"))
  }

  @Test fun aSegmentThatNeedsThePlaylistsTokenIsReadWithIt() {
    playlist("/tk/index.m3u8", vodPlaylist("seg0.webvtt"))
    routes["/tk/seg0.webvtt"] = { MockResponse().setResponseCode(403) }
    routes["/tk/seg0.webvtt?auth=T0K"] = { MockResponse().setBody("WEBVTT\n\n") }

    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, confirm("/tk/index.m3u8?auth=T0K"))
  }

  @Test fun withParentQueryOnlyAddsATokenToAChildThatHasNone() {
    assertEquals("https://c.example/v.m3u8?auth=1", HlsPlanner.withParentQuery("https://c.example/v.m3u8", "https://c.example/m.m3u8?auth=1"))
    assertNull(HlsPlanner.withParentQuery("https://c.example/v.m3u8?own=1", "https://c.example/m.m3u8?auth=1"))
    assertNull(HlsPlanner.withParentQuery("https://c.example/v.m3u8", "https://c.example/m.m3u8"))
  }

  // ---------- F6: live recording ----------

  private val live = """
    #EXTM3U
    #EXT-X-VERSION:3
    #EXT-X-TARGETDURATION:6
    #EXT-X-MEDIA-SEQUENCE:1041
    #EXT-X-DISCONTINUITY-SEQUENCE:7
    #EXTINF:6.0,
    s1041.ts
    #EXTINF:6.0,
    s1042.ts
    #EXT-X-DISCONTINUITY
    #EXTINF:6.0,
    s1043.ts
    #EXT-X-GAP
    #EXTINF:6.0,
    s1044.ts
    #EXTINF:5.5,
    s1045.ts
  """

  private fun planLive(path: String, choice: VariantChoice? = null) = runBlocking { planner.planLive(url(path), context, choice) }

  private fun window(path: String) = runBlocking { planner.liveWindow(url(path), context) }

  @Test fun aLivePlaylistIsPlannedForRecordingWithItsTargetDuration() {
    playlist("/rec/index.m3u8", live)
    val plan = ready(planLive("/rec/index.m3u8"))
    assertEquals(6_000_000L, plan.live?.targetDurationUs)
    assertFalse(plan.live!!.ended)
    assertEquals(url("/rec/index.m3u8"), plan.mediaPlaylistUrl)
    assertNull("a live stream has no size", plan.estimatedBytes)
    playlist("/v/index.m3u8", vod)
    assertNull("a download plan is no recording", ready(plan("/v/index.m3u8")).live)
  }

  @Test fun theLiveWindowNumbersSegmentsBySequenceAndSkipsGaps() {
    playlist("/rec/index.m3u8", live)
    val now = window("/rec/index.m3u8")
    assertEquals(listOf(1041L, 1042L, 1043L, 1045L), now.segments.map { it.sequence })
    assertEquals(listOf(7L, 7L, 8L, 8L), now.segments.map { it.discontinuity })
    assertEquals(url("/rec/s1043.ts"), now.segments[2].media.url)
    assertEquals(5_500_000L, now.segments.last().durationUs)
    assertEquals(6_000_000L, now.targetDurationUs)
    assertFalse(now.ended)

    playlist("/rec/index.m3u8", "$live\n#EXT-X-ENDLIST")
    assertTrue("the stream ended", window("/rec/index.m3u8").ended)
  }

  @Test fun aLiveStreamPicksAVariantThatCarriesItsOwnSound() {
    playlist(
      "/lm/master.m3u8",
      """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",DEFAULT=YES,URI="a.m3u8"
      #EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="aud"
      hi.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
      low.m3u8
      """,
    )
    playlist("/lm/hi.m3u8", live)
    playlist("/lm/low.m3u8", live)
    playlist("/lm/a.m3u8", live)
    val plan = ready(planLive("/lm/master.m3u8"))
    assertEquals("one track to record is preferred", url("/lm/low.m3u8"), plan.mediaPlaylistUrl)
    assertNull(plan.audio)
    assertTrue("no quality of a live stream has a size", plan.variants.isNotEmpty() && plan.variants.all { it.estimatedBytes == null })
    // The quality picked is recorded exactly: with its separate sound.
    val hi = VariantChoice(videoId = url("/lm/hi.m3u8"), audioId = null, maxHeight = null)
    val picked = ready(planLive("/lm/master.m3u8", hi))
    assertEquals(url("/lm/hi.m3u8"), picked.mediaPlaylistUrl)
    assertEquals(url("/lm/a.m3u8"), picked.audio?.mediaPlaylistUrl)
  }

  /** CMAF live (Dailymotion): every variant is video-only fMP4 and the sound is its own live playlist. */
  @Test fun aLiveStreamWhoseSoundIsOnlyASeparateRenditionRecordsBothPlaylists() {
    playlist(
      "/ls/master.m3u8",
      """
      #EXTM3U
      #EXT-X-INDEPENDENT-SEGMENTS
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_A1",NAME="audio",DEFAULT=YES,AUTOSELECT=YES,URI="aac-64.m3u8"
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_A2",NAME="audio",DEFAULT=YES,AUTOSELECT=YES,URI="aac-128.m3u8"
      #EXT-X-STREAM-INF:BANDWIDTH=1359872,RESOLUTION=768x480,CODECS="avc1.42001f,mp4a.40.2",AUDIO="group_A2"
      h264-480.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=384x240,CODECS="avc1.42000d,mp4a.40.2",AUDIO="group_A1"
      h264-240.m3u8
      #EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=69000,RESOLUTION=768x480,CODECS="avc1.42001f",URI="keyframes/h264-480.m3u8"
      """,
    )
    val cmaf = { name: String ->
      """
      #EXTM3U
      #EXT-X-VERSION:6
      #EXT-X-TARGETDURATION:3
      #EXT-X-MEDIA-SEQUENCE:9601
      #EXT-X-MAP:URI="init-$name.mp4"
      #EXTINF:2.0,
      media-$name-9601.m4s
      #EXTINF:2.0,
      media-$name-9602.m4s
      """
    }
    playlist("/ls/h264-480.m3u8", cmaf("h264-480"))
    playlist("/ls/h264-240.m3u8", cmaf("h264-240"))
    playlist("/ls/aac-128.m3u8", cmaf("aac-128"))
    playlist("/ls/aac-64.m3u8", cmaf("aac-64"))

    val plan = ready(planLive("/ls/master.m3u8"))
    // Not the keyframes-only (I-frame) playlist, although it is the one variant without a separate sound.
    assertEquals(url("/ls/h264-480.m3u8"), plan.mediaPlaylistUrl)
    assertEquals(listOf(480, 240), plan.variants.map { it.height })
    val audio = plan.audio ?: error("the separate sound is recorded too")
    assertEquals("the variant's own audio group", url("/ls/aac-128.m3u8"), audio.mediaPlaylistUrl)
    assertNotNull("the sound is recorded live, like the video", audio.live)
    assertEquals(3_000_000L, audio.live!!.targetDurationUs)
    assertEquals(url("/ls/aac-128.m3u8"), plan.audioInfo?.id)
    val offer = HlsPlanner.toProbeResult(plan)
    assertEquals(SourceKind.LIVE, offer.kind)
    assertTrue("two tracks are merged into one MP4", offer.mergesAudio)

    // A download of the same stream is still refused as live (it is recorded instead).
    refused(plan("/ls/master.m3u8"), ProbeFailure.LIVE_UNSUPPORTED)
  }

  @Test fun anEncryptedLiveStreamIsRefusedWhenPlannedAndWhenItTurnsEncrypted() {
    val encrypted = live.replace("#EXT-X-DISCONTINUITY-SEQUENCE:7", "#EXT-X-DISCONTINUITY-SEQUENCE:7\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"")
    playlist("/enc/index.m3u8", encrypted)
    // A live AES-128 stream is not recorded, and is not called DRM either.
    refused(planLive("/enc/index.m3u8"), ProbeFailure.UNSUPPORTED_FORMAT)

    playlist("/turn/index.m3u8", encrypted)
    try {
      window("/turn/index.m3u8")
      fail("expected a refusal")
    } catch (e: com.vidorax.media.net.MediaRefusedException) {
      assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, e.reason)
    }
  }

  @Test fun aLiveWindowThatCannotBeReadThrowsLikeATransfer() {
    routes["/down/index.m3u8"] = { MockResponse().setResponseCode(503) }
    try {
      window("/down/index.m3u8")
      fail("expected an HTTP failure")
    } catch (e: com.vidorax.media.net.MediaHttpException) {
      assertEquals(503, e.statusCode)
    }
    playlist("/notmedia/index.m3u8", "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8")
    try {
      window("/notmedia/index.m3u8")
      fail("expected a refusal")
    } catch (e: com.vidorax.media.net.MediaRefusedException) {
      assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, e.reason)
    }
  }
}
