package com.vidorax.media.bridge

import com.vidorax.media.InvalidRequestException
import com.vidorax.media.analyze.PageFetchRequest
import com.vidorax.media.engine.PreferredExtensions
import com.vidorax.media.library.Titles
import com.vidorax.media.model.BasicCredentials
import com.vidorax.media.model.DownloadSettings
import com.vidorax.media.model.DownloadWindow
import com.vidorax.media.model.EnqueueRequest
import com.vidorax.media.model.LegacyMetadata
import com.vidorax.media.model.LibraryQuery
import com.vidorax.media.model.LibrarySort
import com.vidorax.media.model.LowMemoryMode
import com.vidorax.media.model.ProbeRequest
import com.vidorax.media.model.RequestContext
import com.vidorax.media.model.SiteId
import com.vidorax.media.model.SourceKind
import com.vidorax.media.model.VariantChoice
import com.vidorax.media.model.WireEnum
import com.vidorax.media.model.wireValueOf
import com.vidorax.media.net.FtpUrl
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

// Function arguments of src/VidoraMedia.types.ts as Expo converts them from JavaScript. Every field has a default so
// optional keys may be missing; toModel() validates and rejects malformed input with ERR_INVALID_REQUEST. Unions stay
// strings here so an unknown value gets that code instead of a conversion error.

data class RequestContextRecord(
  @Field val userAgent: String? = null,
  @Field val referer: String? = null,
  @Field val origin: String? = null,
  @Field val headers: Map<String, String>? = null,
  @Field val useCookies: Boolean = false,
  @Field val cookieProfile: String? = null,
) : Record {
  fun toModel() = RequestContext(
    userAgent = userAgent.nonBlank(),
    referer = referer.nonBlank(),
    origin = origin.nonBlank(),
    // Cookies only ever come from CookieManager.
    headers = headers.orEmpty().filterKeys { !it.equals("Cookie", ignoreCase = true) },
    useCookies = useCookies,
    // B11: only an incognito session name; anything else is dropped (today's request).
    cookieProfile = cookieProfile?.takeIf { com.vidorax.media.net.IncognitoWebCookies.isIncognitoName(it) },
  )
}

data class ProbeRequestRecord(
  @Field val url: String = "",
  @Field val kind: String? = null,
  @Field val manifestText: String? = null,
  @Field val request: RequestContextRecord = RequestContextRecord(),
  @Field val variant: VariantChoiceRecord? = null,
  @Field val audioUrl: String? = null,
) : Record {
  fun toModel(): ProbeRequest {
    val sourceKind = kind?.let { parseWire<SourceKind>(it, "kind") }
    if (manifestText != null && sourceKind != null && sourceKind != SourceKind.DASH) {
      invalid("manifestText is only valid for DASH")
    }
    if (audioUrl != null && sourceKind != SourceKind.SPLIT) invalid("audioUrl is only valid for split")
    if (sourceKind == SourceKind.SPLIT && audioUrl == null) invalid("a split probe needs audioUrl")
    // #304: an FTP probe may carry the link's own user name and password; a probe is never stored.
    if (sourceKind == SourceKind.FTP || (sourceKind == null && FtpUrl.isFtp(url))) {
      return ProbeRequest(ftpUrl(url).first, SourceKind.FTP, null, request.toModel())
    }
    return ProbeRequest(
      httpUrl(url, "url"),
      sourceKind,
      manifestText,
      request.toModel(),
      variant?.toModel(),
      audioUrl = audioUrl?.let { httpUrl(it, "audioUrl") },
    )
  }
}

/** `fetchPage`: a pasted/shared link read the way its tab would navigate to it (see analyze/PageFetcher). */
data class PageFetchRequestRecord(
  @Field val url: String = "",
  @Field val userAgent: String? = null,
  @Field val useSessionCookies: Boolean = true,
  @Field val commitCookies: Boolean = false,
  @Field val timeoutMs: Double? = null,
  @Field val maxBytes: Double? = null,
) : Record {
  internal fun toModel(): PageFetchRequest {
    val defaults = PageFetchRequest(url = "")
    return PageFetchRequest(
      url = httpUrl(url, "url"),
      userAgent = userAgent.nonBlank()?.take(512),
      useSessionCookies = useSessionCookies,
      commitCookies = commitCookies,
      timeoutMs = timeoutMs.positiveLong() ?: defaults.timeoutMs,
      maxBytes = maxBytes.positiveLong()?.coerceAtMost(Int.MAX_VALUE.toLong())?.toInt() ?: defaults.maxBytes,
    )
  }
}

