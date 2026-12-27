package com.vidorax.media.ftp

import java.io.FilterInputStream
import java.io.InputStream

/** #889 Transfer Speed: what goes from this phone to other devices right now, over the FTP server or VidoraX's page. */
class TransferMeter(private val now: () -> Long = System::currentTimeMillis) {
  class Sending internal constructor(val name: String, val size: Long, val startedAt: Long) {
    @Volatile var sent: Long = 0
      internal set
  }

  data class Snapshot(val sending: List<Sending>, val speedBps: Long, val bytesSent: Long, val filesSent: Int)

  private val sending = LinkedHashSet<Sending>()
  private val recent = ArrayDeque<Pair<Long, Int>>()
  private var bytesSent = 0L
  private var filesSent = 0
  private var last: Pair<Sending, Long>? = null

  /** [input], counted as it is read; [size] is what will be read of it. */
  fun counting(input: InputStream, name: String, size: Long): InputStream {
    val item = Sending(name, size, now())
    synchronized(this) { sending += item }
    return object : FilterInputStream(input) {
      override fun read(): Int = super.read().also { if (it >= 0) add(item, 1) }

      override fun read(b: ByteArray, off: Int, len: Int): Int = `in`.read(b, off, len).also { if (it > 0) add(item, it) }

      override fun close() {
        end(item)
        super.close()
      }
    }
  }

  private fun add(item: Sending, bytes: Int) = synchronized(this) {
    item.sent += bytes
    bytesSent += bytes
    recent.addLast(now() to bytes)
    trim()
  }

  private fun end(item: Sending) = synchronized(this) {
    if (!sending.remove(item)) return@synchronized
    if (item.sent >= item.size) filesSent += 1
    last = item to now()
  }

  private fun trim() {
    val from = now() - WINDOW_MS
    while (recent.isNotEmpty() && recent.first().first < from) recent.removeFirst()
  }

  val busy: Boolean get() = synchronized(this) { sending.isNotEmpty() }

  fun snapshot(): Snapshot = synchronized(this) {
    trim()
    val time = now()
    // Over the last seconds, or over the time since the first of them when it only just began.
    val since = recent.firstOrNull()?.first ?: time
    val speed = recent.sumOf { it.second.toLong() } * 1000 / (time - since).coerceIn(MIN_SPAN_MS, WINDOW_MS)
    // Small files go one after the other, each done in a moment: the last one stands for them until the next is seen.
    val justSent = last?.takeIf { time - it.second <= LINGER_MS }?.first
    Snapshot(sending.toList().ifEmpty { listOfNotNull(justSent) }, speed, bytesSent, filesSent)
  }

  companion object {
    const val WINDOW_MS = 3_000L
    const val LINGER_MS = 1_500L
    private const val MIN_SPAN_MS = 500L

    /** The one of this phone. */
    val shared = TransferMeter()
  }
}
