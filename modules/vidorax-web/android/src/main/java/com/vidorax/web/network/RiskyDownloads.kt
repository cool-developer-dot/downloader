package com.vidorax.web.network

import java.net.URI
import java.net.URLDecoder
import java.util.Locale

/**
 * H17 Dangerous File Warning (#157), native half: a WebView download whose name (its Content-Disposition file name, or
 * the URL's last path segment) or MIME type says it installs an app or runs a program. The lists and rules are those of
 * `src/media-detection/adapters/dangerous-download.ts` — `dangerous-download.native-parity.test.ts` keeps the lists
 * equal — and, as there, a video (by MIME type) is never risky.
 */
internal object RiskyDownloads {
  val EXTENSIONS: Set<String> = setOf(
    "apk", "apks", "xapk", "exe", "msi", "bat", "cmd", "scr", "jar", "vbs", "sh", "dex",
    "com", "pif", "ps1", "hta", "wsf", "cpl", "lnk",
    // Formats guide 5.3 / 7.2: every program, installer, script, extension, firmware and macro document.
    "msix", "msixbundle", "appx", "appxbundle", "dll", "sys", "ocx", "reg", "inf",
    "aab", "ipa", "pkg", "mpkg", "deb", "rpm", "appimage", "flatpakref", "snap",
    "bash", "run", "crx", "xpi", "vsix", "py", "pl", "rb", "war", "class", "wasm",
    "fw", "rom", "hex", "uf2",
    "docm", "dotm", "xlsm", "xltm", "xlsb", "xlam", "pptm", "potm", "ppsm", "ppam", "sldm", "accdb", "mdb",
  )

  /**
   * Formats guide part 6: files that are always DRM-protected (FairPlay songs, Audible books, Adobe DRM tickets,
   * Kindle store books). They are never downloaded; the browser says so instead.
   */
  val PROTECTED_EXTENSIONS: Set<String> = setOf("m4p", "aax", "aa", "acsm", "azw", "azw3", "kfx")

  val PROTECTED_MIME_TYPES: Set<String> = setOf(
    "application/vnd.adobe.adept+xml",
    "audio/vnd.audible.aax",
    "audio/x-pn-audibleaudio",
    "audio/audible",
    "audio/x-m4p",
    "application/vnd.amazon.ebook",
    "application/vnd.amazon.mobi8-ebook",
  )

  /** P8 #461: names a person reads as a video, picture, document or subtitle (`HARMLESS_EXTENSIONS` in JavaScript). */
  val HARMLESS_EXTENSIONS: Set<String> = setOf(
    "mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "flv", "f4v", "ts", "3gp", "3g2", "mpg", "mpeg", "vob", "divx",
    "mp3", "m4a", "aac", "wav", "ogg", "opus",
    "jpg", "jpeg", "png", "gif", "webp", "heic", "bmp",
    "pdf", "txt", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "srt", "vtt", "ass", "ssa", "sub",
  )

  val MIME_TYPES: Set<String> = setOf(
    "application/vnd.android.package-archive",
    "application/x-msdownload",
    "application/x-ms-dos-executable",
    "application/x-msdos-program",
    "application/x-dosexec",
    "application/x-executable",
    "application/x-msi",
    "application/x-ms-installer",
    "application/x-ole-storage",
    "application/x-bat",
    "application/x-msdos-batch",
    "application/java-archive",
    "application/x-java-archive",
    "application/x-sh",
    "application/x-shellscript",
    "text/x-shellscript",
    "text/x-sh",
    "application/x-vbscript",
    "text/vbscript",
    "application/x-dex",
    // Formats guide 5.3 / 7.2.
    "application/x-debian-package",
    "application/vnd.debian.binary-package",
    "application/x-rpm",
    "application/x-redhat-package-manager",
    "application/x-chrome-extension",
    "application/x-xpinstall",
    "application/wasm",
    "application/java-vm",
    "application/x-python",
    "text/x-python",
    "application/x-perl",
    "text/x-perl",
    "application/x-ruby",
    "text/x-ruby",
    "application/x-ms-shortcut",
    "application/vnd.ms-word.document.macroenabled.12",
    "application/vnd.ms-word.template.macroenabled.12",
    "application/vnd.ms-excel.sheet.macroenabled.12",
    "application/vnd.ms-excel.template.macroenabled.12",
    "application/vnd.ms-excel.sheet.binary.macroenabled.12",
    "application/vnd.ms-excel.addin.macroenabled.12",
    "application/vnd.ms-powerpoint.presentation.macroenabled.12",
    "application/vnd.ms-powerpoint.template.macroenabled.12",
    "application/vnd.ms-powerpoint.slideshow.macroenabled.12",
    "application/vnd.ms-powerpoint.addin.macroenabled.12",
    "application/x-msaccess",
  )

  private val STREAMING_MANIFEST_TYPES = setOf(
    "application/vnd.apple.mpegurl",
    "application/x-mpegurl",
    "audio/mpegurl",
    "audio/x-mpegurl",
    "application/dash+xml", "application/vnd.ms-sstr+xml",
  )

  private val EXTENDED_FILE_NAME = Regex("filename\\*\\s*=\\s*(?:[\\w-]+'[^']*')?(\"?)([^\";]+)\\1", RegexOption.IGNORE_CASE)
  private val PLAIN_FILE_NAME = Regex("filename\\s*=\\s*(?:\"([^\"]*)\"|([^;]+))", RegexOption.IGNORE_CASE)

