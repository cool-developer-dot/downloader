package com.vidorax.media.dlna

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.SystemClock
import com.vidorax.media.files.PlayWhileDownloading
import expo.modules.kotlin.exception.CodedException
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext

/**
 * #665 DLNA / UPnP: finds the home network's media servers and reads their folders. Asked only while the user has that
 * page open; nothing runs in the background, and the phone shares nothing itself.
 */
internal object HomeNetwork {
  private const val LISTEN_MS = 3_500
  private const val DESCRIPTION_LIMIT = 512 * 1024
  private const val PAGE_LIMIT = 8 * 1024 * 1024
  private const val MAX_SERVERS = 30

  /** The Wi-Fi (or cable) the phone is on, also when it has no internet and Android prefers mobile data. */
  @Suppress("DEPRECATION")
  private fun network(context: Context): Network? {
    val manager = context.getSystemService(ConnectivityManager::class.java) ?: return null
    return manager.allNetworks.firstOrNull { network ->
      val caps = manager.getNetworkCapabilities(network) ?: return@firstOrNull false
      !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
        (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
    }
  }

  fun http(context: Context): HomeHttp {
    val network = network(context) ?: throw IOException("No Wi-Fi")
    return HomeHttp { network.socketFactory.createSocket() }
  }

  suspend fun find(context: Context): List<MediaServer> = withContext(Dispatchers.IO) {
    val network = network(context) ?: throw CodedException("ERR_NO_WIFI", "No Wi-Fi network", null)
    val locations = try {
      DatagramSocket().use { socket ->
        network.bindSocket(socket)
        search(socket)
      }
    } catch (e: IOException) {
      throw CodedException("ERR_MEDIA_SERVER", "The network could not be searched", e)
    }
    val http = http(context)
    coroutineScope {
      locations.map { location -> async { runCatching { describe(http, location) }.getOrNull() } }.awaitAll()
    }.filterNotNull().distinctBy { it.id }.sortedBy { it.name.lowercase() }
  }

  private fun search(socket: DatagramSocket): Set<HomeUrl> {
    val group = InetAddress.getByName("239.255.255.250")
    val found = LinkedHashSet<HomeUrl>()
    val end = SystemClock.elapsedRealtime() + LISTEN_MS
    var asked = 0
    val buffer = ByteArray(4 * 1024)
    while (found.size < MAX_SERVERS) {
      val left = end - SystemClock.elapsedRealtime()
      if (left <= 0) break
      // Asked twice: a lost packet would hide a server.
      if (asked == 0 || asked == 1 && left < LISTEN_MS - 800) {
        for (text in MediaServers.searches()) {
          val bytes = text.toByteArray(Charsets.US_ASCII)
          socket.send(DatagramPacket(bytes, bytes.size, group, 1900))
        }
        asked += 1
      }
      socket.soTimeout = minOf(left, 400L).toInt().coerceAtLeast(1)
      val packet = DatagramPacket(buffer, buffer.size)
      try {
        socket.receive(packet)
      } catch (_: SocketTimeoutException) {
        continue
      }
      MediaServers.location(String(packet.data, 0, packet.length, Charsets.UTF_8), packet.address.hostAddress.orEmpty())?.let { found += it }
    }
    return found
  }

  private fun describe(http: HomeHttp, location: HomeUrl): MediaServer? = http.get(location).use { answer ->
    if (answer.status != 200) null else MediaServers.describe(answer.text(DESCRIPTION_LIMIT), location)
  }

  suspend fun browse(context: Context, control: String, service: String, folder: String, start: Int): MediaServerPage = withContext(Dispatchers.IO) {
    val url = HomeUrl.parse(control) ?: throw CodedException("ERR_INVALID_REQUEST", "Not a home media server", null)
    if (service.any { it <= ' ' || it == '"' }) throw CodedException("ERR_INVALID_REQUEST", "Not a service", null)
    try {
      http(context).post(url, MediaServers.browseHeaders(service), MediaServers.browseBody(service, folder, start.coerceAtLeast(0))).use { answer ->
        if (answer.status != 200) throw HomeHttpException(answer.status, "The server refused the folder")
        MediaServers.page(answer.text(PAGE_LIMIT), url, start.coerceAtLeast(0))
      }
    } catch (e: Exception) {
      throw e as? CodedException ?: CodedException("ERR_MEDIA_SERVER", "The media server did not answer", e)
    }
  }

  /** Checks that the server hands the file out and returns the address the player opens it by. */
  suspend fun open(context: Context, address: String, mimeType: String): String = withContext(Dispatchers.IO) {
    val url = HomeUrl.parse(address) ?: throw CodedException("ERR_INVALID_REQUEST", "Not a home media server", null)
    if (Build.VERSION.SDK_INT < PlayWhileDownloading.MIN_SDK) throw CodedException("ERR_UNSUPPORTED", "Needs Android 8", null)
    try {
      HomeFile.open(http(context), url).close()
    } catch (e: IOException) {
      throw CodedException("ERR_MEDIA_SERVER", "The media server did not give the file", e)
    }
    HomeMediaProvider.share(context, url, mimeType).toString()
  }
}
