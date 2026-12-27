package com.vidorax.media.transfer

import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.net.MediaNetworkException
import com.vidorax.media.net.MediaRefusedException
import com.vidorax.media.plan.SmoothFragment
import com.vidorax.media.plan.SmoothHeader
import java.io.BufferedOutputStream
import java.io.File
import java.io.OutputStream
import java.io.RandomAccessFile

/**
 * Makes a Smooth Streaming fragment one that can stand in a file, after its track's header ([SmoothHeader]).
 *
 * As served it is a `moof` + `mdat` a player reads next to the manifest: it does not say when it starts, names its track
 * by a number of the server's, and usually marks every picture as one that can be jumped to. Rewritten here:
 *  - `tfdt`: the start time the manifest gives this fragment;
 *  - the track is [SmoothHeader.TRACK_ID], and sample positions count from the fragment itself;
 *  - when no picture is marked as depending on others, only the first one (a fragment starts with a key frame) is a
 *    place to jump to — players that trust the marks would otherwise show garbage after a seek;
 *  - the picture order offsets start at zero, so the first picture is shown at the manifest's time;
 *  - in the stream's first sound fragment, the encoder's silent lead-in frames the manifest leaves out are skipped:
 *    kept, they would push the sound behind the picture and overlap the next fragment.
 * The sound and picture data itself is copied as it is.
 */
internal object SmoothFragments {
  /** Throws [MediaNetworkException] for a fragment that is cut short, [MediaRefusedException] for one that is encrypted or none at all. */
  fun rewrite(source: File, target: File, fragment: SmoothFragment) {
    var written = false
    RandomAccessFile(source, "r").use { raf ->
      BufferedOutputStream(target.outputStream(), COPY_BYTES).use { out ->
        val end = raf.length()
        var at = 0L
        var moof: Moof? = null
        var ticks = fragment.startTicks
        while (at + 8 <= end) {
          val box = header(raf, at, end)
          when (box.type) {
            "moof" -> {
              if (box.size > MAX_MOOF_BYTES) throw notAFragment("an oversized fragment header")
              if (at + box.size > end) throw truncated()
              val payload = ByteArray((box.size - box.headerSize).toInt())
              raf.seek(at + box.headerSize)
              raf.readFully(payload)
              moof = parse(payload, at)
            }
            "mdat" -> moof?.let { m ->
              if (at + box.size > end) throw truncated()
              val dataStart = at + box.headerSize
              locate(m, dataStart, at + box.size)
              if (fragment.first && !fragment.video && !written) skipLeadIn(m, fragment)
              write(out, raf, m, ticks, fragment.video, dataStart, at + box.size - dataStart)
              ticks += m.samples.sumOf { it.duration }
              written = true
              moof = null
            }
          }
          at += box.size
        }
        if (moof != null) throw truncated()
      }
    }
    if (!written) throw notAFragment("not a Smooth Streaming fragment")
  }

  private class Box(val type: String, val size: Long, val headerSize: Int)

  private class Sample(val duration: Long, val size: Long, val flags: Long, val offset: Int)

  private class Moof(val start: Long, val sequence: Long, val dataOffset: Long?, val samples: MutableList<Sample>) {
    /** Where the first sample is in the source file. */
    var dataAt = 0L
  }

  private fun header(raf: RandomAccessFile, at: Long, end: Long): Box {
    val bytes = ByteArray(16)
    raf.seek(at)
    raf.readFully(bytes, 0, 8)
    var size = u32(bytes, 0)
    var headerSize = 8
    if (size == 1L) {
      if (at + 16 > end) throw truncated()
      raf.readFully(bytes, 8, 8)
      size = u64(bytes, 8)
      headerSize = 16
    } else if (size == 0L) {
      size = end - at
    }
    if (size < headerSize) throw notAFragment("not a Smooth Streaming fragment")
    return Box(String(bytes, 4, 4, Charsets.ISO_8859_1), size, headerSize)
  }

  private fun parse(moof: ByteArray, start: Long): Moof {
    var sequence = 0L
    var result: Moof? = null
    forEachBox(moof, 0, moof.size) { type, from, to ->
      when (type) {
        "mfhd" -> if (to - from >= 8) sequence = u32(moof, from + 4)
        "traf" -> {
          if (result != null) throw notAFragment("several tracks in one Smooth Streaming fragment")
          result = track(moof, from, to, start)
        }
      }
    }
    val m = result?.takeIf { it.samples.isNotEmpty() } ?: throw notAFragment("a Smooth Streaming fragment without samples")
    return Moof(start, sequence, m.dataOffset, m.samples)
  }