  fun isRisky(url: String, mimeType: String?, contentDisposition: String?): Boolean {
    val type = mimeType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT).orEmpty()
    if (type.startsWith("video/") || type in STREAMING_MANIFEST_TYPES) return false
    val names = listOf(fileNameFromContentDisposition(contentDisposition), fileNameFromUrl(url))
    if (names.any { extensionOf(it) in EXTENSIONS }) return true
    return type in MIME_TYPES
  }

  /** Formats guide part 6: an always-protected file by its name or MIME type (see [PROTECTED_EXTENSIONS]). */
  fun isProtected(url: String, mimeType: String?, contentDisposition: String?): Boolean {
    val type = mimeType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT).orEmpty()
    if (type in PROTECTED_MIME_TYPES) return true
    val names = listOf(fileNameFromContentDisposition(contentDisposition), fileNameFromUrl(url))
    return names.any { extensionOf(it) in PROTECTED_EXTENSIONS }
  }

  /**
   * P8 #461 Malware Warning: a name that pretends to be harmless — `clip.mp4.exe` (a double extension), or `clip.mp4`
   * sent as an app or program. Routed to the warning before detection sees it. A video by MIME type is never disguised
   * (streams name their segments oddly); its bytes are checked by the engine's probe instead.
   */
  fun isDisguised(url: String, mimeType: String?, contentDisposition: String?): Boolean {
    val type = mimeType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT).orEmpty()
    if (type.startsWith("video/") || type in STREAMING_MANIFEST_TYPES) return false
    val names = listOfNotNull(fileNameFromContentDisposition(contentDisposition), fileNameFromUrl(url))
    if (names.any(::hasDoubleExtension)) return true
    return type in MIME_TYPES && names.any { extensionOf(it) in HARMLESS_EXTENSIONS }
  }

  /** `clip.MP4.exe`: a harmless extension right before a program's. */
  fun hasDoubleExtension(name: String): Boolean {
    val base = name.trim().split('/', '\\').last()
    val last = extensionOf(base) ?: return false
    if (last !in EXTENSIONS) return false
    val inner = extensionOf(base.substring(0, base.length - last.length - 1)) ?: return false
    return inner in HARMLESS_EXTENSIONS
  }

  /** `filename*=` (decoded) first, then `filename=`; null when the header names no file. */
  fun fileNameFromContentDisposition(contentDisposition: String?): String? {
    if (contentDisposition.isNullOrBlank()) return null
    EXTENDED_FILE_NAME.find(contentDisposition)?.groupValues?.get(2)?.trim()?.let(::decodePercent)
      ?.takeIf { it.isNotEmpty() }?.let { return it }
    val plain = PLAIN_FILE_NAME.find(contentDisposition) ?: return null
    return (plain.groupValues[1].ifEmpty { plain.groupValues[2] }).trim().ifEmpty { null }
  }

  /** The URL's last path segment, decoded; null when the path has none. */
  fun fileNameFromUrl(url: String): String? {
    val path = runCatching { URI(url).rawPath }.getOrNull()
      ?: url.substringBefore('#').substringBefore('?').substringAfter("://", "").substringAfter('/', "")
    val last = path.split('/').lastOrNull { it.isNotEmpty() } ?: return null
    return decodePercent(last)
  }

  /** `archive.tar.SH` → `sh`; null for no dot, a leading dot only, or a trailing dot. */
  fun extensionOf(name: String?): String? {
    val base = name?.trim()?.split('/', '\\')?.lastOrNull() ?: return null
    val dot = base.lastIndexOf('.')
    if (dot <= 0 || dot == base.length - 1) return null
    return base.substring(dot + 1).lowercase(Locale.ROOT)
  }

  private fun decodePercent(value: String): String =
    runCatching { URLDecoder.decode(value.replace("+", "%2B"), "UTF-8") }.getOrDefault(value)
}

/** Where a WebView download goes (see VidoraWebModule's download hook). */
internal sealed interface WebDownloadRoute {
  /** A video: to the detection pipeline with this hint, as before. */
  data class Detect(val hint: NetworkMediaHint) : WebDownloadRoute

  /** H17: an app or program file: to JavaScript for the warning, then to DownloadManager only if confirmed. */
  data object Warn : WebDownloadRoute

  /** Everything else: Android's DownloadManager directly (named by [DownloadFileNames]). */
  data object System : WebDownloadRoute

  /** Formats guide part 6: an always-protected file. Never downloaded; JavaScript says why. */
  data object Protected : WebDownloadRoute

  companion object {
    /** The hint a [Warn] download is sent to JavaScript with (`WebDownloadEvent.hint`). */
    const val RISKY_HINT = "risky"

    /** The hint a [Protected] download is sent to JavaScript with, for the message only. */
    const val PROTECTED_HINT = "protected"

    fun of(url: String, mimeType: String?, contentDisposition: String?): WebDownloadRoute {
      if (RiskyDownloads.isProtected(url, mimeType, contentDisposition)) return Protected
      // P8 #461: a disguised program is warned about before detection could take its name for a video.
      if (RiskyDownloads.isDisguised(url, mimeType, contentDisposition)) return Warn
      NetworkMediaClassifier.classifyDownload(url, mimeType, contentDisposition)?.let { return Detect(it) }
      return if (RiskyDownloads.isRisky(url, mimeType, contentDisposition)) Warn else System
    }
  }
}
