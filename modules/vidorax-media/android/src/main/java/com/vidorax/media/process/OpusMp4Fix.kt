package com.vidorax.media.process

import java.io.File
import java.io.RandomAccessFile

/**
 * Media3's Mp4Muxer writes an Opus track's `dOps` box with the OpusHead's version byte (1). The Opus-in-ISOBMFF
 * specification (and every other reader: ffmpeg, MediaInfo) wants 0 and rejects the file ("unsupported
 * OpusSpecificBox version"). The box is otherwise correct, so the one byte is set to 0 after the file is finished.
 * Only `dOps` boxes inside `moov` are touched, and only when they carry version 1.
 */
internal object OpusMp4Fix {
  fun patch(file: File): Boolean {
    RandomAccessFile(file, "rw").use { raf ->
      val moov = findTopLevel(raf, "moov") ?: return false
      val (start, size) = moov
      if (size > MAX_MOOV_BYTES) return false
      val body = ByteArray(size.toInt())
      raf.seek(start)
      raf.readFully(body)
      var patched = false
      var i = 8
      while (i + 5 <= body.size) {
        if (body[i] == 'd'.code.toByte() && body[i + 1] == 'O'.code.toByte() && body[i + 2] == 'p'.code.toByte() && body[i + 3] == 's'.code.toByte() &&
          body[i + 4] == 1.toByte() && i >= 4
        ) {
          // The box header is size(4) + type(4): the version byte is the first payload byte.
          raf.seek(start + i + 4)
          raf.write(0)
          patched = true
        }
        i += 1
      }
      return patched
    }
  }

  /**
   * Media3's WebmMuxer writes an audio track's BitDepth (`62 64`) as the float -1.0 (`BF 80 00 00`) where Matroska wants
   * an unsigned integer. ffmpeg then cannot open the audio decoder ("0 channels"). The same four bytes become 16.
   * Only the header (the Tracks element sits at the start of the file) is read.
   */
  fun patchWebmBitDepth(file: File): Boolean {
    RandomAccessFile(file, "rw").use { raf ->
      val head = ByteArray(minOf(raf.length(), WEBM_HEADER_BYTES).toInt())
      raf.seek(0)
      raf.readFully(head)
      val bad = byteArrayOf(0x62, 0x64, 0x84.toByte(), 0xBF.toByte(), 0x80.toByte(), 0, 0)
      var patched = false
      var i = 0
      while (i + bad.size <= head.size) {
        if (bad.indices.all { head[i + it] == bad[it] }) {
          raf.seek((i + 3).toLong())
          raf.write(byteArrayOf(0, 0, 0, 16))
          patched = true
          i += bad.size
        } else {
          i += 1
        }
      }
      return patched
    }
  }

  private const val WEBM_HEADER_BYTES = 64L * 1024

  private fun findTopLevel(raf: RandomAccessFile, type: String): Pair<Long, Long>? {
    var offset = 0L
    val length = raf.length()
    val header = ByteArray(8)
    while (offset + 8 <= length) {
      raf.seek(offset)
      raf.readFully(header)
      var size = ((header[0].toLong() and 0xFF) shl 24) or ((header[1].toLong() and 0xFF) shl 16) or
        ((header[2].toLong() and 0xFF) shl 8) or (header[3].toLong() and 0xFF)
      if (size == 1L) {
        val ext = ByteArray(8)
        raf.readFully(ext)
        size = ext.fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xFF) }
      } else if (size == 0L) {
        size = length - offset
      }
      if (size < 8) return null
      if (String(header, 4, 4, Charsets.ISO_8859_1) == type) return offset to size
      offset += size
    }
    return null
  }

  private const val MAX_MOOV_BYTES = 16L * 1024 * 1024
}
