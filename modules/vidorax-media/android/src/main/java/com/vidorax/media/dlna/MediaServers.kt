package com.vidorax.media.dlna

import java.io.StringReader
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory

/** A computer, router, NAS or TV box of the home network that shares its files (UPnP ContentDirectory). */
internal data class MediaServer(val id: String, val name: String, val control: HomeUrl, val service: String)

/** What a server's folder holds: another folder ([url] null), or a video or song. */
internal data class MediaServerEntry(
  val id: String,
  val title: String,
  val url: String?,
  val mimeType: String?,
  val sizeBytes: Long?,
  val durationMs: Long?,
  val artist: String?,
)

internal data class MediaServerPage(val entries: List<MediaServerEntry>, val next: Int?)

/** #665 DLNA / UPnP: what is said to the servers and what they answer. Pure, so it is unit tested. */
internal object MediaServers {
  const val PAGE = 200
  private const val DIRECTORY = "service:ContentDirectory:"

  /** The questions "who shares media here?", by device and by service: some servers answer only one of them. */
  fun searches(): List<String> = listOf("urn:schemas-upnp-org:device:MediaServer:1", "urn:schemas-upnp-org:service:ContentDirectory:1").map {
    "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: $it\r\n\r\n"
  }

  /** Where the answering server describes itself; only an address of the server that answered ([from]). */
  fun location(answer: String, from: String): HomeUrl? {
    if (!answer.startsWith("HTTP/1.1 200")) return null
    val line = answer.lineSequence().firstOrNull { it.startsWith("location:", ignoreCase = true) } ?: return null
    return HomeUrl.parse(line.substringAfter(':'))?.takeIf { it.host == from }
  }

  /** Null when the device shares no files. */
  fun describe(xml: String, location: HomeUrl): MediaServer? {
    var base: String? = null
    var name: String? = null
    var udn: String? = null
    var type: String? = null
    var control: String? = null
    var found: Pair<String, String>? = null
    walk(xml) { tag, text, ended ->
      when (tag) {
        "URLBase" -> if (text.isNotEmpty()) base = text
        "friendlyName" -> if (name == null) name = text
        "UDN" -> if (udn == null) udn = text
        "serviceType" -> type = text
        "controlURL" -> control = text
        "service" -> if (ended) {
          val service = type
          val address = control
          if (found == null && service != null && address != null && service.contains(DIRECTORY)) found = service to address
          type = null
          control = null
        }
      }
    }
    val (service, address) = found ?: return null
    val root = base?.let { location.resolve(it) } ?: location
    val url = root.resolve(address) ?: return null
    return MediaServer(udn?.ifEmpty { null } ?: url.toString(), name?.ifEmpty { null } ?: url.host, url, service)
  }

  fun browseHeaders(service: String): Map<String, String> =
    mapOf("Content-Type" to "text/xml; charset=\"utf-8\"", "SOAPACTION" to "\"$service#Browse\"")

  fun browseBody(service: String, folder: String, start: Int): ByteArray = (
    "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
      "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body>" +
      "<u:Browse xmlns:u=\"${escape(service)}\"><ObjectID>${escape(folder)}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag>" +
      "<Filter>*</Filter><StartingIndex>$start</StartingIndex><RequestedCount>$PAGE</RequestedCount><SortCriteria></SortCriteria>" +
      "</u:Browse></s:Body></s:Envelope>"
    ).toByteArray()

  /** A folder's answer: its folders, videos and songs; pictures and the rest are left out. */
  fun page(xml: String, control: HomeUrl, start: Int): MediaServerPage {
    var result: String? = null
    var returned: Int? = null
    var total: Int? = null
    walk(xml) { tag, text, _ ->
      when (tag) {
        "Result" -> result = text
        "NumberReturned" -> returned = text.toIntOrNull()
        "TotalMatches" -> total = text.toIntOrNull()
      }
    }
    val list = result ?: throw HomeHttpException(0, "The server gave no list")
    val seen = ArrayList<MediaServerEntry>()
    val count = entries(list, control, seen)
    val end = start + (returned ?: count)
    // A server may not know its total (0): then a full page may have another one after it.
    val more = end > start && (total?.takeIf { it > 0 }?.let { end < it } ?: (end - start >= PAGE))
    return MediaServerPage(seen, if (more) end else null)
  }

