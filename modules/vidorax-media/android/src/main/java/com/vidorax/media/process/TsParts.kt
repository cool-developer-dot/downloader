package com.vidorax.media.process

import java.io.File
import java.io.RandomAccessFile

/**
 * Where an assembled HLS transport stream changes to another stream: each part between two discontinuities (an ad, then
 * the programme again) was encoded on its own, so its tracks can have other PIDs and its clock starts over. A reader
 * that follows one programme's tracks gives no sound after the first such change. Each range returned is a transport
 * stream that reads on its own: it starts at a PAT.
 *
 * A change is a PMT that lists other tracks, or an audio time stamp more than [CLOCK_JUMP] away from the one before it.
 */
internal object TsParts {
  private const val PACKET = 188
  private const val SYNC = 0x47.toByte()
  private const val CHUNK = PACKET * 4096
  /** One second of the 90 kHz clock. */
  private const val CLOCK_JUMP = 90_000L
  private const val CLOCK_WRAP = 1L shl 33
  /** MPEG-1/2 audio, AAC (ADTS, LATM), AC-3, E-AC-3. */
  private val AUDIO_TYPES = setOf(0x03, 0x04, 0x0F, 0x11, 0x81, 0x87)

  /** Byte ranges `[start, end)` of [file], in order; one range for a stream that never changes. */
  fun find(file: File, ensureActive: () -> Unit = {}): List<Pair<Long, Long>> {
    val cuts = ArrayList<Long>()
    val scan = Scan(cuts)
    RandomAccessFile(file, "r").use { raf ->
      val size = raf.length()
      val bytes = ByteArray(CHUNK)
      var at = 0L
      scan@ while (size - at >= PACKET) {
        ensureActive()
        val n = (minOf(CHUNK.toLong(), size - at) / PACKET * PACKET).toInt()
        raf.readFully(bytes, 0, n)
        for (p in 0 until n step PACKET) {
          if (bytes[p] != SYNC) break@scan // not packets from here on: the rest stays in the last part
          scan.packet(bytes, p, at + p)
        }
        at += n
      }
      val starts = listOf(0L) + cuts
      return starts.mapIndexed { i, start -> start to (starts.getOrNull(i + 1) ?: size) }
    }
  }

  private class Scan(private val cuts: MutableList<Long>) {
    private var pmtPid = -1
    private var tracks: List<Int>? = null
    private var audioPid = -1
    private var lastClock: Long? = null
    private var lastPat = 0L

    fun packet(b: ByteArray, p: Int, at: Long) {
      val pid = (u(b, p + 1) and 0x1F shl 8) or u(b, p + 2)
      if (u(b, p + 1) and 0x40 == 0) return // nothing starts in this packet
      val control = u(b, p + 3) shr 4 and 3
      if (control and 1 == 0) return
      val data = p + 4 + if (control == 3) 1 + u(b, p + 4) else 0
      val end = p + PACKET
      when (pid) {
        0 -> pat(b, data, end, at)
        pmtPid -> pmt(b, data, end)
        audioPid -> clock(b, data, end)
      }
    }

    private fun pat(b: ByteArray, data: Int, end: Int, at: Long) {
      val s = data + 1 + u(b, data)
      if (s + 12 > end || u(b, s) != 0) return
      lastPat = at
      var e = s + 8
      while (e + 4 <= minOf(end, s + 3 + length(b, s) - 4)) {
        if (u(b, e) or u(b, e + 1) != 0) { // programme 0 is the network information
          pmtPid = (u(b, e + 2) and 0x1F shl 8) or u(b, e + 3)
          return
        }
        e += 4
      }
    }

    private fun pmt(b: ByteArray, data: Int, end: Int) {
      val s = data + 1 + u(b, data)
      if (s + 12 > end || u(b, s) != 2) return
      val stop = minOf(end, s + 3 + length(b, s) - 4)
      var e = s + 12 + (u(b, s + 10) and 0x0F shl 8 or u(b, s + 11))
      val found = ArrayList<Int>()
      var audio = -1
      while (e + 5 <= stop) {
        val type = u(b, e)
        val pid = (u(b, e + 1) and 0x1F shl 8) or u(b, e + 2)
        found += (type shl 16) or pid
        if (audio < 0 && type in AUDIO_TYPES) audio = pid
        e += 5 + (u(b, e + 3) and 0x0F shl 8 or u(b, e + 4))
      }
      if (tracks != null && tracks != found) cut()
      tracks = found
      audioPid = audio
    }

    private fun clock(b: ByteArray, d: Int, end: Int) {
      if (d + 14 > end || u(b, d) != 0 || u(b, d + 1) != 0 || u(b, d + 2) != 1 || u(b, d + 7) and 0x80 == 0) return
      val now = (u(b, d + 9).toLong() shr 1 and 7 shl 30) or (u(b, d + 10).toLong() shl 22) or
        (u(b, d + 11).toLong() shr 1 shl 15) or (u(b, d + 12).toLong() shl 7) or (u(b, d + 13).toLong() shr 1)
      lastClock?.let { before ->
        // The 33-bit clock runs over every 26 hours: that is no change.
        val step = Math.floorMod(now - before + CLOCK_WRAP / 2, CLOCK_WRAP) - CLOCK_WRAP / 2
        if (step < -CLOCK_JUMP || step > CLOCK_JUMP) cut()
      }
      lastClock = now
    }

    private fun cut() {
      if (lastPat > (cuts.lastOrNull() ?: 0L)) cuts += lastPat
      lastClock = null
    }

    private fun length(b: ByteArray, s: Int) = (u(b, s + 1) and 0x0F shl 8) or u(b, s + 2)

    private fun u(b: ByteArray, i: Int) = b[i].toInt() and 0xFF
  }
}
