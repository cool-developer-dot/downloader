package com.vidorax.media.process

import com.vidorax.media.plan.MediaSniffer
import java.io.File
import java.io.RandomAccessFile

/** What an MP4/MOV/3GP file's own header (`moov`) declares, read without Media3. */
internal object IsoHeader {
  /** A `moov` larger than this is not read into memory (a feature film's is a few MB). */
  private const val MAX_MOOV_BYTES = 64L * 1024 * 1024

  /**
   * The file's `moov` lists a video track (`vide` handler). True for a ProRes or Motion JPEG movie whose codec Media3
   * cannot name: its picture is there, so it is kept as downloaded for "Open with", as an AVI is ([AviHeader]).
   */
  fun declaresVideoTrack(file: File): Boolean = runCatching {
    RandomAccessFile(file, "r").use { raf ->
      val length = raf.length()
      var at = 0L
      val header = ByteArray(16)
      while (at + 8 <= length) {
        raf.seek(at)
        raf.readFully(header, 0, 8)
        var size = readUInt32(header, 0)
        val type = String(header, 4, 4, Charsets.ISO_8859_1)
        var headerSize = 8L
        if (size == 1L) {
          if (at + 16 > length) return false
          raf.readFully(header, 8, 8)
          size = (readUInt32(header, 8) shl 32) or readUInt32(header, 12)
          headerSize = 16
        } else if (size == 0L) {
          size = length - at
        }
        if (size < headerSize || at + size > length) return false
        if (type == "moov") {
          if (size > MAX_MOOV_BYTES) return false
          val moov = ByteArray(size.toInt())
          raf.seek(at)
          raf.readFully(moov)
          return MediaSniffer.trackHandlers(moov)?.contains("vide") == true
        }
        at += size
      }
      false
    }
  }.getOrDefault(false)

  private fun readUInt32(bytes: ByteArray, offset: Int): Long =
    ((bytes[offset].toLong() and 0xFF) shl 24) or ((bytes[offset + 1].toLong() and 0xFF) shl 16) or
      ((bytes[offset + 2].toLong() and 0xFF) shl 8) or (bytes[offset + 3].toLong() and 0xFF)
}