data class VariantChoiceRecord(
  @Field val videoId: String? = null,
  @Field val audioId: String? = null,
  @Field val maxHeight: Int? = null,
  /** "Audio only": the sound of the video is saved, not the video. Valid for every kind but `live`. */
  @Field val audioOnly: Boolean? = null,
) : Record {
  fun toModel(): VariantChoice {
    if (maxHeight != null && maxHeight <= 0) invalid("variant.maxHeight must be positive")
    return VariantChoice(videoId.nonBlank(), audioId.nonBlank(), maxHeight, audioOnly == true)
  }
}

data class EnqueueRequestRecord(
  @Field val url: String = "",
  @Field val kind: String = "",
  @Field val manifestText: String? = null,
  @Field val audioUrl: String? = null,
  @Field val variant: VariantChoiceRecord? = null,
  @Field val request: RequestContextRecord = RequestContextRecord(),
  @Field val title: String = "",
  @Field val site: String = "",
  @Field val pageUrl: String? = null,
  @Field val thumbnailUrl: String? = null,
  @Field val durationMs: Double? = null,
  @Field val estimatedBytes: Double? = null,
  /** #299: sign-in for this download only (https). Never stored with the download, never sent back to JavaScript. */
  @Field val credentials: CredentialsRecord? = null,
  @Field val qualityLabel: String? = null,
  @Field val saveToGallery: Boolean? = null,
  /** #494: "mp4" / "m4v" / "m4a"; missing or anything else = the usual extension. */
  @Field val preferredExtension: String? = null,
  /** #480: this download's own "Wi-Fi only"; missing = Download Settings decides. */
  @Field val wifiOnly: Boolean? = null,
  @Field val identityUrl: String? = null,
  /** H12: "Keep both" / "Replace" — download it although it is already saved. Missing = false (today). */
  @Field val allowDuplicate: Boolean? = null,
  /** #347: other links to the same file (a progressive download only); each is checked before any part uses it. */
  @Field val mirrors: List<String>? = null,
) : Record {
  fun toModel(): EnqueueRequest {
    val sourceKind = parseWire<SourceKind>(kind, "kind")
    if (manifestText != null && sourceKind != SourceKind.DASH) invalid("manifestText is only valid for DASH")
    if (audioUrl != null && sourceKind != SourceKind.SPLIT) invalid("audioUrl is only valid for split")
    if (sourceKind == SourceKind.SPLIT && audioUrl == null) invalid("a split download needs audioUrl")
    if (!mirrors.isNullOrEmpty() && sourceKind != SourceKind.PROGRESSIVE) invalid("mirrors are only valid for a file download")
    // #304: the link's user name and password become this download's sign-in (memory only); the row keeps the link
    // without them, so no password is ever written to the database.
    val ftp = if (sourceKind == SourceKind.FTP) ftpUrl(url) else null
    if (sourceKind != SourceKind.FTP && FtpUrl.isFtp(url)) invalid("an ftp link is downloaded with kind \"ftp\"")
    return EnqueueRequest(
      url = ftp?.second?.withoutUserInfo ?: httpUrl(url, "url"),
      kind = sourceKind,
      manifestText = manifestText,
      audioUrl = audioUrl?.let { httpUrl(it, "audioUrl") },
      variant = variant?.toModel(),
      request = request.toModel(),
      title = Titles.clamp(title),
      site = parseWire(site, "site"),
      pageUrl = pageUrl.nonBlank(),
      thumbnailUrl = thumbnailUrl.nonBlank(),
      durationMs = durationMs.positiveLong(),
      estimatedBytes = estimatedBytes.positiveLong(),
      credentials = credentials?.toModel(url) ?: ftp?.second?.credentials,
      mirrors = mirrors.orEmpty().map { httpUrl(it, "mirrors") }.distinct().take(com.vidorax.media.engine.DownloadEngine.MAX_MIRRORS),
      qualityLabel = qualityLabel.nonBlank()?.trim(),
      saveToGallery = saveToGallery,
      preferredExtension = PreferredExtensions.normalize(preferredExtension),
      wifiOnly = wifiOnly,
      // Only an identity hint: an unusable value falls back to `url` instead of refusing the download.
      identityUrl = identityUrl?.trim()?.takeIf { it.toHttpUrlOrNull() != null },
      allowDuplicate = allowDuplicate == true,
    )
  }
}

