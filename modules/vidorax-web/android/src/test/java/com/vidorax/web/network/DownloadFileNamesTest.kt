package com.vidorax.web.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Formats guide: a browser download keeps the name the site gives. Android's URLUtil.guessFileName saved
 * `song.mp3` sent as `application/octet-stream` as `song.bin`, and `beat.mid` sent as `audio/midi` as `beat.rtx`.
 */
class DownloadFileNamesTest {
  /** A small MimeTypeMap with Android's odd mappings that caused the renames. */
  private val types = object : DownloadFileNames.Types {
    private val byExtension = mapOf(
      "mp3" to "audio/mpeg", "pdf" to "application/pdf", "apk" to "application/vnd.android.package-archive",
      "mid" to "audio/sp-midi", "md" to "text/markdown", "txt" to "text/plain", "zip" to "application/zip",
      "gz" to "application/gzip", "epub" to "application/epub+zip",
    )
    private val byType = mapOf(
      "application/octet-stream" to "bin", "audio/midi" to "rtx", "application/pdf" to "pdf", "audio/mpeg" to "mp3",
      "image/png" to "png",
    )
    override fun mimeTypeOf(extension: String) = byExtension[extension]
    override fun extensionOf(mimeType: String) = byType[mimeType]
  }

  private fun name(url: String, disposition: String? = null, mime: String? = null) =
    DownloadFileNames.fileName(url, disposition, mime, types)

  @Test fun aGenericTypeNeverRenamesTheFile() {
    for (file in listOf("song.mp3", "report.pdf", "app.apk", "notes.md", "pack.7z", "model.3mf", "photo.cr2")) {
      assertEquals(file, name("https://cdn.example.com/d/$file", null, "application/octet-stream"))
      assertEquals(file, name("https://cdn.example.com/get?id=1", "attachment; filename=\"$file\"", "application/octet-stream"))
    }
  }

  @Test fun anExactTypeThatDisagreesNeverRenamesTheFile() {
    assertEquals("beat.mid", name("https://example.com/beat.mid", null, "audio/midi"))
    assertEquals("backup.tar.gz", name("https://example.com/backup.tar.gz", null, "application/x-tar"))
    assertEquals("clip.ts", name("https://example.com/clip.ts", null, "video/mp2t"))
    assertEquals("my.holiday.photos.zip", name("https://example.com/my.holiday.photos.zip", null, "application/zip"))
  }

  @Test fun theContentDispositionNameWins() {
    assertEquals("Annual Report.pdf", name("https://example.com/dl/123", "attachment; filename=\"Annual Report.pdf\""))
    assertEquals("résumé.pdf", name("https://example.com/dl/123", "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf"))
  }

  @Test fun anExtensionIsAddedOnlyWhenTheNameHasNone() {
    assertEquals("report.pdf", name("https://example.com/files/report", null, "application/pdf"))
    assertEquals("readme.txt", name("https://example.com/readme", null, "text/plain; charset=utf-8"))
    assertEquals("blob", name("https://example.com/blob", null, "application/octet-stream"))
    assertEquals("download.png", name("https://example.com/", null, "image/png"))
  }

  @Test fun aServerScriptNameTakesTheTypesExtension() {
    assertEquals("download.pdf", name("https://example.com/download.php?id=7", null, "application/pdf"))
    assertEquals("get.mp3", name("https://example.com/get.aspx?f=1", null, "audio/mpeg"))
    // Named by the site: kept as it is.
    assertEquals("index.php", name("https://example.com/x", "attachment; filename=index.php", "application/x-httpd-php"))
  }

  @Test fun theNameIsCleaned() {
    assertEquals("passwd", name("https://example.com/x", "attachment; filename=\"../../etc/passwd\""))
    assertEquals("evil.txt", name("https://example.com/x", "attachment; filename=\"C:\\\\temp\\\\evil.txt\""))
    assertEquals("hidden.txt", name("https://example.com/x", "attachment; filename=\".hidden.txt\""))
    assertEquals("_CON.txt", name("https://example.com/x", "attachment; filename=\"CON.txt\""))
    assertEquals("a_b_c.txt", name("https://example.com/x", "attachment; filename=\"a:b*c.txt\""))
    val long = name("https://example.com/x", "attachment; filename=\"${"a".repeat(300)}.mkv\"")
    assertTrue(long.length <= DownloadFileNames.MAX_NAME_LENGTH)
    assertTrue(long.endsWith(".mkv"))
  }

  @Test fun aNamedFileIsSavedWithAndroidsTypeForItsExtension() {
    // A generic server type: the name says what it is.
    assertEquals("audio/mpeg", DownloadFileNames.mimeType("song.mp3", "application/octet-stream", types))
    assertEquals("application/pdf", DownloadFileNames.mimeType("report.pdf", null, types))
    assertEquals("application/epub+zip", DownloadFileNames.mimeType("book.epub", "binary/octet-stream", types))
    // A server type that disagrees with Android's table: Android's, or its media store renames `beat.mid` `beat.mid.rtx`.
    assertEquals("audio/sp-midi", DownloadFileNames.mimeType("beat.mid", "audio/midi", types))
    assertEquals("application/gzip", DownloadFileNames.mimeType("backup.tar.gz", "application/x-tar", types))
    assertEquals("application/zip", DownloadFileNames.mimeType("photos.zip", "application/zip; charset=binary", types))
  }

  @Test fun anExtensionAndroidDoesNotKnowGetsTheGenericType() {
    // `text/plain` would make Android's media store save `notes.log` as `notes.log.txt`.
    assertEquals("application/octet-stream", DownloadFileNames.mimeType("notes.log", "text/plain", types))
    assertEquals("application/octet-stream", DownloadFileNames.mimeType("data.xyz", null, types))
  }

  @Test fun aNameWithNoExtensionKeepsTheServersType() {
    assertEquals("text/plain", DownloadFileNames.mimeType("README", "text/plain; charset=utf-8", types))
    assertNull(DownloadFileNames.mimeType("blob", null, types))
  }

  @Test fun aHashInTheNameIsReplacedSoTheSavedFileKeepsItsWholeName() {
    // samples.ffmpeg.org/r3d/build%2312_2k-Dark-4200k-1-3.R3D was saved as "build": DownloadManager reads the name
    // through a file:// URI, where `#` starts a fragment.
    assertEquals("build_12_2k-Dark-4200k-1-3.R3D", name("https://samples.ffmpeg.org/r3d/build%2312_2k-Dark-4200k-1-3.R3D"))
    assertEquals("track_1.mp3", name("https://x.org/get?id=1", "attachment; filename=\"track#1.mp3\"", "audio/mpeg"))
  }
}