  private fun track(moof: ByteArray, from: Int, to: Int, start: Long): Moof {
    var duration = 0L
    var size = 0L
    var flags = 0L
    var dataOffset: Long? = null
    val samples = ArrayList<Sample>()
    var described = 0L // bytes of the samples listed so far
    forEachBox(moof, from, to) { type, at, end ->
      when (type) {
        "tfhd" -> {
          val r = Reader(moof, at, end)
          val has = r.u32()
          r.u32() // the server's track number
          if (has and 0x1L != 0L) r.skip(8) // a position in the server's own file
          if (has and 0x2L != 0L) r.skip(4)
          if (has and 0x8L != 0L) duration = r.u32()
          if (has and 0x10L != 0L) size = r.u32()
          if (has and 0x20L != 0L) flags = r.u32()
        }
        "trun" -> {
          val r = Reader(moof, at, end)
          val has = r.u32()
          val count = r.u32()
          if (count > (end - at) && has and 0xF00L != 0L) throw notAFragment("a malformed Smooth Streaming fragment")
          if (count > MAX_SAMPLES) throw notAFragment("a malformed Smooth Streaming fragment")
          val offset = if (has and 0x1L != 0L) r.u32().toInt().toLong() else null
          if (dataOffset == null && samples.isEmpty()) {
            dataOffset = offset
          } else if (offset != null && dataOffset != null && offset != dataOffset!! + described) {
            throw notAFragment("a Smooth Streaming fragment whose samples are not in one piece")
          }
          val firstFlags = if (has and 0x4L != 0L) r.u32() else null
          for (i in 0 until count) {
            val d = if (has and 0x100L != 0L) r.u32() else duration
            val s = if (has and 0x200L != 0L) r.u32() else size
            val f = if (has and 0x400L != 0L) r.u32() else if (i == 0L && firstFlags != null) firstFlags else flags
            // Signed whatever the box's version says: encoders write negative offsets into version 0 too.
            val o = if (has and 0x800L != 0L) r.u32().toInt() else 0
            samples += Sample(d, s, f, o)
            described += s
          }
        }
        "senc" -> throw encrypted()
        "uuid" -> if (end - at >= 16 && moof.copyOfRange(at, at + 16).contentEquals(PIFF_ENCRYPTION)) throw encrypted()
      }
    }
    return Moof(start, 0, dataOffset, samples)
  }

  /** The samples start where the fragment says, or — when that is not inside its data — at the data's start. */
  private fun locate(m: Moof, dataStart: Long, dataEnd: Long) {
    val total = m.samples.sumOf { it.size }
    val stated = m.dataOffset?.let { m.start + it }
    m.dataAt = stated?.takeIf { it >= dataStart && it + total <= dataEnd } ?: dataStart
    if (m.dataAt + total > dataEnd) throw truncated()
  }

  private fun skipLeadIn(m: Moof, fragment: SmoothFragment) {
    var extra = m.samples.sumOf { it.duration } - fragment.durationTicks
    if (extra > fragment.timescale * MAX_LEAD_IN_MS / 1000) return
    while (m.samples.size > 1) {
      val first = m.samples.first()
      // Whole frames only; half a frame over is the rounding of the manifest's times.
      if (first.duration <= 0 || extra < first.duration - first.duration / 4) return
      extra -= first.duration
      m.dataAt += first.size
      m.samples.removeAt(0)
    }
  }

