package com.vidorax.media.process

import androidx.annotation.OptIn
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.RandomAccessFile

/**
 * Dolby Digital (AC-3) and Dolby Digital Plus (E-AC-3, with or without Atmos/JOC) sound kept as it is in an MP4.
 *
 * Streams (Dolby's own, broadcasters, many HLS/DASH movies) carry this sound; Media3's `Mp4Muxer` cannot write it, so it
 * used to be converted to AAC — which needs a Dolby decoder on the phone, and most phones have none: the download
 * failed. An MP4 holds it natively (ETSI TS 102 366 Annex F: an `ac-3`/`ec-3` sample entry with a `dac3`/`dec3` box),
 * so the frames are written untouched under a placeholder AAC entry and the entry is then replaced. Nothing is decoded:
 * no decoder is needed, nothing is lost (5.1, 7.1, Atmos stay), and the file plays wherever Dolby sound plays
 * (TVs, PCs, phones with the licence; elsewhere "Open with").
 */
@OptIn(UnstableApi::class)
internal object DolbyAudioMp4 {
  val MIME_TYPES: Set<String> = setOf(MimeTypes.AUDIO_AC3, MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC)

  private val AAC_RATES = intArrayOf(96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350)

  /** The AAC format [format] is registered with: same rate and channels, a valid AudioSpecificConfig. */
  fun placeholderFormat(format: Format): Format {
    val rate = format.sampleRate.takeIf { it > 0 } ?: 48000
    val rateIndex = AAC_RATES.indexOf(rate).takeIf { it >= 0 } ?: 3
    val channels = format.channelCount.takeIf { it > 0 } ?: 2
    val config = when {
      channels in 1..6 -> channels
      channels == 8 -> 7
      else -> 2
    }
    // audioObjectType 2 (AAC LC), samplingFrequencyIndex, channelConfiguration, 3 zero bits.
    val asc = byteArrayOf(((2 shl 3) or (rateIndex shr 1)).toByte(), (((rateIndex and 1) shl 7) or (config shl 3)).toByte())
    return format.buildUpon()
      .setSampleMimeType(MimeTypes.AUDIO_AAC)
      .setCodecs(null)
      .setSampleRate(rate)
      .setChannelCount(channels)
      .setInitializationData(listOf(asc))
      .build()
  }

  /**
   * The `dac3` (AC-3) or `dec3` (E-AC-3) box describing [firstSample], or null when it does not start with a
   * syncframe. [mimeType] decides only whether the Atmos (JOC) extension is written.
   */
  fun specificBox(mimeType: String, firstSample: ByteArray): ByteArray? {
    if (firstSample.size < 8 || (firstSample[0].toInt() and 0xFF) != 0x0B || (firstSample[1].toInt() and 0xFF) != 0x77) return null
    val bsid = (firstSample[5].toInt() and 0xFF) ushr 3
    return if (bsid <= 10) dac3(firstSample) else dec3(firstSample, mimeType == MimeTypes.AUDIO_E_AC3_JOC)
  }

  private fun dac3(frame: ByteArray): ByteArray? {
    val r = Bits(frame)
    r.skip(32) // syncword, crc1
    val fscod = r.read(2)
    val frmsizecod = r.read(6)
    val bsid = r.read(5)
    val bsmod = r.read(3)
    val acmod = r.read(3)
    if ((acmod and 1) != 0 && acmod != 1) r.skip(2) // cmixlev
    if ((acmod and 4) != 0) r.skip(2) // surmixlev
    if (acmod == 2) r.skip(2) // dsurmod
    val lfeon = r.read(1)
    if (fscod == 3 || frmsizecod > 37) return null
    val w = BitWriter()
    w.write(fscod, 2); w.write(bsid, 5); w.write(bsmod, 3); w.write(acmod, 3); w.write(lfeon, 1)
    w.write(frmsizecod shr 1, 5); w.write(0, 5)
    return box("dac3", w.bytes())
  }

  private class Substream(val fscod: Int, val bsid: Int, val acmod: Int, val lfeon: Int) {
    var dependents = 0
    var chanLoc = 0
  }

