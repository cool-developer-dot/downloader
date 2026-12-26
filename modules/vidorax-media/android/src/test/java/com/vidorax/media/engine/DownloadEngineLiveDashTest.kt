package com.vidorax.media.engine

import com.vidorax.media.library.MediaMetadata
import com.vidorax.media.library.StoragePaths
import com.vidorax.media.model.Container
import com.vidorax.media.model.DownloadErrorCode
import com.vidorax.media.model.DownloadSettings
import com.vidorax.media.model.DownloadState
import com.vidorax.media.model.EnqueueRequest
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SiteId
import com.vidorax.media.model.SourceKind
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.UrlPolicy
import com.vidorax.media.plan.DashPlanner
import com.vidorax.media.plan.HlsPlanner
import com.vidorax.media.plan.Probe
import com.vidorax.media.process.MediaFiles
import com.vidorax.media.process.MediaProcessor
import com.vidorax.media.process.TrackContainer
import com.vidorax.media.transfer.HlsTransfer
import com.vidorax.media.transfer.ProgressiveTransfer
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExecutorCoroutineDispatcher
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * F6 for DASH: the engine recording a live MPD (`type="dynamic"`) whose picture and sound are separate representations,
 * through the REAL planners, segment fetches, recorder and merge: offered for recording only with the setting on,
 * recorded until the manifest turns static, every segment fetched once, one seekable MP4 with picture and sound.
 */
@RunWith(RobolectricTestRunner::class)
class DownloadEngineLiveDashTest {
  @get:Rule val tmp = TemporaryFolder()

  private lateinit var dispatcher: ExecutorCoroutineDispatcher
  private lateinit var scope: CoroutineScope
  private lateinit var paths: StoragePaths
  private lateinit var server: MockWebServer
  private val store = RecordingStore()
  private val library = FakeLibrary()
  private val ids = AtomicInteger(0)
  private val requests = CopyOnWriteArrayList<RecordedRequest>()
  private val files = ConcurrentHashMap<String, ByteArray>()
  private val http = HttpClient.create(cookies = { null }, urlPolicy = UrlPolicy.ALLOW_ALL)
  private val manifestReads = AtomicInteger(0)

  /** The manifest turns static (the stream ended) from this read on. */
  @Volatile private var endAfterReads = Int.MAX_VALUE

  private val on = DownloadSettings.DEFAULT.copy(liveRecording = true)

