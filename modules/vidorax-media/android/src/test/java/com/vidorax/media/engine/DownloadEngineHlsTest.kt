package com.vidorax.media.engine

import com.vidorax.media.library.MediaMetadata
import com.vidorax.media.library.StoragePaths
import com.vidorax.media.model.Container
import com.vidorax.media.model.DownloadErrorCode
import com.vidorax.media.model.DownloadProgress
import com.vidorax.media.model.DownloadSettings
import com.vidorax.media.model.DownloadState
import com.vidorax.media.model.EnqueueRequest
import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SiteId
import com.vidorax.media.model.SourceKind
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.UrlPolicy
import com.vidorax.media.plan.HlsPlanner
import com.vidorax.media.plan.Probe
import com.vidorax.media.transfer.HlsCheckpoint
import com.vidorax.media.transfer.HlsTransfer
import com.vidorax.media.transfer.TsJoin
import com.vidorax.media.transfer.ProgressiveTransfer
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExecutorCoroutineDispatcher
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The engine driving unencrypted VOD HLS through the REAL planner (Media3 parsing), segment transfer, verifier
 * and HTTP client against MockWebServer: detect → classify → enqueue → transfer → verify → finalize → library.
 */
@RunWith(RobolectricTestRunner::class)
class DownloadEngineHlsTest {
  @get:Rule val tmp = TemporaryFolder()

  private lateinit var dispatcher: ExecutorCoroutineDispatcher
  private lateinit var scope: CoroutineScope
  private lateinit var paths: StoragePaths
  private lateinit var server: MockWebServer
  private val store = RecordingStore()
  private val library = FakeLibrary()
  private val ids = AtomicInteger(0)
  private val routes = ConcurrentHashMap<String, (RecordedRequest) -> MockResponse>()
  private val requests = CopyOnWriteArrayList<RecordedRequest>()
  private val delays = CopyOnWriteArrayList<Long>()
  private val http = HttpClient.create(cookies = { null }, urlPolicy = UrlPolicy.ALLOW_ALL)

  private val seg0 = fixture("/media/hls-ts/seg0.ts")
  private val seg1 = fixture("/media/hls-ts/seg1.ts")
  private val other = fixture("/media/hls-ts/other.ts")
  private val init = fixture("/media/hls-fmp4/video-init.mp4")
  private val fragment = fixture("/media/hls-fmp4/video0.m4s")

