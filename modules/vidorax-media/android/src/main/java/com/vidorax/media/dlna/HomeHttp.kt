package com.vidorax.media.dlna

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI

/** A device of the home network by its number, as a media server names itself: never a name, so nothing is looked up. */
internal data class HomeUrl(val host: String, val port: Int, val path: String) {
  override fun toString(): String = "http://$host:$port$path"

  companion object {
    private val DOTTED_QUAD = Regex("""^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$""")

    /** Null for anything but plain http to an address of a home network. */
    fun parse(text: String): HomeUrl? {
      val uri = runCatching { URI(text.trim().replace(" ", "%20")) }.getOrNull() ?: return null
      if (!uri.scheme.equals("http", ignoreCase = true) || uri.rawUserInfo != null) return null
      val host = uri.host ?: return null
      if (!isHomeAddress(host)) return null
      val path = (uri.rawPath?.ifEmpty { "/" } ?: "/") + (uri.rawQuery?.let { "?$it" } ?: "")
      if (path.any { it <= ' ' || it.code == 127 }) return null
      return HomeUrl(host, if (uri.port in 1..65_535) uri.port else 80, path)
    }

    fun isHomeAddress(host: String): Boolean {
      if (!DOTTED_QUAD.matches(host) || host.split('.').any { it.toInt() > 255 }) return false
      val address = InetAddress.getByName(host) as? Inet4Address ?: return false
      return address.isSiteLocalAddress || address.isLinkLocalAddress
    }
  }

  /**
   * An address the server at this one gave: relative ones are its own, and a name ("nas.local") or loopback means the
   * server itself. Null for another device: a server may not send the app around the user's network.
   */
  fun resolve(reference: String): HomeUrl? {
    val target = runCatching { URI(toString()).resolve(reference.trim().replace(" ", "%20")) }.getOrNull() ?: return null
    if (!target.scheme.equals("http", ignoreCase = true)) return null
    val named = target.host ?: return null
    val numeric = DOTTED_QUAD.matches(named)
    if (numeric && named != host && !named.startsWith("127.")) return null
    if (named.contains(':')) return null
    val port = if (target.port in 1..65_535) target.port else 80
    val path = (target.rawPath?.ifEmpty { "/" } ?: "/") + (target.rawQuery?.let { "?$it" } ?: "")
    return HomeUrl(host, port, path)
  }
}

/** The server said no ([status]), or something that isn't HTTP. */
internal class HomeHttpException(val status: Int, message: String) : IOException(message)

/**
 * A small HTTP client for the home network's media servers. They speak plain http only, which release builds of the app
 * don't allow in general (no cleartext in the manifest); this one does, and only to a [HomeUrl]. One request a
 * connection, no cookies, no redirects.
 */
internal class HomeHttp(private val newSocket: () -> Socket = { Socket() }) {
  class Answer(val status: Int, val headers: Map<String, String>, val body: InputStream, private val socket: Socket) : Closeable {
    override fun close() {
      runCatching { socket.close() }
    }

    /** The whole answer, at most [limit] bytes. */
    fun text(limit: Int): String {
      val out = ByteArrayOutputStream()
      val buffer = ByteArray(16 * 1024)
      while (true) {
        val read = body.read(buffer)
        if (read < 0) break
        out.write(buffer, 0, read)
        if (out.size() > limit) throw IOException("The answer is too long")
      }
      return out.toString("UTF-8")
    }
  }

  fun get(url: HomeUrl, from: Long? = null): Answer =
    send(url, "GET", if (from == null) emptyMap() else mapOf("Range" to "bytes=$from-"), null)

  fun post(url: HomeUrl, headers: Map<String, String>, body: ByteArray): Answer = send(url, "POST", headers, body)

  private fun send(url: HomeUrl, method: String, headers: Map<String, String>, body: ByteArray?): Answer {
    val socket = newSocket()
    try {
      socket.soTimeout = TIMEOUT_MS
      socket.connect(InetSocketAddress(InetAddress.getByName(url.host), url.port), CONNECT_TIMEOUT_MS)
      val head = StringBuilder("$method ${url.path} HTTP/1.1\r\nHost: ${url.host}:${url.port}\r\nConnection: close\r\n")
      head.append("User-Agent: UPnP/1.0 DLNADOC/1.50\r\n")
      for ((name, value) in headers) head.append(name).append(": ").append(value).append("\r\n")
      if (body != null) head.append("Content-Length: ${body.size}\r\n")
      head.append("\r\n")
      socket.getOutputStream().apply {
        write(head.toString().toByteArray(Charsets.ISO_8859_1))
        body?.let { write(it) }
        flush()
      }
      val input = BufferedInputStream(socket.getInputStream(), 64 * 1024)
      val status = readLine(input).split(' ').takeIf { it.size >= 2 && it[0].startsWith("HTTP/1.") }?.get(1)?.toIntOrNull()
        ?: throw HomeHttpException(0, "Not an HTTP server")
      val answered = HashMap<String, String>()
      while (true) {
        val line = readLine(input)
        if (line.isEmpty()) break
        if (answered.size > MAX_HEADERS) throw HomeHttpException(status, "Too many headers")
        val colon = line.indexOf(':')
        if (colon > 0) answered[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
      }
      val length = answered["content-length"]?.toLongOrNull()
      val content = when {
        answered["transfer-encoding"]?.contains("chunked", ignoreCase = true) == true -> ChunkedStream(input)
        length != null -> LengthStream(input, length)
        else -> input
      }
      return Answer(status, answered, content, socket)
    } catch (e: Exception) {
      runCatching { socket.close() }
      throw e as? IOException ?: IOException(e)
    }
  }

  /** Ends after [left] bytes; an answer cut short is an error, not an end. */
  private class LengthStream(private val input: InputStream, private var left: Long) : InputStream() {
    override fun read(): Int {
      val one = ByteArray(1)
      return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 0xff
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
      if (len == 0) return 0
      if (left <= 0) return -1
      val read = input.read(b, off, minOf(len.toLong(), left).toInt())
      if (read < 0) throw IOException("The server stopped early")
      left -= read
      return read
    }
  }

  private class ChunkedStream(private val input: InputStream) : InputStream() {
    private var left = 0L
    private var first = true
    private var done = false

    override fun read(): Int {
      val one = ByteArray(1)
      return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 0xff
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
      if (len == 0) return 0
      if (left == 0L && !done) next()
      if (done) return -1
      val read = input.read(b, off, minOf(len.toLong(), left).toInt())
      if (read < 0) throw IOException("The server stopped early")
      left -= read
      return read
    }

    private fun next() {
      if (!first) readLine(input)
      first = false
      left = readLine(input).substringBefore(';').trim().toLongOrNull(16)?.takeIf { it >= 0 } ?: throw IOException("Bad chunk")
      if (left == 0L) done = true
    }
  }

  companion object {
    const val TIMEOUT_MS = 10_000
    const val CONNECT_TIMEOUT_MS = 4_000
    private const val MAX_HEADERS = 100
    private const val MAX_LINE = 8 * 1024

    private fun readLine(input: InputStream): String {
      val out = ByteArrayOutputStream()
      while (true) {
        val b = input.read()
        if (b < 0) throw IOException("The server hung up")
        if (b == '\n'.code) break
        out.write(b)
        if (out.size() > MAX_LINE) throw IOException("The line is too long")
      }
      return out.toString("ISO-8859-1").removeSuffix("\r")
    }
  }
}