  private class Offer(val url: String, val mimeType: String, val size: Long?, val duration: Long?, val converted: Boolean)

  /** Adds what can be opened to [into] and returns how many things the list had. */
  private fun entries(didl: String, control: HomeUrl, into: MutableList<MediaServerEntry>): Int {
    val parser = parser(didl)
    var count = 0
    var id: String? = null
    var folder = false
    var title: String? = null
    var artist: String? = null
    val offers = ArrayList<Offer>()
    while (true) {
      when (parser.next()) {
        XmlPullParser.END_DOCUMENT -> return count
        XmlPullParser.START_TAG -> when (parser.name) {
          "container", "item" -> {
            id = parser.getAttributeValue(null, "id")
            folder = parser.name == "container"
            title = null
            artist = null
            offers.clear()
          }
          "title" -> title = text(parser)
          "artist", "creator" -> text(parser).ifEmpty { null }?.let { artist = artist ?: it }
          "res" -> {
            val how = parser.getAttributeValue(null, "protocolInfo").orEmpty().split(':', limit = 4)
            val size = parser.getAttributeValue(null, "size")?.toLongOrNull()?.takeIf { it > 0 }
            val duration = duration(parser.getAttributeValue(null, "duration"))
            val url = control.resolve(text(parser))
            val mime = how.getOrNull(2)?.substringBefore(';')?.trim()?.lowercase().orEmpty()
            if (url != null && how[0].equals("http-get", ignoreCase = true) && isPlayable(mime)) {
              offers += Offer(url.toString(), mime, size, duration, how.getOrNull(3)?.contains("DLNA.ORG_CI=1") == true)
            }
          }
        }
        XmlPullParser.END_TAG -> if (parser.name == "container" || parser.name == "item") {
          count += 1
          val key = id
          // The file itself rather than one the server converts on the way, and the biggest of those.
          val best = offers.sortedWith(compareBy<Offer> { it.converted }.thenByDescending { it.size ?: 0L }).firstOrNull()
          if (key != null && (folder || best != null)) {
            into += MediaServerEntry(key, title?.ifEmpty { null } ?: key, best?.url.takeIf { !folder }, best?.mimeType.takeIf { !folder }, best?.size.takeIf { !folder }, best?.duration.takeIf { !folder }, artist.takeIf { !folder })
          }
          id = null
        }
      }
    }
  }

  private fun isPlayable(mime: String): Boolean = mime.startsWith("video/") || mime.startsWith("audio/") && !mime.endsWith("mpegurl") || mime == "application/ogg"

  /** "1:02:03.500", hours first. */
  fun duration(text: String?): Long? {
    val parts = text?.trim()?.split(':')?.takeIf { it.size == 3 } ?: return null
    val hours = parts[0].toLongOrNull() ?: return null
    val minutes = parts[1].toLongOrNull() ?: return null
    val seconds = parts[2].substringBefore('/').toDoubleOrNull() ?: return null
    return ((hours * 3_600 + minutes * 60) * 1_000 + (seconds * 1_000).toLong()).takeIf { it > 0 }
  }

  /** Each element's own text, at its end; [ended] is true for one that held others. */
  private fun walk(xml: String, visit: (tag: String, text: String, ended: Boolean) -> Unit) {
    val parser = parser(xml)
    val text = StringBuilder()
    var leaf = false
    while (true) {
      when (parser.next()) {
        XmlPullParser.END_DOCUMENT -> return
        XmlPullParser.START_TAG -> {
          text.setLength(0)
          leaf = true
        }
        XmlPullParser.TEXT -> text.append(parser.text)
        XmlPullParser.END_TAG -> {
          visit(parser.name, if (leaf) text.toString().trim() else "", !leaf)
          leaf = false
        }
      }
    }
  }

  private fun text(parser: XmlPullParser): String = parser.nextText().trim()

  private fun parser(xml: String): XmlPullParser = XmlPullParserFactory.newInstance().apply { isNamespaceAware = true }.newPullParser()
    .apply { setInput(StringReader(xml.trimStart('\uFEFF', ' ', '\r', '\n', '\t'))) }

  private fun escape(text: String): String = buildString {
    for (c in text) {
      when (c) {
        '&' -> append("&amp;")
        '<' -> append("&lt;")
        '>' -> append("&gt;")
        '"' -> append("&quot;")
        else -> append(c)
      }
    }
  }
}