  @Before fun setUp() {
    dispatcher = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    scope = CoroutineScope(dispatcher)
    paths = StoragePaths(tmp.newFolder("files"), tmp.newFolder("nobackup"))
    server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        requests += request
        return routes[request.requestUrl!!.encodedPath]?.invoke(request) ?: MockResponse().setResponseCode(404)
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

  private fun engine(
    inspector: MediaInspector = MediaInspector { video() },
    settings: DownloadSettings = DownloadSettings.DEFAULT,
  ) = DownloadEngine(
    store = store,
    prober = RealProber(Probe(http, HlsPlanner(http))),
    transfers = RealTransfers(ProgressiveTransfer(http)),
    verification = RealVerification,
    inspector = inspector,
    library = library,
    paths = paths,
    scope = scope,
    hls = RealHlsDownloads(HlsPlanner(http), HlsTransfer(http)),
    retryDelay = { delays += it },
    initialSettings = settings,
    idFactory = { "hls-${ids.incrementAndGet()}" },
  )

  private fun video() = MediaMetadata(
    durationMs = 12_000, width = 640, height = 360, bitrate = null, hasVideo = true, hasAudio = true,
    videoCodec = "video/avc", audioCodec = "audio/mp4a-latm", containerMimeType = "video/mp2ts",
  )

  private fun playlist(path: String, body: String) {
    routes[path] = { MockResponse().setHeader("Content-Type", "application/vnd.apple.mpegurl").setBody(body.trimIndent()) }
  }

  private fun serve(path: String, bytes: ByteArray, throttle: Boolean = false) {
    routes[path] = {
      MockResponse().setBody(Buffer().write(bytes)).apply { if (throttle) throttleBody(512, 30, TimeUnit.MILLISECONDS) }
    }
  }

  private fun mediaPlaylist(vararg segments: String, endList: Boolean = true, extra: String = "") = buildString {
    append("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n$extra")
    for (s in segments) append("#EXTINF:4.0,\n$s\n")
    if (endList) append("#EXT-X-ENDLIST\n")
  }

  private fun request(path: String, kind: SourceKind = SourceKind.HLS, variant: VariantChoice? = null) = EnqueueRequest(
    url = server.url(path).toString(),
    kind = kind,
    manifestText = null,
    audioUrl = null,
    variant = variant,
    request = RequestContext("VidoraX-Test-UA", "https://page.example/watch", null, emptyMap(), useCookies = false),
    title = "Stream",
    site = SiteId.WEB,
    pageUrl = "https://page.example/watch",
    thumbnailUrl = null,
    durationMs = null,
    estimatedBytes = null,
    qualityLabel = "360p",
    saveToGallery = null,
  )

  private fun count(path: String) = requests.count { it.requestUrl!!.encodedPath == path }

  private suspend fun waitFor(timeoutMs: Long = 15_000, predicate: suspend () -> Boolean) {
    withTimeout(timeoutMs) { while (!predicate()) delay(20) }
  }

  private fun serveMaster() {
    playlist(
      "/m/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
      low/index.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2"
      hi/index.m3u8
      """,
    )
    playlist("/m/low/index.m3u8", mediaPlaylist("s0.ts", "s1.ts"))
    playlist("/m/hi/index.m3u8", mediaPlaylist("s0.ts", "s1.ts", "s2.ts"))
    serve("/m/low/s0.ts", seg0)
    serve("/m/low/s1.ts", seg1)
    serve("/m/hi/s0.ts", seg0)
    serve("/m/hi/s1.ts", seg1)
    serve("/m/hi/s2.ts", other)
  }

  // ---------- the whole pipeline ----------

  @Test fun aMasterPlaylistDownloadsItsBestVariantIntoOneVerifiedLibraryFile() = runBlocking {
    serveMaster()
    val engine = engine()
    val events = CopyOnWriteArrayList<DownloadProgress>()
    val collector = launch { engine.progress.collect { events += it } }

    val record = engine.enqueue(request("/m/master.m3u8"))
    engine.awaitIdle()
    collector.cancel()

    val row = store.current(record.id)!!
    assertEquals(DownloadState.COMPLETED, row.state)
    assertEquals(SourceKind.HLS, row.kind)
    val item = library.items[record.id]!!
    assertEquals(Container.TS, item.container)
    assertTrue(item.file.name.endsWith(".ts"))
    assertArrayEquals("segments in playlist order, byte for byte", TsJoin.of(seg0, seg1, other), item.file.readBytes())
    assertEquals(item.file.length(), row.totalBytes)
    assertEquals(item.file.length(), row.bytesDone)
    assertFalse("work dir (part + checkpoint) cleaned", paths.workDir(record.id).exists())
    assertEquals("the lower variant is never touched", 0, count("/m/low/index.m3u8"))
    assertTrue(events.isNotEmpty())
    assertEquals(listOf(DownloadState.QUEUED, DownloadState.PROBING, DownloadState.DOWNLOADING), store.stateHistory(record.id).distinct().take(3))
  }

  @Test fun theChosenQualityIsTheOneDownloadedAndIsRemembered() = runBlocking {
    serveMaster()
    val engine = engine()
    val record = engine.enqueue(request("/m/master.m3u8", variant = VariantChoice(null, null, 400)))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertEquals(400, store.current(record.id)!!.variant!!.maxHeight)
    assertArrayEquals(TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
    assertEquals(0, count("/m/hi/index.m3u8"))
  }

  @Test fun aProbeClassifiesTheQualityThatWouldBeDownloaded() = runBlocking {
    // Only the low quality is encrypted: its verdict must not borrow the clear high quality's.
    playlist(
      "/q/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
      low/index.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2"
      hi/index.m3u8
      """,
    )
    playlist("/q/low/index.m3u8", mediaPlaylist("s0.ts", extra = "#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://key\",KEYFORMAT=\"com.apple.streamingkeydelivery\"\n"))
    playlist("/q/hi/index.m3u8", mediaPlaylist("s0.ts"))
    val context = RequestContext("VidoraX-Test-UA", "https://page.example/watch", null, emptyMap(), useCookies = false)
    fun probe(variant: VariantChoice?) = ProbeRequest(server.url("/q/master.m3u8").toString(), SourceKind.HLS, null, context, variant)
    fun reason(result: ProbeResult) = (result as? ProbeResult.Failure)?.reason

    assertTrue(engine().probe(probe(null)) is ProbeResult.Success)
    assertEquals(ProbeFailure.DRM_PROTECTED, reason(engine().probe(probe(VariantChoice(null, null, 400)))))
    val preferLow = engine(settings = DownloadSettings.DEFAULT.copy(preferredMaxHeight = 400))
    assertEquals("the preferred-quality setting applies as it would at enqueue", ProbeFailure.DRM_PROTECTED, reason(preferLow.probe(probe(null))))
    assertEquals(0, count("/q/low/key.bin"))
    assertEquals("the encrypted variant is refused from its playlist alone", 0, count("/q/low/s0.ts"))
  }

  @Test fun anFmp4MediaPlaylistBecomesOneMp4() = runBlocking {
    playlist("/f/index.m3u8", mediaPlaylist("a.m4s", "b.m4s", extra = "#EXT-X-MAP:URI=\"init.mp4\"\n"))
    serve("/f/init.mp4", init)
    serve("/f/a.m4s", fragment)
    serve("/f/b.m4s", fragment)
    val engine = engine()

    val record = engine.enqueue(request("/f/index.m3u8"))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    val item = library.items[record.id]!!
    assertEquals(Container.MP4, item.container)
    assertTrue(item.file.name.endsWith(".mp4"))
    val bytes = item.file.readBytes()
    assertArrayEquals(init, bytes.copyOfRange(0, init.size))
    val boxes = com.vidorax.media.transfer.Fmp4Boxes.topLevel(bytes)
    assertEquals("one index for the whole file", listOf("ftyp", "moov", "sidx"), boxes.take(3).map { it.type })
    assertEquals(2, boxes.count { it.type == "moof" })
    assertEquals(1, boxes.count { it.type == "sidx" })
  }

  @Test fun anExtensionlessUrlThatServesAPlaylistIsDownloadedAsHls() = runBlocking {
    playlist("/watch/abc123", mediaPlaylist("/seg/s0.ts", "/seg/s1.ts"))
    serve("/seg/s0.ts", seg0)
    serve("/seg/s1.ts", seg1)
    val engine = engine()

    val record = engine.enqueue(request("/watch/abc123", kind = SourceKind.PROGRESSIVE))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
  }

  // ---------- pause / resume / restart ----------

  @Test fun pauseStopsNewSegmentsAndResumeContinuesFromTheCheckpoint() = runBlocking {
    val big = other + other + other + other
    playlist("/p/index.m3u8", mediaPlaylist("s0.ts", "s1.ts", "s2.ts"))
    serve("/p/s0.ts", seg0)
    serve("/p/s1.ts", big, throttle = true)
    serve("/p/s2.ts", seg1)
    // One segment at a time: what this test pins down is that nothing after a pause is fetched (see the parallel
    // counterpart below for segments fetched ahead).
    val engine = engine(settings = DownloadSettings.DEFAULT.copy(connectionsPerFile = 1))
    val record = engine.enqueue(request("/p/index.m3u8"))
    val checkpoint = File(paths.workDir(record.id), DownloadEngine.HLS_CHECKPOINT_NAME)

    waitFor { HlsCheckpoint.read(checkpoint)?.completed == 1 }
    engine.pause(record.id)
    assertEquals(DownloadState.PAUSED, store.current(record.id)!!.state)
    val requestsAtPause = requests.size
    delay(300)
    assertEquals("a paused download starts no new request", requestsAtPause, requests.size)
    assertEquals(0, count("/p/s2.ts"))

    serve("/p/s1.ts", big)
    engine.resume(record.id)
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(TsJoin.of(seg0, big, seg1), library.items[record.id]!!.file.readBytes())
    assertEquals("the finished segment is not fetched again", 1, count("/p/s0.ts"))
    assertEquals(1, library.items.size)
  }

  @Test fun aRestartedProcessRecoversFromTheCheckpointWithoutADuplicate() = runBlocking {
    val big = other + other + other
    playlist("/r/index.m3u8", mediaPlaylist("s0.ts", "s1.ts"))
    serve("/r/s0.ts", seg0)
    serve("/r/s1.ts", big, throttle = true)
    val first = engine()
    val record = first.enqueue(request("/r/index.m3u8"))
    val checkpoint = File(paths.workDir(record.id), DownloadEngine.HLS_CHECKPOINT_NAME)
    waitFor { HlsCheckpoint.read(checkpoint)?.completed == 1 }
    first.pause(record.id)
    // The process died mid-download: the row still says DOWNLOADING, with a byte count nobody can trust.
    store.save(store.current(record.id)!!.copy(state = DownloadState.DOWNLOADING, bytesDone = 999_999))

    serve("/r/s1.ts", big)
    val second = engine()
    second.restore()
    second.restore() // idempotent: never a second worker
    second.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(TsJoin.of(seg0, big), library.items[record.id]!!.file.readBytes())
    assertEquals(1, count("/r/s0.ts"))
    assertEquals(1, library.insertCalls.get())
  }

  // ---------- truthful refusals ----------

  /** AES-128-CBC with PKCS#7, as an HLS packager writes a segment. */
  private fun encrypt(clear: ByteArray, key: ByteArray, iv: ByteArray): ByteArray =
    javax.crypto.Cipher.getInstance("AES/CBC/PKCS5Padding").run {
      init(javax.crypto.Cipher.ENCRYPT_MODE, javax.crypto.spec.SecretKeySpec(key, "AES"), javax.crypto.spec.IvParameterSpec(iv))
      doFinal(clear)
    }

  private val aesKey = ByteArray(16) { (it * 7 + 3).toByte() }

  private fun sequenceIv(sequence: Int) = ByteArray(16).also { it[15] = sequence.toByte() }

  @Test fun aClearKeyAes128StreamIsDecryptedIntoTheSameFileAnUnencryptedOneGives() = runBlocking {
    // No IV on the tag, so segment N's is its media sequence number — the rule players follow.
    playlist("/c/index.m3u8", mediaPlaylist("s0.ts", "s1.ts", extra = "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n"))
    serve("/c/key.bin", aesKey)
    serve("/c/s0.ts", encrypt(seg0, aesKey, sequenceIv(0)))
    serve("/c/s1.ts", encrypt(seg1, aesKey, sequenceIv(1)))
    val engine = engine()
    val record = engine.enqueue(request("/c/index.m3u8"))
    engine.awaitIdle()

    assertEquals(store.current(record.id)!!.errorMessage, DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals("decrypted, byte for byte as the clear stream", TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
    // Once to look inside the first segment while planning, once for the download — never once per segment.
    assertEquals("the key is fetched once for the whole download", 2, count("/c/key.bin"))
  }

  @Test fun anAes128DownloadInterruptedInsideASegmentResumesToTheSameBytesAnUninterruptedOneGives() = runBlocking {
    val big = other + other + other + other
    fun serveStream(prefix: String, throttleSecond: Boolean) {
      playlist("$prefix/index.m3u8", mediaPlaylist("s0.ts", "s1.ts", "s2.ts", extra = "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n"))
      serve("$prefix/key.bin", aesKey)
      serve("$prefix/s0.ts", encrypt(seg0, aesKey, sequenceIv(0)))
      serve("$prefix/s1.ts", encrypt(big, aesKey, sequenceIv(1)), throttle = throttleSecond)
      serve("$prefix/s2.ts", encrypt(seg1, aesKey, sequenceIv(2)))
    }

    // The reference: the same stream downloaded without being touched.
    serveStream("/ref", throttleSecond = false)
    val reference = engine().let { e ->
      val r = e.enqueue(request("/ref/index.m3u8"))
      e.awaitIdle()
      assertEquals(store.current(r.id)!!.errorMessage, DownloadState.COMPLETED, store.current(r.id)!!.state)
      library.items[r.id]!!.file.readBytes()
    }
    assertArrayEquals("the reference is the clear stream", TsJoin.of(seg0, big, seg1), reference)

    // The interrupted one: paused while the second (large, slow) segment is still arriving.
    serveStream("/cut", throttleSecond = true)
    val engine = engine(settings = DownloadSettings.DEFAULT.copy(connectionsPerFile = 1))
    val record = engine.enqueue(request("/cut/index.m3u8"))
    val checkpoint = File(paths.workDir(record.id), DownloadEngine.HLS_CHECKPOINT_NAME)
    waitFor { HlsCheckpoint.read(checkpoint)?.completed == 1 }
    engine.pause(record.id)
    assertEquals(DownloadState.PAUSED, store.current(record.id)!!.state)

    serveStream("/cut", throttleSecond = false)
    engine.resume(record.id)
    engine.awaitIdle()

    assertEquals(store.current(record.id)!!.errorMessage, DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals("resumed == uninterrupted, byte for byte", reference, library.items[record.id]!!.file.readBytes())
    assertEquals("the segment finished before the interruption is not fetched again", 1, count("/cut/s0.ts"))
  }

  @Test fun anExplicitIvAndAKeyBehindAnotherPathAreHonoured() = runBlocking {
    val iv = ByteArray(16) { (0xA0 + it).toByte() }
    val hex = "0x" + iv.joinToString("") { "%02X".format(it) }
    playlist("/x/index.m3u8", mediaPlaylist("s0.ts", "s1.ts", extra = "#EXT-X-KEY:METHOD=AES-128,URI=\"../keys/k1\",IV=$hex\n"))
    serve("/keys/k1", aesKey)
    serve("/x/s0.ts", encrypt(seg0, aesKey, iv))
    serve("/x/s1.ts", encrypt(seg1, aesKey, iv))
    val engine = engine()
    val record = engine.enqueue(request("/x/index.m3u8"))
    engine.awaitIdle()
    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
  }

  @Test fun aKeyThatIsNotAKeyNeverTurnsIntoAGarbageFile() = runBlocking {
    playlist("/h/index.m3u8", mediaPlaylist("s0.ts", extra = "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n"))
    routes["/h/key.bin"] = { MockResponse().setHeader("Content-Type", "text/html").setBody("<html>sign in</html>") }
    serve("/h/s0.ts", encrypt(seg0, aesKey, sequenceIv(0)))
    val engine = engine()
    val record = engine.enqueue(request("/h/index.m3u8"))
    engine.awaitIdle()
    assertEquals(DownloadState.FAILED, store.current(record.id)!!.state)
    assertTrue(library.items.isEmpty())
  }

  @Test fun aWrongKeyFailsInsteadOfSavingNoise() = runBlocking {
    playlist("/w/index.m3u8", mediaPlaylist("s0.ts", extra = "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n"))
    serve("/w/key.bin", ByteArray(16) { 9 })
    serve("/w/s0.ts", encrypt(seg0, aesKey, sequenceIv(0)))
    val engine = engine()
    val record = engine.enqueue(request("/w/index.m3u8"))
    engine.awaitIdle()
    assertEquals(DownloadState.FAILED, store.current(record.id)!!.state)
    assertTrue(library.items.isEmpty())
  }

  @Test fun anAes128StreamWhoseKeyIsForbiddenIsAnAccessProblemNotDrm() = runBlocking {
    playlist("/f4/index.m3u8", mediaPlaylist("s0.ts", extra = "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n"))
    routes["/f4/key.bin"] = { MockResponse().setResponseCode(403) }
    serve("/f4/s0.ts", encrypt(seg0, aesKey, sequenceIv(0)))
    val engine = engine()
    val record = engine.enqueue(request("/f4/index.m3u8"))
    engine.awaitIdle()
    val row = store.current(record.id)!!
    assertEquals(DownloadState.FAILED, row.state)
    assertTrue("not mislabelled as DRM: ${row.errorCode}", row.errorCode != DownloadErrorCode.DRM_PROTECTED)
  }

  @Test fun sampleAesHlsFailsAsProtectedWithoutTouchingASegmentOrKey() = runBlocking {
    playlist("/e/index.m3u8", mediaPlaylist("s0.ts", extra = "#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://key\",KEYFORMAT=\"com.apple.streamingkeydelivery\"\n"))
    val engine = engine()
    val record = engine.enqueue(request("/e/index.m3u8"))
    engine.awaitIdle()

    val row = store.current(record.id)!!
    assertEquals(DownloadState.FAILED, row.state)
    assertEquals(DownloadErrorCode.DRM_PROTECTED, row.errorCode)
    assertEquals(listOf("/e/index.m3u8"), requests.map { it.requestUrl!!.encodedPath })
    assertTrue(library.items.isEmpty())
    assertTrue("a protected source is never retried", delays.isEmpty())
  }

  @Test fun aLiveStreamFailsAsUnsupported() = runBlocking {
    playlist("/l/index.m3u8", mediaPlaylist("s0.ts", endList = false))
    val engine = engine()
    val record = engine.enqueue(request("/l/index.m3u8"))
    engine.awaitIdle()
    assertEquals(DownloadErrorCode.LIVE_UNSUPPORTED, store.current(record.id)!!.errorCode)
    assertEquals(0, count("/l/s0.ts"))
  }

  @Test fun anAudioOnlyResultIsNotAVideoDownload() = runBlocking {
    playlist("/ao/index.m3u8", mediaPlaylist("s0.ts"))
    serve("/ao/s0.ts", seg0)
    val engine = engine(inspector = MediaInspector { video().copy(hasVideo = false, width = null, height = null) })
    val record = engine.enqueue(request("/ao/index.m3u8"))
    engine.awaitIdle()
    assertEquals(DownloadErrorCode.UNSUPPORTED_FORMAT, store.current(record.id)!!.errorCode)
    assertTrue(library.items.isEmpty())
  }

  // ---------- audio-only streams ----------

  /** A packed-audio HLS segment: an (empty) ID3 tag in front of ADTS frames, as an audio-only packager writes it. */
  private fun packed(adts: ByteArray) = byteArrayOf(0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0) + adts

  @Test fun aMultivariantOfSoundOnlyVariantsIsAnAudioFileWithTheBestBitrateInIt() = runBlocking {
    val aac = fixture("/media/formats/audio.aac")
    playlist(
      "/ao/master.m3u8",
      """
      #EXTM3U
      #EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.2"
      lo/index.m3u8
      #EXT-X-STREAM-INF:BANDWIDTH=128000,CODECS="mp4a.40.2"
      hi/index.m3u8
      """,
    )
    playlist("/ao/lo/index.m3u8", mediaPlaylist("s0.aac"))
    playlist("/ao/hi/index.m3u8", mediaPlaylist("s0.aac", "s1.aac"))
    serve("/ao/lo/s0.aac", packed(aac))
    serve("/ao/hi/s0.aac", packed(aac))
    serve("/ao/hi/s1.aac", packed(aac))

    val context = RequestContext("VidoraX-Test-UA", null, null, emptyMap(), useCookies = false)
    val probed = engine().probe(ProbeRequest(server.url("/ao/master.m3u8").toString(), SourceKind.HLS, null, context))
    val success = probed as ProbeResult.Success
    assertEquals("offered as an audio file", Container.AAC, success.container)
    assertTrue("with its qualities", success.variants.size == 2)

    val engine = engine()
    val record = engine.enqueue(request("/ao/master.m3u8"))
    engine.awaitIdle()
    val done = store.current(record.id)!!
    assertEquals(done.errorMessage, DownloadState.COMPLETED, done.state)
    val saved = library.items[record.id]!!.file
    assertTrue("saved as .aac: ${saved.name}", saved.name.endsWith(".aac"))
    assertArrayEquals("the ID3 tags are gone, the sound is the two ADTS runs in order", aac + aac, saved.readBytes())
  }

  @Test fun aSoundOnlyMediaPlaylistEnqueuedDirectlyIsSavedAsAudioToo() = runBlocking {
    val aac = fixture("/media/formats/audio.aac")
    playlist("/ap/index.m3u8", mediaPlaylist("s0.aac"))
    serve("/ap/s0.aac", packed(aac))
    val engine = engine()
    val record = engine.enqueue(request("/ap/index.m3u8"))
    engine.awaitIdle()
    assertEquals(store.current(record.id)!!.errorMessage, DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(aac, library.items[record.id]!!.file.readBytes())
  }

  // ---------- transient failures ----------

  @Test fun aPlaylistServerErrorIsWaitedOutNotReported() = runBlocking {
    val calls = AtomicInteger(0)
    routes["/t/index.m3u8"] = {
      if (calls.incrementAndGet() <= 2) MockResponse().setResponseCode(503)
      else MockResponse().setBody(mediaPlaylist("s0.ts"))
    }
    serve("/t/s0.ts", seg0)
    val engine = engine()
    val record = engine.enqueue(request("/t/index.m3u8"))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertTrue(DownloadState.WAITING_RETRY in store.stateHistory(record.id))
    assertEquals(DownloadEngine.CLASSIFY_RETRY_DELAYS_MS.take(2), delays.toList())
  }

  @Test fun aSegmentServerErrorIsRetriedFromTheSameSegment() = runBlocking {
    val calls = AtomicInteger(0)
    playlist("/s/index.m3u8", mediaPlaylist("s0.ts", "s1.ts"))
    serve("/s/s0.ts", seg0)
    routes["/s/s1.ts"] = {
      if (calls.incrementAndGet() == 1) MockResponse().setResponseCode(503) else MockResponse().setBody(Buffer().write(seg1))
    }
    val engine = engine()
    val record = engine.enqueue(request("/s/index.m3u8"))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
    assertEquals(1, count("/s/s0.ts"))
  }

  @Test fun anExpiredSegmentLinkReReadsThePlaylistOnceAndContinues() = runBlocking {
    val playlistReads = AtomicInteger(0)
    routes["/x/index.m3u8"] = {
      val n = playlistReads.incrementAndGet()
      MockResponse().setBody(mediaPlaylist("s0.ts?tok=$n", "s1.ts?tok=$n"))
    }
    routes["/x/s0.ts"] = { MockResponse().setBody(Buffer().write(seg0)) }
    routes["/x/s1.ts"] = { r ->
      if (r.requestUrl!!.queryParameter("tok") == "1") MockResponse().setResponseCode(403)
      else MockResponse().setBody(Buffer().write(seg1))
    }
    val engine = engine()
    val record = engine.enqueue(request("/x/index.m3u8"))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertEquals(2, playlistReads.get())
    assertArrayEquals(TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
    assertEquals("the segment finished before the refresh is kept", 1, count("/x/s0.ts"))
  }

  @Test fun aStreamThatNeedsTheBrowsingSessionGetsItForPlaylistsAndSegments() = runBlocking {
    val sessionHttp = HttpClient.create(cookies = { "sid=user" }, urlPolicy = UrlPolicy.ALLOW_ALL)
    val cookieRequired = { bytes: ByteArray?, body: String? ->
      { r: RecordedRequest ->
        if (r.getHeader("Cookie") != "sid=user") MockResponse().setResponseCode(403)
        else if (body != null) MockResponse().setBody(body) else MockResponse().setBody(Buffer().write(bytes!!))
      }
    }
    routes["/c/index.m3u8"] = cookieRequired(null, mediaPlaylist("s0.ts", "s1.ts"))
    routes["/c/s0.ts"] = cookieRequired(seg0, null)
    routes["/c/s1.ts"] = cookieRequired(seg1, null)
    val engine = DownloadEngine(
      store = store,
      prober = RealProber(Probe(sessionHttp, HlsPlanner(sessionHttp))),
      transfers = RealTransfers(ProgressiveTransfer(sessionHttp)),
      verification = RealVerification,
      inspector = MediaInspector { video() },
      library = library,
      paths = paths,
      scope = scope,
      hls = RealHlsDownloads(HlsPlanner(sessionHttp), HlsTransfer(sessionHttp)),
      retryDelay = { delays += it },
      idFactory = { "sess-${ids.incrementAndGet()}" },
    )

    val record = engine.enqueue(request("/c/index.m3u8"))
    engine.awaitIdle()

    assertEquals(DownloadState.COMPLETED, store.current(record.id)!!.state)
    assertArrayEquals(TsJoin.of(seg0, seg1), library.items[record.id]!!.file.readBytes())
    assertTrue(store.current(record.id)!!.request.useCookies)
    assertEquals("one refused try without the session, then everything with it", 1, requests.count { it.getHeader("Cookie") == null })
  }

  @Test fun aSegmentThatIsGoneFailsAsASegmentFailure() = runBlocking {
    playlist("/g/index.m3u8", mediaPlaylist("s0.ts", "missing.ts"))
    serve("/g/s0.ts", seg0)
    val engine = engine()
    val record = engine.enqueue(request("/g/index.m3u8"))
    engine.awaitIdle()
    assertEquals(DownloadErrorCode.SEGMENT_FAILED, store.current(record.id)!!.errorCode)
    assertNull(library.items[record.id])
  }

  @Test fun aDownloadWaitingToRetryCanBePaused() = runBlocking {
    routes["/w/index.m3u8"] = { MockResponse().setResponseCode(503) }
    val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
    val waiting = DownloadEngine(
      store = store,
      prober = RealProber(Probe(http)),
      transfers = RealTransfers(ProgressiveTransfer(http)),
      verification = RealVerification,
      inspector = MediaInspector { video() },
      library = library,
      paths = paths,
      scope = scope,
      hls = RealHlsDownloads(HlsPlanner(http), HlsTransfer(http)),
      retryDelay = { gate.await() },
      idFactory = { "wait-${ids.incrementAndGet()}" },
    )
    val record = waiting.enqueue(request("/w/index.m3u8"))
    waitFor { store.current(record.id)?.state == DownloadState.WAITING_RETRY }

    waiting.pause(record.id)

    assertEquals(DownloadState.PAUSED, store.current(record.id)!!.state)
    waiting.awaitIdle()
    assertEquals(DownloadState.PAUSED, store.current(record.id)!!.state)
  }
}
