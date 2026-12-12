package com.vidorax.media.engine

import com.vidorax.media.library.MediaMetadata
import com.vidorax.media.library.StoragePaths
import com.vidorax.media.model.DownloadSettings
import com.vidorax.media.model.EnqueueRequest
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SiteId
import com.vidorax.media.model.SourceKind
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.UrlPolicy
import com.vidorax.media.process.MediaProcessor
import com.vidorax.media.plan.DashPlanner
import com.vidorax.media.plan.HlsPlanner
import com.vidorax.media.plan.Probe
import com.vidorax.media.transfer.HlsTransfer
import com.vidorax.media.transfer.ProgressiveTransfer
import java.io.File
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * Opt-in live download of real links through the real engine (probe, planners, transfers, verifier). Does nothing
 * unless VIDORAX_DL_CORPUS names a file of `url<TAB>kind<TAB>maxHeight` lines (kind: progressive, hls, dash); each
 * finished file is copied to VIDORAX_DL_OUT and one JSON line per URL is written to VIDORAX_DL_OUT/results.jsonl.
 * The inspector is fixed metadata (no Media3 on the JVM): judge the files with ffprobe.
 */
@RunWith(RobolectricTestRunner::class)
class LiveCorpusDownloadHarness {
  @get:Rule val tmp = TemporaryFolder()

  private fun esc(s: String?): String =
    if (s == null) "null" else "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ") + "\""

  @Test fun downloadCorpus() = runBlocking {
    val corpus = System.getenv("VIDORAX_DL_CORPUS") ?: return@runBlocking
    val outDir = File(System.getenv("VIDORAX_DL_OUT") ?: "corpus-downloads").apply { mkdirs() }
    val results = File(outDir, "results.jsonl").apply { writeText("") }
    val ua = System.getenv("VIDORAX_CORPUS_UA")
    val dispatcher = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    val http = HttpClient.create(cookies = { null }, urlPolicy = UrlPolicy.PUBLIC_ONLY)
    try {
      for ((index, line) in File(corpus).readLines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }.withIndex()) {
        val parts = line.split('\t')
        val url = parts[0]
        val kind = when (parts.getOrNull(1)) { "hls" -> SourceKind.HLS; "dash" -> SourceKind.DASH; else -> SourceKind.PROGRESSIVE }
        val maxHeight = parts.getOrNull(2)?.toIntOrNull()
        val store = RecordingStore()
        val library = FakeLibrary()
        val paths = StoragePaths(tmp.newFolder("files$index"), tmp.newFolder("nobackup$index"))
        val probe = Probe(http, HlsPlanner(http), DashPlanner(http))
        val engine = DownloadEngine(
          store = store,
          prober = RealProber(probe),
          transfers = RealTransfers(ProgressiveTransfer(http)),
          verification = RealVerification,
          inspector = MediaInspector {
            MediaMetadata(
              durationMs = 10_000, width = 640, height = 360, bitrate = null, hasVideo = true, hasAudio = true,
              videoCodec = "video/avc", audioCodec = "audio/mp4a-latm", containerMimeType = "video/mp4",
            )
          },
          library = library,
          paths = paths,
          scope = CoroutineScope(dispatcher),
          hls = RealHlsDownloads(HlsPlanner(http), HlsTransfer(http)),
          dash = RealDashDownloads(probe),
          processing = RealMediaProcessing(MediaProcessor()),
          initialSettings = DownloadSettings.DEFAULT,
          idFactory = { "live-$index" },
        )
        val started = System.currentTimeMillis()
        val outcome = withTimeoutOrNull(((System.getenv("VIDORAX_DL_TIMEOUT_S")?.toLongOrNull() ?: 1500L) * 1000L)) {
          val record = engine.enqueue(
            EnqueueRequest(
              url = url, kind = kind, manifestText = null, audioUrl = null,
              variant = maxHeight?.let { VariantChoice(null, null, it) },
              request = RequestContext(ua, null, null, emptyMap(), useCookies = false),
              title = "t$index", site = SiteId.WEB, pageUrl = null, thumbnailUrl = null, durationMs = null,
              estimatedBytes = null, qualityLabel = null, saveToGallery = null,
            ),
          )
          engine.awaitIdle()
          record.id
        }
        val row = outcome?.let { store.current(it) }
        val item = library.items.values.firstOrNull()
        val copied = item?.file?.takeIf { it.exists() }?.let { f ->
          File(outDir, "out$index-${f.name}").also { f.copyTo(it, overwrite = true) }
        }
        results.appendText(
          "{\"url\":${esc(url)},\"ms\":${System.currentTimeMillis() - started},\"timeout\":${outcome == null}," +
            "\"state\":${esc(row?.state?.name)},\"error\":${esc(row?.errorCode?.name)},\"message\":${esc(row?.errorMessage)}," +
            "\"file\":${esc(copied?.name)},\"bytes\":${copied?.length() ?: 0}}\n",
        )
      }
    } finally {
      dispatcher.close()
    }
  }
}