/**
 * #299: a user name and password from JavaScript. A plain class (not a data class) so it is never printed: [toString]
 * hides both. Rejected with ERR_INVALID_REQUEST — the message never holds either value — when they cannot be sent.
 */
class CredentialsRecord(
  @Field val username: String = "",
  @Field val password: String = "",
) : Record {
  override fun toString(): String = "CredentialsRecord(<redacted>)"

  /** For a download of [downloadUrl]: https or (#304) an FTP server only (the credentials are pinned to its origin). */
  fun toModel(downloadUrl: String): BasicCredentials {
    val target = downloadUrl.trim()
    if (!target.startsWith("https://", ignoreCase = true) && !FtpUrl.isFtp(target)) {
      invalid("Sign-in details are only sent over https")
    }
    return toModel()
  }

  /** RFC 7617: a user-id has no colon; neither value may hold control characters; both are bounded. */
  fun toModel(): BasicCredentials {
    if (username.isEmpty() || username.length > MAX_LENGTH) invalid("The user name must be 1-$MAX_LENGTH characters")
    if (password.length > MAX_LENGTH) invalid("The password must be at most $MAX_LENGTH characters")
    if (':' in username) invalid("The user name cannot contain a colon")
    if (username.any { it.isISOControl() } || password.any { it.isISOControl() }) {
      invalid("Sign-in details contain control characters")
    }
    return BasicCredentials(username, password)
  }

  private companion object {
    const val MAX_LENGTH = 256
  }
}