  private fun write(out: OutputStream, raf: RandomAccessFile, m: Moof, ticks: Long, video: Boolean, dataStart: Long, dataBytes: Long) {
    var decode = 0L
    var earliest = Long.MAX_VALUE
    for (s in m.samples) {
      earliest = minOf(earliest, decode + s.offset)
      decode += s.duration
    }
    val reordered = m.samples.any { it.offset != 0 }
    val marked = !video || m.samples.any { it.flags and NOT_A_KEY_FRAME != 0L }
    val sampleFlags = { i: Int, s: Sample ->
      when {
        marked -> s.flags
        i == 0 -> KEY_FRAME
        else -> DEPENDENT_FRAME
      }
    }
    val traf = { offset: Long ->
      SmoothHeader.box(
        "traf",
        SmoothHeader.full("tfhd", 0, 0x020000) { u32(SmoothHeader.TRACK_ID.toLong()) },
        SmoothHeader.full("tfdt", 1, 0) { u64(ticks) },
        SmoothHeader.full("trun", 1, 0x701 or if (reordered) 0x800 else 0) {
          u32(m.samples.size.toLong()).u32(offset)
          m.samples.forEachIndexed { i, s ->
            u32(s.duration).u32(s.size).u32(sampleFlags(i, s))
            if (reordered) u32(s.offset - earliest)
          }
          this
        },
      )
    }
    val moof = { offset: Long -> SmoothHeader.box("moof", SmoothHeader.full("mfhd", 0, 0) { u32(m.sequence) }, traf(offset)) }
    val long = dataBytes + 8 > 0xFFFFFFFFL
    val mdatHeader = if (long) SmoothHeader.Bytes().u32(1).ascii("mdat").u64(dataBytes + 16) else SmoothHeader.Bytes().u32(dataBytes + 8).ascii("mdat")
    val headerBytes = mdatHeader.toByteArray()
    val size = moof(0).size
    diskWrite {
      out.write(moof(size + headerBytes.size + (m.dataAt - dataStart)))
      out.write(headerBytes)
    }
    raf.seek(dataStart)
    val buffer = ByteArray(COPY_BYTES)
    var left = dataBytes
    while (left > 0) {
      val read = raf.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
      if (read < 0) throw truncated()
      diskWrite { out.write(buffer, 0, read) }
      left -= read
    }
  }

  private inline fun forEachBox(data: ByteArray, from: Int, to: Int, visit: (type: String, start: Int, end: Int) -> Unit) {
    var at = from
    while (at + 8 <= to) {
      val size = u32(data, at)
      if (size < 8 || at + size > to) throw notAFragment("a malformed Smooth Streaming fragment")
      visit(String(data, at + 4, 4, Charsets.ISO_8859_1), at + 8, (at + size).toInt())
      at += size.toInt()
    }
  }

  private class Reader(private val data: ByteArray, private var at: Int, private val end: Int) {
    fun u32(): Long {
      if (at + 4 > end) throw notAFragment("a malformed Smooth Streaming fragment")
      return u32(data, at).also { at += 4 }
    }

    fun skip(n: Int) {
      at += n
    }
  }

  private fun truncated() = MediaNetworkException("truncated Smooth Streaming fragment")

  private fun encrypted() = MediaRefusedException(ProbeFailure.DRM_PROTECTED, "encrypted Smooth Streaming fragment")

  private fun notAFragment(what: String) = MediaRefusedException(ProbeFailure.UNSUPPORTED_FORMAT, what)

  private fun u32(b: ByteArray, at: Int): Long =
    ((b[at].toLong() and 0xFF) shl 24) or ((b[at + 1].toLong() and 0xFF) shl 16) or ((b[at + 2].toLong() and 0xFF) shl 8) or
      (b[at + 3].toLong() and 0xFF)

  private fun u64(b: ByteArray, at: Int): Long = (u32(b, at) shl 32) or u32(b, at + 4)

  private const val COPY_BYTES = 64 * 1024
  private const val MAX_MOOF_BYTES = 4L * 1024 * 1024
  private const val MAX_SAMPLES = 1_000_000L

  /** More than any encoder's lead-in: a first fragment this much longer than listed is a manifest that is wrong. */
  private const val MAX_LEAD_IN_MS = 250L

  /** `sample_is_non_sync_sample`. */
  private const val NOT_A_KEY_FRAME = 0x00010000L
  private const val KEY_FRAME = 0x02000000L
  private const val DEPENDENT_FRAME = 0x01010000L

  /** PIFF's sample encryption box, a2394f52-5a9b-4f14-a244-6c427c648df4. */
  private val PIFF_ENCRYPTION = byteArrayOf(
    0xA2.toByte(), 0x39, 0x4F, 0x52, 0x5A, 0x9B.toByte(), 0x4F, 0x14, 0xA2.toByte(), 0x44, 0x6C, 0x42, 0x7C, 0x64, 0x8D.toByte(), 0xF4.toByte(),
  )
}
