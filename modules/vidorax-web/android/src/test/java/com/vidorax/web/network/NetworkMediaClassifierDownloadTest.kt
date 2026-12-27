package com.vidorax.web.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NetworkMediaClassifierDownloadTest {
  private fun classify(url: String, mimeType: String?, contentDisposition: String? = null) =
    NetworkMediaClassifier.classifyDownload(url, mimeType, contentDisposition)

  @Test
  fun manifestsThatTheWebViewCannotRenderAreClaimed() {
    assertEquals(NetworkMediaHint.MANIFEST_DASH, classify("https://cdn.example.com/v/manifest.mpd", "application/dash+xml"))
    assertEquals(NetworkMediaHint.MANIFEST_HLS, classify("https://cdn.example.com/v/master", "application/vnd.apple.mpegurl"))
    assertEquals(NetworkMediaHint.MANIFEST_HLS, classify("https://cdn.example.com/v/master", "application/x-mpegURL; charset=utf-8"))
    assertEquals(NetworkMediaHint.MANIFEST_DASH, classify("https://cdn.example.com/v/stream.mpd", "application/octet-stream"))
    assertEquals(NetworkMediaHint.MANIFEST_DASH, classify("https://cdn.example.com/play", "application/vnd.ms-sstr+xml"))
    assertEquals(NetworkMediaHint.MANIFEST_DASH, classify("https://cdn.example.com/v/movie.ism/Manifest", "text/xml"))
  }

  @Test
  fun flashMp4ThreeGpp2AndDivxFilesAreVideos() {
    // By type.
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/a.f4v", "video/x-f4v"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/a.3g2", "video/3gpp2"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/a.divx", "video/divx"))
    // By name when the server says nothing useful.
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/files/show.F4V", "application/octet-stream"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/files/clip.3g2", "application/octet-stream"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/dl?id=2", null, "attachment; filename=movie.divx"))
    // F4: MPEG program streams.
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://archive.example.org/download/film/film.mpg", "video/mpeg"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://dvd.example.com/VTS_01_1.VOB", "video/dvd"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/files/clip.mpeg", "application/octet-stream"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/dl?id=3", null, "attachment; filename=VTS_01_1.vob"))
  }

  @Test
  fun videoFilesByTypeOrName() {
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/clip.mov", "video/quicktime"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/dl?id=4", "video/mp4", "attachment; filename=\"a.mp4\""))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/files/movie.MKV", "application/octet-stream"))
    assertEquals(
      NetworkMediaHint.PROGRESSIVE,
      classify("https://drive.example.com/uc?export=download&id=9", "application/octet-stream", "attachment; filename*=UTF-8''holiday%20clip.mp4"),
    )
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/get.php?f=9", null, "attachment; filename=trip.webm"))
  }

  @Test
  fun matroskaFlashVideoAndTransportStreamFilesAreVideos() {
    // A `.ts` the WebView downloads is a file the user opened (players fetch HLS segments, never download them).
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://archive.example.org/rec/news.ts", "video/mp2t"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/files/match.TS", "application/octet-stream"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/dl?id=7", null, "attachment; filename=\"capture.ts\""))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/a.mkv", "video/x-matroska"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/a.flv", "video/x-flv"))
    assertEquals(NetworkMediaHint.PROGRESSIVE, classify("https://cdn.example.com/files/old.flv", "application/octet-stream"))
  }

  @Test
  fun unnamedBinariesAreAskedAbout() {
    assertEquals(NetworkMediaHint.UNKNOWN, classify("https://cdn.example.com/m/o/5e1d0c", "application/octet-stream"))
    assertEquals(NetworkMediaHint.UNKNOWN, classify("https://cdn.example.com/download.php?id=3", "application/force-download"))
    assertEquals(NetworkMediaHint.UNKNOWN, classify("https://cdn.example.com/blob", null))
  }

  @Test
  fun everythingElseStaysWithTheSystemDownloader() {
    assertNull(classify("https://example.com/report.pdf", "application/pdf"))
    assertNull(classify("https://example.com/app.apk", "application/vnd.android.package-archive"))
    assertNull(classify("https://example.com/files/pack.zip", "application/octet-stream"))
    assertNull(classify("https://example.com/song.mp3", "audio/mpeg"))
    assertNull(classify("https://example.com/dl", "application/octet-stream", "attachment; filename=\"notes.txt\""))
    assertNull(classify("https://rr3---sn.googlevideo.com/videoplayback?id=1", "video/mp4"))
    assertNull(classify("ftp://example.com/clip.mp4", "video/mp4"))
  }
}
