package com.vidorax.web.network

import android.webkit.MimeTypeMap
import java.util.Locale

/**
 * The name and MIME type a browser download is saved under in the phone's Downloads folder.
 *
 * Android's `URLUtil.guessFileName` replaces a name's extension with one picked from the server's MIME type whenever
 * the two disagree. A generic type (`application/octet-stream`, which most download buttons send) maps to `.bin`, so
 * `song.mp3`, `report.pdf` or `app.apk` were saved as `.bin`; with an exact type, `beat.mid` (`audio/midi`) became
 * `.rtx` and `backup.tar.gz` became `.tar`. As desktop browsers do, the name the site gives (Content-Disposition, else
 * the URL) is kept with its extension; a type's extension is added only when the name has none, or when the name
 * comes from a server script in the URL (`download.php`). The name is cleaned: no folders or `..`, no characters a
 * file name cannot hold, no leading dots, no reserved Windows names, and at most [MAX_NAME_LENGTH] characters with
 * its extension kept.
 */
internal object DownloadFileNames {
  const val MAX_NAME_LENGTH = 120

  /** Looks up MIME types and extensions; Android's MimeTypeMap at run time, a fake in tests. */
  interface Types {
    fun mimeTypeOf(extension: String): String?
    fun extensionOf(mimeType: String): String?
  }

  /**
   * MimeTypeMap first — the same table Android's media store checks a download's name against — and, for a few types
   * older Android versions lack, [EXTRA_TYPES].
   */
  object AndroidTypes : Types {
    override fun mimeTypeOf(extension: String): String? =
      runCatching { MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) }.getOrNull() ?: EXTRA_TYPES[extension]

