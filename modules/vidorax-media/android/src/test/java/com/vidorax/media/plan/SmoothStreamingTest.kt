package com.vidorax.media.plan

import androidx.media3.common.C
import androidx.media3.container.NalUnitUtil
import com.vidorax.media.model.ProbeFailure
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Smooth Streaming manifests, as encoders and servers really write them, read into the DASH manifest they are equivalent to. */
@RunWith(RobolectricTestRunner::class)
class SmoothStreamingTest {
  private val url = "https://cdn.example/v/movie.ism/Manifest?tok=1"

  /** Expression Encoder's own (720p High profile), and Unified Streaming's H.265 record. */
  private val avcPrivate = "000000016764001FAC2CA5014016EFFC100010014808080A000007D200017700C100005A648000B4C9FE31C6080002D3240005A64FF18E1DA12251600000000168E9093525"
  private val hvcC = "01016000000090000000000096F000FCFDF8F800000F03A00001001840010C01FFFF016000000300900000030000030096959809A10001002F420101016000000300900000030000030096A00348802F1F596566924CAF016A02020208000003000800000300C040A2000100074401C172B46240"

  private fun video(levels: String = level(2962000, 1280, 720) + level(230000, 224, 128), attributes: String = "", chunks: String = """<c d="20020000"/><c d="20020000"/><c d="6670001"/>""") =
    """<StreamIndex Type="video" Name="video" Url="QualityLevels({bitrate})/Fragments(video={start time})" $attributes>$levels$chunks</StreamIndex>"""

  private fun level(bitrate: Int, width: Int, height: Int, fourCC: String = "H264", data: String = avcPrivate, inner: String = "") =
    """<QualityLevel Bitrate="$bitrate" FourCC="$fourCC" MaxWidth="$width" MaxHeight="$height" CodecPrivateData="$data">$inner</QualityLevel>"""

  private fun audio(fourCC: String = "AACL", data: String = "1210", name: String = "audio", channels: Int = 2) =
    """<StreamIndex Type="audio" Name="$name" Language="eng" Url="QualityLevels({bitrate})/Fragments($name={start time})">
      <QualityLevel FourCC="$fourCC" Bitrate="128000" SamplingRate="44100" Channels="$channels" AudioTag="255" CodecPrivateData="$data"/>
      <c d="20201360"/><c d="19969161"/><c d="6000000"/></StreamIndex>"""