  /** One access unit's syncframes: each independent substream with its dependent ones (7.1 extends 5.1 that way). */
  private fun dec3(unit: ByteArray, joc: Boolean): ByteArray? {
    val substreams = ArrayList<Substream>()
    var bitsPerSecond = 0L
    var pos = 0
    while (pos + 6 <= unit.size && (unit[pos].toInt() and 0xFF) == 0x0B && (unit[pos + 1].toInt() and 0xFF) == 0x77) {
      val r = Bits(unit, pos)
      r.skip(16)
      val strmtyp = r.read(2)
      r.skip(3) // substreamid
      val frameBytes = (r.read(11) + 1) * 2
      val fscod = r.read(2)
      val blocks: Int
      val rate: Int
      if (fscod == 3) {
        rate = intArrayOf(24000, 22050, 16000, 0)[r.read(2)]
        blocks = 6
      } else {
        blocks = intArrayOf(1, 2, 3, 6)[r.read(2)]
        rate = intArrayOf(48000, 44100, 32000)[fscod]
      }
      val acmod = r.read(3)
      val lfeon = r.read(1)
      val bsid = r.read(5)
      if (rate > 0) bitsPerSecond += frameBytes * 8L * rate / (blocks * 256L)
      when (strmtyp) {
        0, 2 -> if (substreams.size < 8) substreams += Substream(fscod, bsid, acmod, lfeon)
        1 -> substreams.lastOrNull()?.let { parent ->
          parent.dependents += 1
          // dialnorm + optional compression word (twice for 1+1), then the custom channel map, as ffmpeg reads it.
          repeat(if (acmod == 0) 2 else 1) {
            r.skip(5)
            if (r.read(1) == 1) r.skip(8)
          }
          parent.chanLoc = parent.chanLoc or if (r.read(1) == 1) (r.read(16) ushr 5) and 0x1F else acmod
        }
      }
      if (frameBytes <= 0) break
      pos += frameBytes
    }
    if (substreams.isEmpty()) return null
    val w = BitWriter()
    w.write((bitsPerSecond / 1000).toInt().coerceIn(0, 0x1FFF), 13)
    w.write(substreams.size - 1, 3)
    for (s in substreams) {
      w.write(s.fscod, 2); w.write(s.bsid, 5); w.write(0, 1); w.write(0, 1) // reserved, asvc
      w.write(0, 3) // bsmod: main audio service
      w.write(s.acmod, 3); w.write(s.lfeon, 1); w.write(0, 3)
      w.write(s.dependents.coerceAtMost(15), 4)
      if (s.dependents > 0) w.write(s.chanLoc, 9) else w.write(0, 1)
    }
    if (joc) {
      // flag_ec3_extension_type_a: Dolby Atmos (joint object coding); complexity index 16, as Dolby's streams declare.
      w.write(0, 7); w.write(1, 1); w.write(16, 8)
    }
    return box("dec3", w.bytes())
  }

  /**
   * Replaces the placeholder `mp4a` entry of [file]'s audio track with an [mimeType] entry holding [specific]. The
   * file's `moov` must be its last box (the remuxer writes it there), so the sample data never moves.
   */
  fun patch(file: File, mimeType: String, specific: ByteArray): Boolean {
    val entryType = if (specific.size >= 8 && String(specific, 4, 4, Charsets.ISO_8859_1) == "dac3") "ac-3" else "ec-3"
    RandomAccessFile(file, "rw").use { raf ->
      val (start, size) = lastTopLevel(raf) ?: return false
      if (size > MAX_MOOV_BYTES) return false
      val moov = ByteArray(size.toInt())
      raf.seek(start)
      raf.readFully(moov)
      if (String(moov, 4, 4, Charsets.ISO_8859_1) != "moov") return false
      val replaced = intArrayOf(0)
      val rebuilt = rebuild(moov, entryType, specific, replaced)
      if (replaced[0] != 1) return false
      raf.seek(start)
      raf.write(rebuilt)
      raf.setLength(start + rebuilt.size)
      return true
    }
  }

  private val CONTAINERS = setOf("moov", "trak", "mdia", "minf", "stbl")

  /** [box] with its one audio `mp4a` sample entry replaced; containers on the way get their new sizes. */
  private fun rebuild(box: ByteArray, entryType: String, specific: ByteArray, replaced: IntArray): ByteArray {
    val type = String(box, 4, 4, Charsets.ISO_8859_1)
    if (type == "stsd") return rebuildStsd(box, entryType, specific, replaced)
    if (type !in CONTAINERS) return box
    val out = ByteArrayOutputStream(box.size + specific.size)
    out.write(box, 0, 8)
    var pos = 8
    while (pos + 8 <= box.size) {
      val childSize = u32(box, pos).toInt()
      if (childSize < 8 || pos + childSize > box.size) return box
      out.write(rebuild(box.copyOfRange(pos, pos + childSize), entryType, specific, replaced))
      pos += childSize
    }
    return withSize(out.toByteArray())
  }