data class DownloadSettingsRecord(
  @Field val maxConcurrent: Int = DownloadSettings.DEFAULT.maxConcurrent,
  @Field val wifiOnly: Boolean = DownloadSettings.DEFAULT.wifiOnly,
  /** Advanced network (net/NetworkOptions): each is sent only when the user changed it; null = today's behaviour. */
  @Field val userAgent: String? = null,
  @Field val customHeaders: Map<String, String>? = null,
  @Field val connectTimeoutSeconds: Int? = null,
  @Field val readTimeoutSeconds: Int? = null,
  /** #332 Retry limit (engine/RetryLimit): sent only when the user changed it; null = Automatic (5). Clamped to 1..10. */
  @Field val retryLimit: Int? = null,
  @Field val autoSaveToGallery: Boolean = DownloadSettings.DEFAULT.autoSaveToGallery,
  @Field val preferredMaxHeight: Int? = null,
  /** Missing from an older JavaScript bundle: the default. */
  @Field val connectionsPerFile: Int? = null,
  /** Missing, null or 0: no speed limit. */
  @Field val speedLimitBytesPerSecond: Double? = null,
  /** F3: the daily download hours; missing or null = any time. */
  @Field val downloadWindow: DownloadWindowRecord? = null,
  @Field val notOnRoaming: Boolean = false,
  @Field val pauseOnLowBattery: Boolean = false,
  @Field val onlyWhileCharging: Boolean = false,
  /** The app's language ("en" / "ur") for the F3 notification texts. */
  @Field val language: String? = null,
  /** F6: "Live recording (beta)". */
  @Field val liveRecording: Boolean = false,
  /** F6: minutes after which a recording stops by itself (missing = 120). */
  @Field val liveRecordingMaxMinutes: Int? = null,
  /** Finished/failed notification alerts (runner/NotificationOptions); null = not sent, keep the saved value. */
  @Field val notificationSound: Boolean? = null,
  @Field val notificationVibrate: Boolean? = null,
  @Field val notificationSilent: Boolean? = null,
  /** "Automatically resume interrupted downloads"; missing from an older JavaScript bundle = on (the default). */
  @Field val autoResume: Boolean? = null,
  /** #350 Buffer size (KiB); missing = 64. */
  @Field val bufferKb: Int? = null,
  /** #344 Disk write cache (KiB); missing or 0 = off. */
  @Field val writeCacheKb: Int? = null,
  /** #348 Low memory mode: "auto" (missing), "on" or "off". */
  @Field val lowMemoryMode: String? = null,
  /** #506 Cooldown between files (seconds); missing or 0 = none. */
  @Field val cooldownSeconds: Int? = null,
  /** #358 Exit when done; missing = off. */
  @Field val exitWhenDone: Boolean? = null,
  /** #446 "Experimental: use Wi-Fi and mobile data together"; missing = off. Always off with [wifiOnly]. */
  @Field val multiNetwork: Boolean? = null,
) : Record {
  fun toModel(): DownloadSettings {
    if (maxConcurrent !in DownloadSettings.MIN_CONCURRENT..DownloadSettings.MAX_CONCURRENT) {
      invalid("maxConcurrent must be ${DownloadSettings.MIN_CONCURRENT}-${DownloadSettings.MAX_CONCURRENT}")
    }
    if (preferredMaxHeight != null && preferredMaxHeight <= 0) invalid("preferredMaxHeight must be positive")
    val connections = connectionsPerFile ?: DownloadSettings.DEFAULT_CONNECTIONS
    if (connections !in DownloadSettings.MIN_CONNECTIONS..DownloadSettings.MAX_CONNECTIONS) {
      invalid("connectionsPerFile must be ${DownloadSettings.MIN_CONNECTIONS}-${DownloadSettings.MAX_CONNECTIONS}")
    }
    val speedLimit = speedLimitBytesPerSecond
    if (speedLimit != null && (speedLimit.isNaN() || speedLimit < 0)) invalid("speedLimitBytesPerSecond must be 0 or more")
    val buffer = bufferKb ?: DownloadSettings.DEFAULT_BUFFER_KB
    if (buffer !in DownloadSettings.MIN_BUFFER_KB..DownloadSettings.MAX_BUFFER_KB) {
      invalid("bufferKb must be ${DownloadSettings.MIN_BUFFER_KB}-${DownloadSettings.MAX_BUFFER_KB}")
    }
    val writeCache = writeCacheKb ?: 0
    if (writeCache !in 0..DownloadSettings.MAX_WRITE_CACHE_KB) invalid("writeCacheKb must be 0-${DownloadSettings.MAX_WRITE_CACHE_KB}")
    if (lowMemoryMode != null && LowMemoryMode.entries.none { it.wire == lowMemoryMode }) {
      invalid("lowMemoryMode must be auto, on or off")
    }
    val cooldown = cooldownSeconds ?: 0
    if (cooldown !in 0..DownloadSettings.MAX_COOLDOWN_SECONDS) invalid("cooldownSeconds must be 0-${DownloadSettings.MAX_COOLDOWN_SECONDS}")
    val liveMinutes = liveRecordingMaxMinutes ?: DownloadSettings.DEFAULT_LIVE_MAX_MINUTES
    if (liveMinutes !in DownloadSettings.MIN_LIVE_MAX_MINUTES..DownloadSettings.MAX_LIVE_MAX_MINUTES) {
      invalid("liveRecordingMaxMinutes must be ${DownloadSettings.MIN_LIVE_MAX_MINUTES}-${DownloadSettings.MAX_LIVE_MAX_MINUTES}")
    }
    return DownloadSettings(
      maxConcurrent,
      wifiOnly,
      autoSaveToGallery,
      preferredMaxHeight,
      connections,
      speedLimit?.toLong()?.takeIf { it > 0 },
      window = downloadWindow?.toModel(),
      notOnRoaming = notOnRoaming,
      pauseOnLowBattery = pauseOnLowBattery,
      onlyWhileCharging = onlyWhileCharging,
      language = if (language == "ur") "ur" else "en",
      liveRecording = liveRecording,
      liveRecordingMaxMinutes = liveMinutes,
      autoResume = autoResume ?: true,
      bufferKb = buffer,
      writeCacheKb = writeCache,
      lowMemoryMode = LowMemoryMode.fromWire(lowMemoryMode),
      cooldownSeconds = cooldown,
      exitWhenDone = exitWhenDone ?: false,
      multiNetwork = multiNetwork == true && !wifiOnly,
    )
  }
}

