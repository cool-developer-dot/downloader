package com.vidorax.media.plan

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.container.NalUnitUtil
import java.io.ByteArrayOutputStream

/**
 * The `ftyp` + `moov` a Smooth Streaming track does not have. Its manifest carries what a decoder must know
 * (`CodecPrivateData`: the H.264/H.265 parameter sets, the AAC configuration) and a player builds the rest itself; in a
 * file it has to be there. One track, id [TRACK_ID], in the stream's own timescale, with no samples: they follow in
 * fragments ([com.vidorax.media.transfer.SmoothFragments]).
 */
@OptIn(UnstableApi::class)
internal class SmoothHeader private constructor(
  val bytes: ByteArray,
  /** RFC 6381, as a DASH manifest would name it. */
  val codecs: String,
  val width: Int?,
  val height: Int?,
) {
  /** A sample description: its box, the codec's name, and the picture size its parameter sets state. */
  private class Entry(val box: ByteArray, val codecs: String)

  /** A decoder configuration (`avcC`/`hvcC`) and the picture size, when it had to be read. */
  private class Picture(val configBox: ByteArray, val entryType: String, val codecs: String, val width: Int?, val height: Int?)

  companion object {
    const val TRACK_ID = 1

    /** Null for a codec an MP4 of this app does not hold (Windows Media video and sound, DTS…) or data that makes no sense. */
    fun of(level: SmoothStreaming.Level, stream: SmoothStreaming.Stream, lengthTicks: Long): SmoothHeader? = runCatching {
      if (stream.video) {
        val picture = when (level.fourCC?.uppercase()) {
          "H264", "AVC1", "X264", "DAVC" -> avc(level)
          "HVC1", "HEV1", "H265", "HEVC" -> hevc(level)
          else -> null
        } ?: return null
        val width = level.width ?: picture.width ?: stream.width ?: return null
        val height = level.height ?: picture.height ?: stream.height ?: return null
        SmoothHeader(file(stream, visualEntry(picture, width, height), lengthTicks, width, height), picture.codecs, width, height)
      } else {
        val sound = when (level.fourCC?.uppercase()) {
          "AACL", "AACH", "AACP", "AAC", "MP4A" -> aac(level)
          "AC-3", "AC3", "DAC3" -> ac3(level)
          "EC-3", "EC3", "DEC3" -> eac3(level)
          else -> null
        } ?: return null
        SmoothHeader(file(stream, sound.box, lengthTicks, 0, 0), sound.codecs, null, null)
      }
    }.getOrNull()

    // --- picture ---

    private fun avc(level: SmoothStreaming.Level): Picture? {
      val data = level.codecPrivateData
      // Some servers hand out the finished `avcC` record instead of the parameter sets with start codes.
      if (data.size > 6 && data[0].toInt() == 1 && data[4].toInt() and 0xFC == 0xFC) {
        return Picture(box("avcC", data), "avc1", avcCodecs(data[1], data[2], data[3]), null, null)
      }
      val units = nalUnits(data)
      val sps = units.filter { it[0].toInt() and 0x1F == NAL_SPS && it.size > 4 }
      val pps = units.filter { it[0].toInt() and 0x1F == NAL_PPS }
      if (sps.isEmpty() || pps.isEmpty()) return null
      val first = sps.first()
      val record = Bytes()
      record.u8(1).u8(first[1].toInt()).u8(first[2].toInt()).u8(first[3].toInt())
      record.u8(0xFC or (level.nalLengthSize - 1))
      record.u8(0xE0 or sps.size)
      sps.forEach { record.u16(it.size).raw(it) }
      record.u8(pps.size)
      pps.forEach { record.u16(it.size).raw(it) }
      if (first[1].toInt() and 0xFF in HIGH_PROFILES) {
        val bits = Bits(unescape(first), 4)
        bits.ue() // seq_parameter_set_id
        val chroma = bits.ue()
        if (chroma == 3) bits.read(1)
        record.u8(0xFC or chroma).u8(0xF8 or bits.ue()).u8(0xF8 or bits.ue()).u8(0)
      }
      val parsed = NalUnitUtil.parseSpsNalUnit(first, 0, first.size)
      return Picture(box("avcC", record.toByteArray()), "avc1", avcCodecs(first[1], first[2], first[3]), parsed.width, parsed.height)
    }

    private fun avcCodecs(profile: Byte, constraints: Byte, level: Byte) = "avc1.%02X%02X%02X".format(profile, constraints, level)

    private fun hevc(level: SmoothStreaming.Level): Picture? {
      val data = level.codecPrivateData
      if (data.size > 22 && data[0].toInt() == 1) return Picture(box("hvcC", data), "hvc1", hevcCodecs(data), null, null)
      val units = nalUnits(data).filter { it.size > 2 }.groupBy { (it[0].toInt() ushr 1) and 0x3F }
      val sps = units[NalUnitUtil.H265_NAL_UNIT_TYPE_SPS]?.first() ?: return null
      val parsed = NalUnitUtil.parseH265SpsNalUnit(sps, 0, sps.size, null)
      val plain = unescape(sps)
      val record = Bytes()
      // After the unit's two-byte header and one byte of ids: profile, tier, compatibility, constraints and level.
      record.u8(1).raw(plain.copyOfRange(3, 15))
      record.u16(0xF000).u8(0xFC).u8(0xFC or parsed.chromaFormatIdc)
      record.u8(0xF8 or parsed.bitDepthLumaMinus8).u8(0xF8 or parsed.bitDepthChromaMinus8)
      record.u16(0) // average frame rate: not stated
      val layers = parsed.maxSubLayersMinus1 + 1
      record.u8((layers shl 3) or ((plain[2].toInt() and 1) shl 2) or (level.nalLengthSize - 1))
      val arrays = listOf(NalUnitUtil.H265_NAL_UNIT_TYPE_VPS, NalUnitUtil.H265_NAL_UNIT_TYPE_SPS, NalUnitUtil.H265_NAL_UNIT_TYPE_PPS)
        .mapNotNull { type -> units[type]?.let { type to it } }
      if (arrays.size < 3) return null
      record.u8(arrays.size)
      for ((type, nals) in arrays) {
        record.u8(0x80 or type).u16(nals.size)
        nals.forEach { record.u16(it.size).raw(it) }
      }
      val bytes = record.toByteArray()
      return Picture(box("hvcC", bytes), "hvc1", hevcCodecs(bytes), parsed.width, parsed.height)
    }

    /** `hvc1.1.6.L120.90` from the record's profile, compatibility flags (bit-reversed), tier, level and constraints. */
    private fun hevcCodecs(record: ByteArray): String {
      val b = { i: Int -> record[i].toInt() and 0xFF }
      val space = listOf("", "A", "B", "C")[b(1) ushr 6]
      val tier = if (b(1) and 0x20 != 0) "H" else "L"
      val compatibility = Integer.reverse((b(2) shl 24) or (b(3) shl 16) or (b(4) shl 8) or b(5))
      val constraints = (6..11).map(b).dropLastWhile { it == 0 }.joinToString("") { ".%X".format(it) }
      return "hvc1.$space${b(1) and 0x1F}.%X.$tier${b(12)}".format(compatibility) + constraints
    }

    private fun visualEntry(picture: Picture, width: Int, height: Int): ByteArray = box(
      picture.entryType,
      Bytes().zeros(6).u16(1).zeros(16).u16(width).u16(height).u32(0x00480000).u32(0x00480000).zeros(4).u16(1).zeros(32)
        .u16(0x18).u16(0xFFFF).raw(picture.configBox).toByteArray(),
    )

    // --- sound ---

    private fun aac(level: SmoothStreaming.Level): Entry? {
      val rate = level.samplingRate ?: return null
      val config = level.codecPrivateData.takeIf { it.size >= 2 } ?: aacConfig(level) ?: return null
      val type = (config[0].toInt() and 0xFF) ushr 3
      val specific = Bytes().u8(5).u8(config.size).raw(config).toByteArray()
      val decoder = Bytes().u8(0x40).u8(0x15).zeros(3).u32(level.bitrate.toLong()).u32(level.bitrate.toLong()).raw(specific).toByteArray()
      val stream = Bytes().u16(0).u8(0).u8(4).u8(decoder.size).raw(decoder).u8(6).u8(1).u8(2).toByteArray()
      if (stream.size > 127) return null
      val esds = box("esds", Bytes().u32(0).u8(3).u8(stream.size).raw(stream).toByteArray())
      return Entry(audioEntry("mp4a", level.channels ?: 2, rate, esds), "mp4a.40.${if (type in 1..30) type else 2}")
    }

    /** An AudioSpecificConfig where the manifest has none: plain AAC, or (AACH) with the high half made by SBR. */
    private fun aacConfig(level: SmoothStreaming.Level): ByteArray? {
      val rate = AAC_RATES.indexOf(level.samplingRate).takeIf { it >= 0 } ?: return null
      val channels = when (val n = level.channels ?: 2) {
        in 1..6 -> n
        8 -> 7
        else -> return null
      }
      val high = level.fourCC.equals("AACH", ignoreCase = true)
      val core = if (high) AAC_RATES.indexOf(level.samplingRate!! / 2).takeIf { it >= 0 } ?: return null else rate
      // Object type (5 bits), rate (4), channels (4); then for SBR the output rate (4) and the core's type (5).
      return if (high) Bits.pack(5 to 5, core to 4, channels to 4, rate to 4, 2 to 5, 0 to 3) else Bits.pack(2 to 5, rate to 4, channels to 4, 0 to 3)
    }

    private fun ac3(level: SmoothStreaming.Level): Entry? {
      val rate = level.samplingRate ?: return null
      val rateCode = DOLBY_RATES.indexOf(rate).takeIf { it >= 0 } ?: return null
      val (mode, lfe) = dolbyChannels(level.channels)
      val bits = AC3_KBPS.indexOfFirst { it * 1000 >= level.bitrate }.takeIf { it >= 0 } ?: AC3_KBPS.lastIndex
      val dac3 = Bits.pack(rateCode to 2, 8 to 5, 0 to 3, mode to 3, lfe to 1, bits to 5, 0 to 5)
      return Entry(audioEntry("ac-3", level.channels ?: 2, rate, box("dac3", dac3)), "ac-3")
    }

    private fun eac3(level: SmoothStreaming.Level): Entry? {
      val rate = level.samplingRate ?: return null
      val rateCode = DOLBY_RATES.indexOf(rate).takeIf { it >= 0 } ?: return null
      val (mode, lfe) = dolbyChannels(level.channels)
      // The manifest's data is a wave format's tail (valid bits, speakers, the codec's id) and then the `dec3` payload.
      val dec3 = level.codecPrivateData.takeIf { it.size >= WAVE_EXTENSION_BYTES + 5 }?.copyOfRange(WAVE_EXTENSION_BYTES, level.codecPrivateData.size)
        ?: Bits.pack((level.bitrate / 1000).coerceIn(0, 0x1FFF) to 13, 0 to 3, rateCode to 2, 16 to 5, 0 to 5, mode to 3, lfe to 1, 0 to 8)
      return Entry(audioEntry("ec-3", level.channels ?: 2, rate, box("dec3", dec3)), "ec-3")
    }

    /** Dolby's channel arrangement (`acmod`) and whether there is a bass channel. */
    private fun dolbyChannels(channels: Int?): Pair<Int, Int> = when (channels) {
      1 -> 1 to 0
      3 -> 3 to 0
      4 -> 6 to 0
      5 -> 7 to 0
      6, 7, 8 -> 7 to 1
      else -> 2 to 0
    }

    private fun audioEntry(type: String, channels: Int, rate: Int, config: ByteArray): ByteArray = box(
      type,
      Bytes().zeros(6).u16(1).zeros(8).u16(channels).u16(16).zeros(4).u32(if (rate < 0x10000) rate.toLong() shl 16 else 0L)
        .raw(config).toByteArray(),
    )

    // --- the file around it ---

    private fun file(stream: SmoothStreaming.Stream, entry: ByteArray, lengthTicks: Long, width: Int, height: Int): ByteArray {
      val scale = stream.timescale
      val matrix = Bytes().u32(0x10000).zeros(12).u32(0x10000).zeros(12).u32(0x40000000).toByteArray()
      val ftyp = box("ftyp", Bytes().ascii("iso6").u32(1).ascii("isom").ascii("iso6").ascii("mp41").toByteArray())
      val mvhd = full("mvhd", 0, 0) {
        zeros(8).u32(scale).u32(0).u32(0x10000).u16(if (stream.video) 0 else 0x100).zeros(10).raw(matrix).zeros(24).u32(TRACK_ID + 1L)
      }
      val tkhd = full("tkhd", 0, 7) {
        zeros(8).u32(TRACK_ID.toLong()).zeros(16).zeros(4).u16(if (stream.video) 0 else 0x100).zeros(2).raw(matrix)
          .u32(width.toLong() shl 16).u32(height.toLong() shl 16)
      }
      val mdhd = full("mdhd", 0, 0) { zeros(8).u32(scale).u32(0).u16(language(stream.language)).u16(0) }
      val hdlr = full("hdlr", 0, 0) { zeros(4).ascii(if (stream.video) "vide" else "soun").zeros(12).ascii(if (stream.video) "Video" else "Sound").u8(0) }
      val media = if (stream.video) full("vmhd", 0, 1) { zeros(8) } else full("smhd", 0, 0) { zeros(4) }
      val dinf = box("dinf", full("dref", 0, 0) { u32(1).raw(full("url ", 0, 1) { this }) })
      val stbl = box(
        "stbl",
        full("stsd", 0, 0) { u32(1).raw(entry) }, full("stts", 0, 0) { u32(0) }, full("stsc", 0, 0) { u32(0) },
        full("stsz", 0, 0) { u32(0).u32(0) }, full("stco", 0, 0) { u32(0) },
      )
      val trak = box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", media, dinf, stbl)))
      val trex = full("trex", 0, 0) { u32(TRACK_ID.toLong()).u32(1).zeros(12) }
      val mvex = if (lengthTicks > 0) box("mvex", full("mehd", 1, 0) { u64(lengthTicks) }, trex) else box("mvex", trex)
      return ftyp + box("moov", mvhd, trak, mvex)
    }

    /** ISO 639-2 in three five-bit letters; `und` for anything else. */
    private fun language(tag: String?): Int {
      val code = tag?.substringBefore('-')?.lowercase()?.takeIf { it.length == 3 && it.all { c -> c in 'a'..'z' } } ?: "und"
      return code.fold(0) { packed, c -> (packed shl 5) or (c.code - 0x60) }
    }

    // --- parameter sets ---

    /** The units between start codes (`00 00 01`); zeros before a start code belong to it. */
    private fun nalUnits(data: ByteArray): List<ByteArray> {
      val starts = ArrayList<Int>()
      var i = 0
      while (i + 3 <= data.size) {
        if (data[i].toInt() == 0 && data[i + 1].toInt() == 0 && data[i + 2].toInt() == 1) {
          starts += i + 3
          i += 3
        } else {
          i++
        }
      }
      return starts.mapIndexedNotNull { n, start ->
        var end = starts.getOrNull(n + 1)?.minus(3) ?: data.size
        while (end > start && data[end - 1].toInt() == 0) end--
        if (end > start) data.copyOfRange(start, end) else null
      }
    }

    /** Without the bytes that keep a start code from appearing inside a unit (`00 00 03`). */
    private fun unescape(unit: ByteArray): ByteArray {
      val copy = unit.copyOf()
      return copy.copyOf(NalUnitUtil.unescapeStream(copy, copy.size))
    }

    // --- bytes ---

    fun box(type: String, vararg payload: ByteArray): ByteArray {
      val out = Bytes().u32(8L + payload.sumOf { it.size }).ascii(type)
      payload.forEach { out.raw(it) }
      return out.toByteArray()
    }

    fun full(type: String, version: Int, flags: Int, payload: Bytes.() -> Bytes): ByteArray =
      box(type, Bytes().u32((version.toLong() shl 24) or flags.toLong()).payload().toByteArray())

    private const val NAL_SPS = 7
    private const val NAL_PPS = 8
    private const val WAVE_EXTENSION_BYTES = 22
    private val HIGH_PROFILES = setOf(100, 110, 122, 244, 44, 83, 86, 118, 128)
    private val AAC_RATES = listOf(96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350)
    private val DOLBY_RATES = listOf(48000, 44100, 32000)
    private val AC3_KBPS = listOf(32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640)
  }

  /** Big-endian bytes, in the order written. */
  class Bytes {
    private val out = ByteArrayOutputStream()

    fun u8(v: Int) = apply { out.write(v) }
    fun u16(v: Int) = u8(v ushr 8).u8(v)
    fun u32(v: Long) = u16((v ushr 16).toInt()).u16(v.toInt())
    fun u64(v: Long) = u32(v ushr 32).u32(v)
    fun zeros(n: Int) = apply { repeat(n) { out.write(0) } }
    fun raw(b: ByteArray) = apply { out.write(b, 0, b.size) }
    fun ascii(s: String) = raw(s.toByteArray(Charsets.ISO_8859_1))
    fun toByteArray(): ByteArray = out.toByteArray()
  }

  private class Bits(private val data: ByteArray, startByte: Int) {
    private var at = startByte * 8

    fun read(n: Int): Int {
      var v = 0
      repeat(n) {
        v = (v shl 1) or ((data[at ushr 3].toInt() ushr (7 - (at and 7))) and 1)
        at++
      }
      return v
    }

    /** Exp-Golomb, unsigned. */
    fun ue(): Int {
      var zeros = 0
      while (read(1) == 0) zeros++
      return (1 shl zeros) - 1 + read(zeros)
    }

    companion object {
      /** (value to bits), packed; the last byte is filled with zeros. */
      fun pack(vararg fields: Pair<Int, Int>): ByteArray {
        val total = fields.sumOf { it.second }
        val out = ByteArray((total + 7) / 8)
        var at = 0
        for ((value, bits) in fields) {
          for (i in bits - 1 downTo 0) {
            if ((value ushr i) and 1 == 1) out[at ushr 3] = (out[at ushr 3].toInt() or (0x80 ushr (at and 7))).toByte()
            at++
          }
        }
        return out
      }
    }
  }
}
