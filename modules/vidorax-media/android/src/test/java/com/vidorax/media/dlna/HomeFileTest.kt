package com.vidorax.media.dlna

import com.vidorax.media.cast.CastFileServer
import com.vidorax.media.cast.CastServedFile
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import kotlin.concurrent.thread
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** Reads over real sockets: the sockets go to a server on this computer, whatever home address the file names. */
class HomeFileTest {
  private val loopback: InetAddress = InetAddress.getByName("127.0.0.1")
  private val bytes = ByteArray(1_500_000) { (it % 251).toByte() }
  private val token = "00112233445566778899aabbccddeeff"
  private var connections = 0

  private fun http(port: Int) = HomeHttp {
    connections += 1
    object : Socket() {
      override fun connect(endpoint: SocketAddress?, timeout: Int) = super.connect(InetSocketAddress(loopback, port), timeout)
    }
  }

  private fun url(path: String) = HomeUrl("192.168.1.20", 8200, path)

  private fun <T> serving(block: (HomeHttp) -> T): T {
    val file = object : CastServedFile {
      override val length: Long = bytes.size.toLong()
      override val contentType: String = "video/mp4"
      override fun open(offset: Long): InputStream = ByteArrayInputStream(bytes, offset.toInt(), bytes.size - offset.toInt())
    }
    return CastFileServer(loopback, file, token).use {
      it.start()
      block(http(it.port))
    }
  }

  /** A server that answers every request with [answer]. */
  private fun <T> answering(answer: ByteArray, block: (HomeHttp) -> T): T = ServerSocket(0, 8, loopback).use { server ->
    thread(isDaemon = true) {
      runCatching {
        while (true) server.accept().use { client ->
          val input = client.getInputStream()
          var last = 0
          while (last != 0x0d0a0d0a) last = (last shl 8) or input.read()
          client.getOutputStream().write(answer)
        }
      }
    }
    block(http(server.localPort))
  }

  @Test
  fun `reads on from the same answer and starts another for a far place`() = serving { http ->
    HomeFile.open(http, url("/$token")).use { file ->
      assertEquals(bytes.size.toLong(), file.size)
      val data = ByteArray(100_000)
      assertEquals(100_000, file.read(0, 100_000, data))
      assertArrayEquals(bytes.copyOfRange(0, 100_000), data)
      assertEquals(100_000, file.read(150_000, 100_000, data))
      assertArrayEquals(bytes.copyOfRange(150_000, 250_000), data)
      assertEquals(1, connections)
      assertEquals(100_000, file.read(1_400_000, 100_000, data))
      assertArrayEquals(bytes.copyOfRange(1_400_000, 1_500_000), data)
      assertEquals(10, file.read(5, 10, data))
      assertArrayEquals(bytes.copyOfRange(5, 15), data.copyOf(10))
      assertEquals(3, connections)
      assertEquals(20, file.read(1_499_980, 100, data))
      assertEquals(0, file.read(1_500_000, 100, data))
    }
  }

  @Test
  fun `a file the server doesn't hand out, or of no known length, is an error`() {
    serving { http -> assertThrows(HomeHttpException::class.java) { HomeFile.open(http, url("/other")) } }
    answering("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n0\r\n\r\n".toByteArray()) { http ->
      assertThrows(HomeHttpException::class.java) { HomeFile.open(http, url("/x")) }
    }
  }

  @Test
  fun `a chunked answer is put together, one cut short is an error`() {
    answering("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2;x=1\r\nde\r\n0\r\n\r\n".toByteArray()) { http ->
      assertEquals("abcde", http.get(url("/x")).use { it.text(100) })
      assertThrows(IOException::class.java) { http.get(url("/x")).use { it.text(3) } }
    }
    answering("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabc".toByteArray()) { http ->
      assertThrows(IOException::class.java) { http.get(url("/x")).use { it.text(100) } }
    }
  }
}