  private fun rebuildStsd(stsd: ByteArray, entryType: String, specific: ByteArray, replaced: IntArray): ByteArray {
    // FullBox header (version, flags) + entry_count, then the sample entries.
    val out = ByteArrayOutputStream(stsd.size + specific.size)
    out.write(stsd, 0, 16)
    var pos = 16
    while (pos + 8 <= stsd.size) {
      val entrySize = u32(stsd, pos).toInt()
      if (entrySize < 8 || pos + entrySize > stsd.size) return stsd
      val entry = stsd.copyOfRange(pos, pos + entrySize)
      if (String(entry, 4, 4, Charsets.ISO_8859_1) == "mp4a" && entry.size >= AUDIO_ENTRY_HEADER) {
        val e = ByteArrayOutputStream(entry.size + specific.size)
        e.write(entry, 0, AUDIO_ENTRY_HEADER)
        e.write(specific)
        // The entry's other children (a bitrate box) stay; the AAC decoder configuration goes.
        var child = AUDIO_ENTRY_HEADER
        while (child + 8 <= entry.size) {
          val childSize = u32(entry, child).toInt()
          if (childSize < 8 || child + childSize > entry.size) break
          if (String(entry, child + 4, 4, Charsets.ISO_8859_1) != "esds") e.write(entry, child, childSize)
          child += childSize
        }
        val bytes = e.toByteArray()
        System.arraycopy(entryType.toByteArray(Charsets.ISO_8859_1), 0, bytes, 4, 4)
        out.write(withSize(bytes))
        replaced[0] += 1
      } else {
        out.write(entry)
      }
      pos += entrySize
    }
    return withSize(out.toByteArray())
  }

  private fun box(type: String, payload: ByteArray): ByteArray {
    val bytes = ByteArray(8 + payload.size)
    System.arraycopy(type.toByteArray(Charsets.ISO_8859_1), 0, bytes, 4, 4)
    System.arraycopy(payload, 0, bytes, 8, payload.size)
    return withSize(bytes)
  }

  private fun withSize(bytes: ByteArray): ByteArray {
    val n = bytes.size
    bytes[0] = (n ushr 24).toByte(); bytes[1] = (n ushr 16).toByte(); bytes[2] = (n ushr 8).toByte(); bytes[3] = n.toByte()
    return bytes
  }

  private fun u32(b: ByteArray, at: Int): Long =
    ((b[at].toLong() and 0xFF) shl 24) or ((b[at + 1].toLong() and 0xFF) shl 16) or ((b[at + 2].toLong() and 0xFF) shl 8) or
      (b[at + 3].toLong() and 0xFF)

  /** The file's last top-level box (start, size), or null when the boxes do not add up to the file. */
  private fun lastTopLevel(raf: RandomAccessFile): Pair<Long, Long>? {
    val length = raf.length()
    var offset = 0L
    var last: Pair<Long, Long>? = null
    val header = ByteArray(16)
    while (offset + 8 <= length) {
      raf.seek(offset)
      raf.readFully(header, 0, 8)
      var size = u32(header, 0)
      if (size == 1L) {
        raf.readFully(header, 8, 8)
        size = (8 until 16).fold(0L) { acc, i -> (acc shl 8) or (header[i].toLong() and 0xFF) }
      } else if (size == 0L) {
        size = length - offset
      }
      if (size < 8) return null
      last = offset to size
      offset += size
    }
    return last?.takeIf { offset == length }
  }

  private const val AUDIO_ENTRY_HEADER = 8 + 28
  private const val MAX_MOOV_BYTES = 64L * 1024 * 1024

  private class Bits(private val data: ByteArray, start: Int = 0) {
    private var bit = start * 8L

    fun read(n: Int): Int {
      var v = 0
      repeat(n) {
        val byteIndex = (bit ushr 3).toInt()
        val b = if (byteIndex < data.size) data[byteIndex].toInt() and 0xFF else 0
        v = (v shl 1) or ((b ushr (7 - (bit and 7).toInt())) and 1)
        bit++
      }
      return v
    }

    fun skip(n: Int) {
      bit += n
    }
  }

  private class BitWriter {
    private val out = ByteArrayOutputStream()
    private var current = 0
    private var used = 0

    fun write(value: Int, n: Int) {
      for (i in n - 1 downTo 0) {
        current = (current shl 1) or ((value ushr i) and 1)
        used++
        if (used == 8) {
          out.write(current)
          current = 0
          used = 0
        }
      }
    }

    fun bytes(): ByteArray {
      if (used > 0) {
        out.write(current shl (8 - used))
        current = 0
        used = 0
      }
      return out.toByteArray()
    }
  }
}
