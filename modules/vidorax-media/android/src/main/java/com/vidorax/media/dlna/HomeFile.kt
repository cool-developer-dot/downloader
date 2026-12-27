package com.vidorax.media.dlna

import java.io.Closeable
import java.io.IOException

/** A server's file, read from any place in it: what the player asks for next is taken from the same answer. */
internal class HomeFile private constructor(
  private val http: HomeHttp,
  private val url: HomeUrl,
  val size: Long,
  private var answer: HomeHttp.Answer?,
) : Closeable {
  private var position = 0L

  /** Fills [data] from [offset]; fewer bytes only at the file's end. */
  @Synchronized
  fun read(offset: Long, count: Int, data: ByteArray): Int {
    val wanted = minOf(count.toLong(), size - offset).toInt()
    if (wanted <= 0) return 0
    var done = 0
    var retried = false
    while (done < wanted) {
      try {
        val body = at(offset + done)
        val read = body.read(data, done, wanted - done)
        if (read < 0) throw IOException("The server stopped early")
        done += read
        position += read
      } catch (e: IOException) {
        close()
        // A connection left open while the player was paused is one the server may have dropped.
        if (retried || e is HomeHttpException) throw e
        retried = true
      }
    }
    return done
  }

  private fun at(offset: Long): java.io.InputStream {
    val open = answer
    if (open != null && offset >= position && offset - position <= SKIP) {
      skip(open, offset - position)
      return open.body
    }
    close()
    val next = http.get(url, offset)
    answer = next
    position = when {
      next.status == 206 -> offset
      // A server that doesn't know ranges starts over: only worth reading along to a place near the start.
      next.status == 200 && offset <= SKIP_WHOLE -> 0
      else -> {
        close()
        throw HomeHttpException(next.status, "The server refused the file")
      }
    }
    skip(next, offset - position)
    return next.body
  }

  private fun skip(open: HomeHttp.Answer, bytes: Long) {
    val buffer = ByteArray(16 * 1024)
    var left = bytes
    while (left > 0) {
      val read = open.body.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
      if (read < 0) throw IOException("The server stopped early")
      left -= read
      position += read
    }
  }

  @Synchronized
  override fun close() {
    answer?.close()
    answer = null
  }

  companion object {
    private const val SKIP = 256 * 1024L
    private const val SKIP_WHOLE = 8 * 1024 * 1024L

    /** Asks the server for the file; its length must be known (one converted while it plays has none). */
    fun open(http: HomeHttp, url: HomeUrl): HomeFile {
      val answer = http.get(url, 0)
      val size = when (answer.status) {
        206 -> answer.headers["content-range"]?.substringAfterLast('/')?.trim()?.toLongOrNull()
        200 -> answer.headers["content-length"]?.toLongOrNull()
        else -> null
      }
      if (size == null || size <= 0) {
        answer.close()
        throw HomeHttpException(answer.status, "The server gave no file")
      }
      return HomeFile(http, url, size, answer)
    }
  }
}