    override fun extensionOf(mimeType: String): String? =
      EXTRA_EXTENSIONS[mimeType] ?: runCatching { MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType) }.getOrNull()
  }

  /** Types that tell nothing about the file: the name decides. */
  val GENERIC_TYPES: Set<String> = setOf(
    "application/octet-stream",
    "binary/octet-stream",
    "application/unknown",
    "application/download",
    "application/force-download",
    "application/x-download",
    "application/x-unknown",
    "application/binary",
  )

  /** Server script extensions a URL often ends with; a file served from one is named by its type instead. */
  private val SCRIPT_PAGE_EXTENSIONS = setOf("php", "asp", "aspx", "jsp", "cgi", "do", "action", "ashx", "axd")

  private val EXTRA_TYPES = mapOf(
    "mkv" to "video/x-matroska", "mka" to "audio/x-matroska", "webm" to "video/webm", "weba" to "audio/webm",
    "opus" to "audio/ogg", "flac" to "audio/flac", "m4b" to "audio/mp4", "aiff" to "audio/x-aiff", "aif" to "audio/x-aiff",
    "heic" to "image/heic", "heif" to "image/heif", "avif" to "image/avif", "jxl" to "image/jxl", "webp" to "image/webp",
    "epub" to "application/epub+zip", "md" to "text/markdown", "srt" to "application/x-subrip", "vtt" to "text/vtt",
    "7z" to "application/x-7z-compressed", "rar" to "application/vnd.rar", "zst" to "application/zstd",
    "apk" to "application/vnd.android.package-archive", "json" to "application/json", "csv" to "text/csv",
  )

  private val EXTRA_EXTENSIONS = mapOf(
    "audio/midi" to "mid", "audio/x-midi" to "mid", "audio/mpeg" to "mp3", "video/mp2t" to "ts", "image/jpeg" to "jpg",
    "text/plain" to "txt", "text/html" to "html", "application/x-tar" to "tar", "application/gzip" to "gz",
    "application/x-gzip" to "gz", "audio/mp4" to "m4a", "video/x-matroska" to "mkv", "audio/ogg" to "ogg",
    "application/vnd.rar" to "rar", "application/x-rar-compressed" to "rar", "application/x-7z-compressed" to "7z",
    "application/epub+zip" to "epub", "application/json" to "json", "text/csv" to "csv", "text/markdown" to "md",
  )

  // `#` too: DownloadManager turns the name into a file:// URI, where `#` starts a fragment and the rest of the name
  // was lost (`build#12_2k.R3D`, from `build%2312_2k.R3D`, was saved as `build`).
  private val UNSAFE_CHARS = Regex("[\\\\/:*?\"<>|%#\\u0000-\\u001f\\u007f]")
  private val RESERVED_NAMES = Regex("^(con|prn|aux|nul|com[0-9]|lpt[0-9])$", RegexOption.IGNORE_CASE)
  private val EXTENSION = Regex("^[A-Za-z0-9]{1,10}$")

  /** The name to save the download under. */
  fun fileName(url: String, contentDisposition: String?, mimeType: String?, types: Types = AndroidTypes): String {
    val fromHeader = RiskyDownloads.fileNameFromContentDisposition(contentDisposition)?.let(::clean)?.takeIf { it.isNotEmpty() }
    val named = fromHeader ?: RiskyDownloads.fileNameFromUrl(url)?.let(::clean)?.takeIf { it.isNotEmpty() }
    var name = named ?: "download"
    val extension = extensionOf(name)
    val scriptPage = fromHeader == null && extension != null && extension.lowercase(Locale.ROOT) in SCRIPT_PAGE_EXTENSIONS
    if (extension == null || scriptPage) {
      val typed = typeExtension(mimeType, types)
      if (typed != null) {
        val stem = if (scriptPage) name.substring(0, name.length - extension!!.length - 1) else name
        name = "${stem.ifEmpty { "download" }}.$typed"
      }
    }
    return limit(name)
  }

  /**
   * The MIME type to save the file with. Android's media store adds its own extension when a download's type and name
   * disagree (`beat.mid` sent as `audio/midi` became `beat.mid.rtx`, `notes.log` sent as `text/plain` became
   * `notes.log.txt`, `backup.tar.gz` became `backup.tar.gz.tar`), so a name with an extension is saved with Android's
   * own type for it, or the generic type when Android does not know the extension. Only a name with no extension keeps
   * the server's type. The right type also makes "Open with" offer the apps that can open the file.
   */
  fun mimeType(fileName: String, serverType: String?, types: Types = AndroidTypes): String? {
    val extension = extensionOf(fileName)?.lowercase(Locale.ROOT)
    if (extension != null) return types.mimeTypeOf(extension) ?: GENERIC_TYPE
    return serverType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT)?.takeIf { it.isNotEmpty() }
  }

  private const val GENERIC_TYPE = "application/octet-stream"

  /** `report.final.PDF` → `PDF`; null for no dot, a leading dot only, a trailing dot or a long or odd tail. */
  fun extensionOf(name: String): String? {
    val dot = name.lastIndexOf('.')
    if (dot <= 0 || dot == name.length - 1) return null
    return name.substring(dot + 1).takeIf { EXTENSION.matches(it) }
  }

  private fun typeExtension(mimeType: String?, types: Types): String? {
    val type = mimeType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT)?.takeIf { it.isNotEmpty() } ?: return null
    if (type in GENERIC_TYPES) return null
    val mapped = types.extensionOf(type)?.takeIf { EXTENSION.matches(it) }
    return mapped ?: when {
      type == "text/html" -> "html"
      type.startsWith("text/") -> "txt"
      else -> null
    }
  }

  /** The last path part, without characters a file name cannot hold, leading dots or trailing dots and spaces. */
  private fun clean(raw: String): String {
    val last = raw.split('/', '\\').lastOrNull { it.isNotBlank() } ?: return ""
    var name = last.replace(UNSAFE_CHARS, "_").trim().trimStart('.').trimEnd('.', ' ')
    if (name == "" || name.all { it == '_' }) return ""
    val stem = name.substringBefore('.')
    if (RESERVED_NAMES.matches(stem)) name = "_$name"
    return name
  }

  /** At most [MAX_NAME_LENGTH] characters, keeping the extension. */
  private fun limit(name: String): String {
    if (name.length <= MAX_NAME_LENGTH) return name
    val extension = extensionOf(name)
    if (extension == null) return name.take(MAX_NAME_LENGTH).trimEnd('.', ' ')
    val stem = name.substring(0, name.length - extension.length - 1)
    return stem.take(MAX_NAME_LENGTH - extension.length - 1).trimEnd('.', ' ') + "." + extension
  }
}
