package com.vidorax.media.plan

import com.vidorax.media.bridge.toJs
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.ProbeResult
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SourceKind
import com.vidorax.media.net.HttpClient
import com.vidorax.media.net.UrlPolicy
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * Opt-in live check of the engine's classifier against real servers (scripts/media-corpus). Does nothing unless
 * VIDORAX_CORPUS names a file of URLs (one per line, optional `<TAB>referer`); writes one JSON line per URL to
 * VIDORAX_CORPUS_OUT. Never part of the normal unit-test run.
 */
@RunWith(RobolectricTestRunner::class)
class LiveCorpusProbeHarness {
  private fun esc(s: String?): String =
    if (s == null) "null" else "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ") + "\""

  /** JSON of the wire map the app receives (`ProbeResult.toJs()`), nulls kept. */
  private fun json(v: Any?): String = when (v) {
    null -> "null"
    is Map<*, *> -> v.entries.joinToString(",", "{", "}") { "${esc(it.key.toString())}:${json(it.value)}" }
    is Iterable<*> -> v.joinToString(",", "[", "]") { json(it) }
    is Boolean, is Number -> v.toString()
    else -> esc(v.toString())
  }

  @Test fun probeCorpus() = runBlocking {
    val corpus = System.getenv("VIDORAX_CORPUS") ?: return@runBlocking
    val out = File(System.getenv("VIDORAX_CORPUS_OUT") ?: "corpus-probe.jsonl")
    val probe = Probe(HttpClient.create(urlPolicy = UrlPolicy.PUBLIC_ONLY))
    out.writeText("")
    val lines = File(corpus).readLines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }
    val atOnce = Semaphore(System.getenv("VIDORAX_CORPUS_PARALLEL")?.toIntOrNull() ?: 1)
    lines.map { line -> async(Dispatchers.IO) { atOnce.withPermit { probeLine(line, probe, out) } } }.awaitAll()
    Unit
  }

  private suspend fun probeLine(line: String, probe: Probe, out: File) {
    val parts = line.split('\t')
    val url = parts[0]
    val referer = parts.getOrNull(1)
    val ctx = RequestContext(System.getenv("VIDORAX_CORPUS_UA"), referer, null, emptyMap(), useCookies = false)
    val started = System.currentTimeMillis()
    var wire = "null"
    val json = try {
      // The kind the app's classifier hands the engine: a playlist or manifest by its name, a file by its bytes.
      val kind = when {
        Regex("\\.m3u8($|[?#])", RegexOption.IGNORE_CASE).containsMatchIn(url) -> SourceKind.HLS
        Regex("\\.mpd($|[?#])", RegexOption.IGNORE_CASE).containsMatchIn(url) -> SourceKind.DASH
        else -> null
      }
      val result = probe.probe(ProbeRequest(url = url, kind = kind, manifestText = null, request = ctx))
      wire = json(result.toJs())
      when (val r = result) {
        is ProbeResult.Success -> {
          val heights = r.variants.map { v -> "${v.height ?: "?"}${if (v.decodable) "" else "(x)"}${if (v.needsAudioMux) "+a" else ""}" }
          "{\"ok\":true,\"kind\":${esc(r.kind.name)},\"container\":${esc(r.container.name)},\"size\":${r.sizeBytes},\"resumable\":${r.resumable}," +
            "\"variants\":${esc(heights.joinToString(","))},\"audioTracks\":${r.audioTracks.size},\"mergesAudio\":${r.mergesAudio}," +
            "\"durationMs\":${r.durationMs},\"redirects\":${r.redirects},\"finalUrl\":${esc(r.finalUrl)}}"
        }
        is ProbeResult.Failure ->
          "{\"ok\":false,\"reason\":${esc(r.reason.name)},\"http\":${r.httpStatus},\"message\":${esc(r.message)},\"disguisedAs\":${esc(r.disguisedAs)}}"
      }
    } catch (t: Throwable) {
      "{\"ok\":false,\"threw\":${esc(t.javaClass.simpleName + ": " + t.message)}}"
    }
    synchronized(out) { out.appendText("{\"url\":${esc(url)},\"ms\":${System.currentTimeMillis() - started},\"probe\":$json,\"wire\":$wire}\n") }
  }
}