/** F3: `DownloadSettings.downloadWindow` — minutes after midnight and ISO weekdays (at least one). */
data class DownloadWindowRecord(
  @Field val startMinute: Int = 0,
  @Field val endMinute: Int = 0,
  @Field val days: List<Int> = emptyList(),
) : Record {
  fun toModel(): DownloadWindow {
    val range = 0 until DownloadWindow.MINUTES_PER_DAY
    if (startMinute !in range || endMinute !in range) invalid("downloadWindow minutes must be 0-1439")
    if (days.isEmpty() || days.any { it !in 1..7 }) invalid("downloadWindow days must be ISO weekdays 1-7, at least one")
    return DownloadWindow(startMinute, endMinute, days.toSet())
  }
}

/** `setDownloadBandwidth` options: both are applied — a missing limit is no limit, a missing priority is off. */
data class DownloadBandwidthRecord(
  @Field val speedLimitBytesPerSecond: Double? = null,
  @Field val priority: Boolean? = null,
) : Record {
  fun limit(): Long? {
    val value = speedLimitBytesPerSecond ?: return null
    if (value.isNaN() || value < 0) invalid("speedLimitBytesPerSecond must be 0 or more")
    return value.toLong().takeIf { it > 0 }
  }
}

/** F15: `measureLeftoverFiles` / `cleanLeftoverFiles` options. */
data class LeftoverFilesRecord(
  @Field val keepLegacyIds: List<String>? = null,
) : Record {
  /** v1 downloads whose temporary parts stay (an empty list keeps none). */
  fun keep(): Set<String> = keepLegacyIds.orEmpty().filter { it.isNotBlank() }.toSet()
}

data class LibraryQueryRecord(
  @Field val search: String? = null,
  @Field val site: String? = null,
  @Field val favoritesOnly: Boolean? = null,
  @Field val sort: String? = null,
  @Field val limit: Int? = null,
  @Field val offset: Int? = null,
) : Record {
  /** Paging is clamped rather than rejected: limit 1..200 (default 50), offset from 0. */
  fun toModel() = LibraryQuery(
    search = search?.trim().nonBlank(),
    site = site?.let { parseWire<SiteId>(it, "site") },
    favoritesOnly = favoritesOnly == true,
    sort = sort?.let { parseWire<LibrarySort>(it, "sort") } ?: LibrarySort.NEWEST,
    limit = limit?.coerceIn(1, LibraryQuery.MAX_LIMIT) ?: LibraryQuery.DEFAULT_LIMIT,
    offset = offset?.coerceAtLeast(0) ?: 0,
  )
}

data class LegacyMetadataRecord(
  @Field val id: String = "",
  @Field val title: String? = null,
  @Field val site: String? = null,
  @Field val pageUrl: String? = null,
  @Field val favorite: Boolean? = null,
) : Record {
  /** Missing, null and blank fields leave the stored value unchanged. */
  fun toModel(): LegacyMetadata {
    if (id.isBlank()) invalid("Legacy metadata needs an id")
    return LegacyMetadata(
      id = id,
      title = title.nonBlank(),
      site = site?.let { parseWire<SiteId>(it, "site") },
      pageUrl = pageUrl.nonBlank(),
      favorite = favorite,
    )
  }
}

private fun invalid(message: String): Nothing = throw InvalidRequestException(message)

private inline fun <reified T> parseWire(value: String, field: String): T where T : Enum<T>, T : WireEnum =
  wireValueOf<T>(value) ?: invalid("Unknown $field \"$value\"")

/** #347: mirrors from JavaScript (Details → Add mirror, Batch Add): each an http(s) link, at most a few. */
internal fun mirrorUrls(values: List<String>): List<String> =
  values.map { httpUrl(it, "mirrors") }.distinct().take(com.vidorax.media.engine.DownloadEngine.MAX_MIRRORS)

private fun httpUrl(value: String, field: String): String {
  val url = value.trim()
  if (url.toHttpUrlOrNull() == null) invalid("$field must be an http or https URL")
  return url
}

/** #304: an ftp(s) link (with any user name and password it carries) and its parsed form. */
private fun ftpUrl(value: String): Pair<String, FtpUrl> {
  val url = value.trim()
  val parsed = FtpUrl.parse(url) ?: invalid("url must be an ftp or ftps link to a file")
  return url to parsed
}

private fun String?.nonBlank(): String? = this?.takeIf { it.isNotBlank() }

private fun Double?.positiveLong(): Long? = this?.takeIf { it.isFinite() && it > 0 }?.toLong()