  private fun document(body: String, attributes: String = """Duration="46710001"""") =
    """<?xml version="1.0" encoding="UTF-8"?><!--Created with Expression Encoder--><SmoothStreamingMedia MajorVersion="2" MinorVersion="1" $attributes>$body</SmoothStreamingMedia>"""

  private fun parse(text: String, bytes: ByteArray = text.toByteArray()) = when (val parsed = SmoothStreaming.parse(url, bytes)) {
    is SmoothStreaming.Parsed.Ok -> parsed.manifest
    is SmoothStreaming.Parsed.Refused -> throw AssertionError("${parsed.reason}: ${parsed.message}")
  }

  private fun refusal(text: String): SmoothStreaming.Parsed.Refused {
    val parsed = SmoothStreaming.parse(url, text.toByteArray())
    if (parsed !is SmoothStreaming.Parsed.Refused) fail("expected a refusal")
    return parsed as SmoothStreaming.Parsed.Refused
  }

  private fun representations(text: String, type: Int = C.TRACK_TYPE_VIDEO) =
    parse(text).getPeriod(0).adaptationSets.filter { it.type == type }.flatMap { it.representations }.map { it as SmoothRepresentation }

  private fun urls(rep: SmoothRepresentation) = (0 until rep.getSegmentCount(1)).map { rep.getSegmentUrl(it).resolveUriString(rep.baseUrls[0].url) }

  @Test fun everyQualityIsListedWithItsOwnFragments() {
    val levels = representations(document(video() + audio()))
    assertEquals(listOf(720, 128), levels.map { it.format.height })
    assertEquals(listOf(2962000, 230000), levels.map { it.format.bitrate })
    assertEquals("avc1.64001F", levels[0].format.codecs)
    assertEquals(
      listOf(0L, 20020000L, 40040000L).map { "https://cdn.example/v/movie.ism/QualityLevels(2962000)/Fragments(video=$it)" },
      urls(levels[0]),
    )
    val sound = representations(document(video() + audio()), C.TRACK_TYPE_AUDIO).single()
    assertEquals("mp4a.40.2", sound.format.codecs)
    assertEquals("https://cdn.example/v/movie.ism/QualityLevels(128000)/Fragments(audio=20201360)", urls(sound)[1])
    assertEquals(4671L, parse(document(video() + audio())).durationMs)
  }

  @Test fun aManifestInUtf16IsTheSameManifest() {
    val text = document(video() + audio()).replace("UTF-8", "utf-16")
    val withMark = byteArrayOf(0xFF.toByte(), 0xFE.toByte()) + text.toByteArray(Charsets.UTF_16LE)
    for (bytes in listOf(withMark, text.toByteArray(Charsets.UTF_16LE), text.toByteArray(Charsets.UTF_16BE))) {
      assertTrue(MediaSniffer.isSmoothManifest(bytes))
      assertEquals(2, parse(text, bytes).getPeriod(0).adaptationSets.size)
    }
    assertTrue(MediaSniffer.isSmoothManifest(document(video()).toByteArray()))
    assertFalse(MediaSniffer.isSmoothManifest("<?xml version=\"1.0\"?><MPD></MPD>".toByteArray()))
    assertFalse(MediaSniffer.isSmoothManifest("<html><body>&lt;SmoothStreamingMedia how to</body></html>".toByteArray()))
    assertFalse(MediaSniffer.isSmoothManifest(ByteArray(0)))
  }

  @Test fun fragmentTimesFollowTheListWhicheverWayItIsWritten() {
    fun times(chunks: String, attributes: String = "") =
      representations(document(video(chunks = chunks, attributes = attributes))).first().let { rep -> urls(rep).map { it.substringAfter("video=").removeSuffix(")").toLong() } to rep }

    assertEquals("repeats", listOf(0L, 20L, 40L, 60L), times("""<c t="0" d="20" r="3"/><c d="5"/>""").first)
    assertEquals("lengths left out", listOf(100L, 120L, 150L), times("""<c t="100"/><c t="120"/><c t="150" d="10"/>""").first)
    val (fromHour, rep) = times("""<c t="36000000000" d="20000000"/><c d="20000000"/>""")
    assertEquals("asked for by the channel's clock", listOf(36000000000L, 36020000000L), fromHour)
    val first = rep.fragmentRef(HlsSegmentRef("u"), 0).smooth!!
    val second = rep.fragmentRef(HlsSegmentRef("u"), 1).smooth!!
    assertEquals("the file starts at zero", listOf(0L, 20000000L), listOf(first.startTicks, second.startTicks))
    assertEquals(listOf(true, false), listOf(first.first, second.first))
    assertEquals(90000L, times("""<c d="180000"/>""", """TimeScale="90000"""").second.fragmentRef(HlsSegmentRef("u"), 0).smooth!!.timescale)
  }

  @Test fun customAttributesArePartOfTheAddress() {
    val inner = """<CustomAttributes><Attribute Name="Hw" Value="phone"/><Attribute Name="x" Value="1"/></CustomAttributes>"""
    val body = video(levels = level(500000, 320, 180, inner = inner)).replace("({bitrate})", "({Bitrate},{CustomAttributes})").replace("{start time}", "{start_time}")
    assertEquals("https://cdn.example/v/movie.ism/QualityLevels(500000,Hw=phone,x=1)/Fragments(video=0)", urls(representations(document(body)).single())[0])
    val none = video(levels = level(500000, 320, 180)).replace("({bitrate})", "({bitrate},{CustomAttributes})")
    assertEquals("https://cdn.example/v/movie.ism/QualityLevels(500000)/Fragments(video=0)", urls(representations(document(none)).single())[0])
  }

  @Test fun theHeaderIsAnMp4TracksOwnHeader() {
    val header = representations(document(video())).first().header.bytes
    assertEquals(listOf("vide"), MediaSniffer.trackHandlers(header)?.toList())
    assertFalse(MediaSniffer.hasEncryptionEvidence(header))
    assertEquals(1280 to 720, MediaSniffer.trackSummary(header).let { it.width to it.height })
    val sound = representations(document(audio()), C.TRACK_TYPE_AUDIO).single().header.bytes
    assertEquals(listOf("soun"), MediaSniffer.trackHandlers(sound)?.toList())
  }

  @Test fun h265IsNamedFromItsRecordAndTheRecordIsKept() {
    val rep = representations(document(video(levels = level(1583000, 3360, 1500, "hvc1", hvcC)))).single()
    assertTrue(rep.format.codecs!!, Regex("""hvc1\.1\.6\.L\d+\.90""").matches(rep.format.codecs!!))
    // The same parameter sets with start codes make the same description.
    val record = ByteArray(hvcC.length / 2) { hvcC.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    val nals = parameterSets(record)
    val annexB = nals.joinToString("") { nal -> "00000001" + nal.joinToString("") { "%02X".format(it) } }
    val rebuilt = representations(document(video(levels = level(1583000, 3360, 1500, "HVC1", annexB)))).single()
    assertEquals(rep.format.codecs, rebuilt.format.codecs)
    val box = rebuilt.header.bytes
    val at = String(box, Charsets.ISO_8859_1).indexOf("hvcC") + 4
    assertArrayEquals("profile, tier, level", record.copyOfRange(0, 13), box.copyOfRange(at, at + 13))
    assertArrayEquals("chroma and depth", record.copyOfRange(16, 19), box.copyOfRange(at + 16, at + 19))
  }

  private fun parameterSets(record: ByteArray): List<ByteArray> {
    val out = ArrayList<ByteArray>()
    var at = 23
    repeat(record[22].toInt()) {
      val type = record[at].toInt() and 0x3F
      val count = ((record[at + 1].toInt() and 0xFF) shl 8) or (record[at + 2].toInt() and 0xFF)
      at += 3
      repeat(count) {
        val size = ((record[at].toInt() and 0xFF) shl 8) or (record[at + 1].toInt() and 0xFF)
        if (type in NalUnitUtil.H265_NAL_UNIT_TYPE_VPS..NalUnitUtil.H265_NAL_UNIT_TYPE_PPS) out += record.copyOfRange(at + 2, at + 2 + size)
        at += 2 + size
      }
    }
    return out
  }

  @Test fun aSoundWithoutItsConfigurationGetsOne() {
    fun config(fourCC: String): String {
      val header = representations(document(audio(fourCC = fourCC, data = "")), C.TRACK_TYPE_AUDIO).single().header.bytes
      val at = String(header, Charsets.ISO_8859_1).indexOf("esds")
      return header.copyOfRange(at, at + 60).joinToString("") { "%02x".format(it) }
    }
    assertTrue("AAC-LC, 44.1 kHz, stereo", "05021210" in config("AACL"))
    assertTrue("SBR over a 22.05 kHz core", "05042b920800" in config("AACH"))
    assertEquals("ec-3", representations(document(audio("EC-3", "00063F000000AF87FBA7022DFB42A4D405CD93843BDD0700200F00", channels = 6).replace("44100", "48000")), C.TRACK_TYPE_AUDIO).single().format.codecs)
  }

  @Test fun whatCannotBeSavedSaysWhy() {
    assertEquals(ProbeFailure.DRM_PROTECTED, refusal(document(video() + "<Protection><ProtectionHeader SystemID=\"9a04f079\">AAA=</ProtectionHeader></Protection>")).reason)
    val windowsMedia = refusal(document(video(levels = level(500000, 320, 240, "WVC1", "250000010FCB")) + audio()))
    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, windowsMedia.reason)
    assertTrue(windowsMedia.message, "WVC1" in windowsMedia.message)
    assertTrue("never a silent video", "WMAP" in refusal(document(video() + audio(fourCC = "WMAP", data = "1000"))).message)
    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, refusal(document("")).reason)
  }

  @Test fun aLiveChannelKeepsItsClock() {
    val live = parse(document(video(chunks = """<c t="17983595270400000" d="19200000"/><c d="19200000"/>"""), """IsLive="TRUE" Duration="0" DVRWindowLength="6000000000""""))
    assertTrue(live.dynamic)
    val rep = live.getPeriod(0).adaptationSets.single().representations[0] as SmoothRepresentation
    assertEquals(17983595270400000L, rep.fragmentRef(HlsSegmentRef("u"), 0).smooth!!.startTicks)
    assertFalse("a header that is the same on every reload", String(rep.header.bytes, Charsets.ISO_8859_1).contains("mehd"))
  }

  @Test fun aPresentationLinkIsReadThroughItsManifest() {
    assertEquals("https://a.example/x.ism/Manifest", SmoothStreaming.manifestUrl("https://a.example/x.ism"))
    assertEquals("https://a.example/x.isml/Manifest?t=1#f", SmoothStreaming.manifestUrl("https://a.example/x.isml/?t=1#f"))
    for (same in listOf("https://a.example/x.ism/manifest", "https://a.example/x.ism/.m3u8", "https://a.example/x.mpd", "https://a.example/?u=x.ism", "https://a.example/prism")) {
      assertEquals(same, SmoothStreaming.manifestUrl(same))
    }
    assertTrue(SmoothStreaming.looksLikeManifest("https://a.example/x.ism/manifest?t=1"))
    assertTrue(SmoothStreaming.looksLikeManifest("https://a.example/x.isml"))
    assertFalse(SmoothStreaming.looksLikeManifest("https://a.example/x.ism/manifest(format=m3u8-aapl)"))
    assertNull(refusal(document("")).takeIf { it.message.isEmpty() })
  }
}