  @Before fun setUp() {
    dispatcher = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    scope = CoroutineScope(dispatcher)
    paths = StoragePaths(tmp.newFolder("files"), tmp.newFolder("nobackup"))
    for (name in listOf("vinit.mp4", "fv0.m4s", "fv1.m4s", "ainit.mp4", "fa0.m4s", "fa1.m4s", "fa2.m4s")) {
      files["/dash/$name"] = fixture("/media/hls-split/$name")
    }
    server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        requests += request
        val path = request.requestUrl!!.encodedPath
        if (path == "/dash/live.mpd") {
          val type = if (manifestReads.incrementAndGet() >= endAfterReads) "static" else "dynamic"
          return MockResponse().setHeader("Content-Type", "application/dash+xml").setBody(manifest(type))
        }
        return files[path]?.let { MockResponse().setBody(Buffer().write(it)) } ?: MockResponse().setResponseCode(404)
      }
    }
    server.start()
  }

  @After fun tearDown() {
    runCatching { server.shutdown() }
    dispatcher.close()
  }

  private fun fixture(path: String): ByteArray =
    checkNotNull(javaClass.getResourceAsStream(path)) { "missing fixture $path" }.use { it.readBytes() }

  /** Explicit segment lists (no clock involved): the picture in two 1 s segments, the sound in three. */
  private fun manifest(type: String) = """
    <?xml version="1.0" encoding="UTF-8"?>
    <MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="$type" availabilityStartTime="2026-01-01T00:00:00Z"
         ${if (type == "dynamic") "minimumUpdatePeriod=\"PT1S\"" else "mediaPresentationDuration=\"PT2S\""} minBufferTime="PT1S"
         profiles="urn:mpeg:dash:profile:isoff-live:2011">
      <Period id="p0" start="PT0S">
        <AdaptationSet mimeType="video/mp4" contentType="video">
          <Representation id="v" bandwidth="300000" width="96" height="54" codecs="avc1.64000a">
            <SegmentList timescale="1000" duration="1000">
              <Initialization sourceURL="vinit.mp4"/>
              <SegmentURL media="fv0.m4s"/>
              <SegmentURL media="fv1.m4s"/>
            </SegmentList>
          </Representation>
        </AdaptationSet>
        <AdaptationSet mimeType="audio/mp4" contentType="audio" lang="en">
          <Representation id="a" bandwidth="64000" codecs="mp4a.40.2" audioSamplingRate="44100">
            <SegmentList timescale="1000">
              <Initialization sourceURL="ainit.mp4"/>
              <SegmentTimeline><S t="0" d="1020"/><S d="1000"/><S d="20"/></SegmentTimeline>
              <SegmentURL media="fa0.m4s"/>
              <SegmentURL media="fa1.m4s"/>
              <SegmentURL media="fa2.m4s"/>
            </SegmentList>
          </Representation>
        </AdaptationSet>
      </Period>
    </MPD>
  """.trim()

  private fun engine(settings: DownloadSettings = on) = DownloadEngine(
    store = store,
    prober = RealProber(Probe(http, HlsPlanner(http), DashPlanner(http))),
    transfers = RealTransfers(ProgressiveTransfer(http)),
    verification = RealVerification,
    inspector = MediaInspector { video() },
    library = library,
    paths = paths,
    scope = scope,
    hls = RealHlsDownloads(HlsPlanner(http), HlsTransfer(http), DashPlanner(http)),
    retryDelay = {},
    initialSettings = settings,
    idFactory = { "live-dash-${ids.incrementAndGet()}" },
    freeSpace = FreeSpace { Long.MAX_VALUE },
    processing = RealMediaProcessing(MediaProcessor()),
  )

  private fun video() = MediaMetadata(
    durationMs = 2_000, width = 96, height = 54, bitrate = null, hasVideo = true, hasAudio = true,
    videoCodec = "video/avc", audioCodec = "audio/mp4a-latm", containerMimeType = "video/mp4",
  )

  private val context = RequestContext("VidoraX-Test-UA", "https://page.example/live", null, emptyMap(), useCookies = false)

  private fun request() = EnqueueRequest(
    url = server.url("/dash/live.mpd").toString(),
    kind = SourceKind.LIVE,
    manifestText = null,
    audioUrl = null,
    variant = null,
    request = context,
    title = "Live DASH",
    site = SiteId.WEB,
    pageUrl = "https://page.example/live",
    thumbnailUrl = null,
    durationMs = null,
    estimatedBytes = null,
    qualityLabel = "Live",
    saveToGallery = null,
  )

  private fun count(path: String) = requests.count { it.requestUrl!!.encodedPath == path }

  @Test fun aLiveDashStreamIsOfferedForRecordingOnlyWithTheSettingOn() = runBlocking {
    val probe = ProbeRequest(server.url("/dash/live.mpd").toString(), SourceKind.DASH, null, context)

    val off = engine(DownloadSettings.DEFAULT).probe(probe) as ProbeResult.Failure
    assertEquals(ProbeFailure.LIVE_UNSUPPORTED, off.reason)

    val offer = engine().probe(probe) as ProbeResult.Success
    assertEquals("offered for recording, not refused", SourceKind.LIVE, offer.kind)
    assertTrue("the separate sound is merged in", offer.mergesAudio)
    assertEquals(listOf("v"), offer.variants.map { it.id })
    assertEquals("only the manifest and the two init sections are read", 0, count("/dash/fv0.m4s") + count("/dash/fa0.m4s"))
  }

  @Test fun aLiveDashStreamIsRecordedWithPictureAndSoundUntilItEndsIntoOneMp4() = runBlocking {
    endAfterReads = 4
    val engine = engine()

    val record = engine.enqueue(request())
    engine.awaitIdle()

    val row = store.current(record.id)!!
    assertEquals("${row.errorCode} ${row.errorMessage}", DownloadState.COMPLETED, row.state)
    assertTrue(DownloadState.RECORDING in store.stateHistory(record.id))
    val item = library.items[record.id]!!
    assertEquals(Container.MP4, item.container)
    val info = checkNotNull(MediaFiles.read(item.file, TrackContainer.MP4)) { "the finished file is readable" }
    assertNotNull("picture", info.video)
    assertNotNull("sound", info.audio)
    assertFalse("a plain, seekable MP4", info.fragmented)
    for (name in listOf("fv0.m4s", "fv1.m4s", "fa0.m4s", "fa1.m4s", "fa2.m4s")) {
      assertEquals("$name recorded once", 1, count("/dash/$name"))
    }
    assertFalse("parts and checkpoints cleaned", paths.workDir(record.id).exists())
  }

  @Test fun withTheSettingOffALiveDashStreamIsNotRecorded() = runBlocking {
    val engine = engine(DownloadSettings.DEFAULT)
    val record = engine.enqueue(request())
    engine.awaitIdle()

    assertEquals(DownloadErrorCode.LIVE_UNSUPPORTED, store.current(record.id)!!.errorCode)
    assertEquals("nothing is fetched", 0, requests.size)
  }
}
