package com.vidorax.media.transfer

import com.vidorax.media.model.ProbeFailure
import com.vidorax.media.net.MediaNetworkException
import com.vidorax.media.net.MediaRefusedException
import com.vidorax.media.plan.SmoothFragment
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** A Smooth Streaming fragment made to stand in a file: its time, its track, its marks — and its data untouched. */
class SmoothFragmentsTest {
  @get:Rule val tmp = TemporaryFolder()

  private val timescale = 10_000_000L

  private fun box(type: String, vararg payload: ByteArray): ByteArray {
    val out = ByteArrayOutputStream()
    DataOutputStream(out).writeInt(8 + payload.sumOf { it.size })
    out.write(type.toByteArray())
    payload.forEach { out.write(it) }
    return out.toByteArray()
  }

  private fun ints(vararg v: Int): ByteArray = ByteArrayOutputStream().also { o -> DataOutputStream(o).run { v.forEach { writeInt(it) } } }.toByteArray()

  /** One sample: duration, bytes, picture order offset. */
  private class S(val duration: Int, val data: ByteArray, val offset: Int = 0)

  /** As Expression Encoder writes one: track 2, the same flags on every sample, no time, `sdtp`. */
  private fun fragment(samples: List<S>, extra: ByteArray = ByteArray(0), lead: ByteArray = ByteArray(0)): ByteArray {
    fun moof(offset: Int) = box(
      "moof",
      box("mfhd", ints(0, 7)),
      box(
        "traf",
        box("tfhd", ints(0x20, 2, 0x4001)),
        box("trun", ints(0xB05, samples.size, offset, 0x4002), ints(*samples.flatMap { listOf(it.duration, it.data.size, it.offset) }.toIntArray())),
        box("sdtp", ints(0)),
        extra,
      ),
    )
    return lead + moof(moof(0).size + 8) + box("mdat", *samples.map { it.data }.toTypedArray())
  }

  private fun rewrite(bytes: ByteArray, fragment: SmoothFragment): ByteArray {
    val source = tmp.newFile().apply { writeBytes(bytes) }
    val target = tmp.newFile()
    SmoothFragments.rewrite(source, target, fragment)
    return target.readBytes()
  }

  private class Out(val sequence: Int, val track: Int, val time: Long, val samples: List<IntArray>, val data: List<ByteArray>)

  private fun i(b: ByteArray, at: Int) = java.nio.ByteBuffer.wrap(b).getInt(at)

  private fun find(b: ByteArray, type: String) = String(b, Charsets.ISO_8859_1).indexOf(type) + 4

  /** Reads back exactly the boxes a file needs, and each sample's bytes through its own offset. */
  private fun read(b: ByteArray): Out {
    val trun = find(b, "trun")
    assertEquals("version 1, explicit samples", 0x01000F01, i(b, trun))
    val count = i(b, trun + 4)
    var data = i(b, trun + 8)
    val samples = (0 until count).map { n -> IntArray(4) { i(b, trun + 12 + n * 16 + it * 4) } }
    val bytes = samples.map { s -> b.copyOfRange(data, data + s[1]).also { data += s[1] } }
    return Out(i(b, find(b, "mfhd") + 4), i(b, find(b, "tfhd") + 4), java.nio.ByteBuffer.wrap(b).getLong(find(b, "tfdt") + 4), samples, bytes)
  }

  private val gop = listOf(S(420000, byteArrayOf(1, 1, 1)), S(420000, byteArrayOf(2, 2), 410000), S(410000, byteArrayOf(3), -420000))

  @Test fun aVideoFragmentGetsItsTimeItsTrackAndItsOneKeyFrame() {
    val out = read(rewrite(fragment(gop, lead = box("styp", ints(0))), SmoothFragment(20_020_000, 1_250_000, timescale, video = true, first = false)))
    assertEquals(20_020_000L, out.time)
    assertEquals(1, out.track)
    assertEquals(7, out.sequence)
    assertEquals(listOf(420000, 420000, 410000), out.samples.map { it[0] })
    assertEquals("only the first can be jumped to", listOf(0x02000000, 0x01010000, 0x01010000), out.samples.map { it[2] })
    assertEquals(listOf(0, 410000, -420000), out.samples.map { it[3] })
    assertEquals(gop.map { it.data.toList() }, out.data.map { it.toList() })
  }

  @Test fun theFirstPictureIsShownAtTheManifestsTime() {
    // An encoder that keeps every offset positive starts two frames late: that delay is not the stream's.
    val late = listOf(S(100, byteArrayOf(1), 200), S(100, byteArrayOf(2), 400), S(100, byteArrayOf(3), 0), S(100, byteArrayOf(4), 0))
    val out = read(rewrite(fragment(late), SmoothFragment(5000, 400, 1000, video = true, first = true)))
    val shown = out.samples.mapIndexed { n, s -> out.time + n * 100 + s[3] }
    assertEquals(5000L, shown.min())
    assertEquals(listOf(5000L, 5300L, 5000L, 5100L), shown)
  }

  @Test fun theEncodersSilentLeadInIsLeftOutOfTheFirstSoundFragmentOnly() {
    val frames = (0 until 10).map { S(213_333, ByteArray(it + 1) { _ -> it.toByte() }) }
    val listed = 8 * 213_333L + 5
    val first = read(rewrite(fragment(frames).withoutOffsets(), SmoothFragment(0, listed, timescale, video = false, first = true)).asReordered())
    assertEquals(8, first.samples.size)
    assertEquals("the data follows the frames that stay", frames.drop(2).map { it.data.toList() }, first.data.map { it.toList() })
    val later = read(rewrite(fragment(frames).withoutOffsets(), SmoothFragment(9, listed, timescale, video = false, first = false)).asReordered())
    assertEquals(10, later.samples.size)
    // A list that is simply wrong is no lead-in.
    val wrong = read(rewrite(fragment(frames).withoutOffsets(), SmoothFragment(0, 1000, 1000, video = false, first = true)).asReordered())
    assertEquals(10, wrong.samples.size)
  }

  // The helpers above write and read picture offsets; a sound fragment has none, so its output is read as one that has.
  private fun ByteArray.withoutOffsets() = this

  private fun ByteArray.asReordered(): ByteArray {
    val trun = find(this, "trun")
    if (i(this, trun) == 0x01000F01) return this
    val count = i(this, trun + 4)
    val offset = i(this, trun + 8)
    val samples = (0 until count).flatMap { n -> listOf(i(this, trun + 12 + n * 12), i(this, trun + 16 + n * 12), i(this, trun + 20 + n * 12), 0) }
    val head = copyOfRange(0, trun)
    val rebuilt = head + ints(0x01000F01, count, offset + 4 * count, *samples.toIntArray())
    return rebuilt + copyOfRange(trun + 12 + count * 12, size)
  }

  @Test fun aFragmentInTwoPiecesRunsOn() {
    val one = fragment(gop)
    val out = rewrite(one + one, SmoothFragment(1000, 0, timescale, video = true, first = false))
    val half = out.size / 2
    assertEquals(1000L, read(out.copyOfRange(0, half)).time)
    assertEquals(1000L + 1_250_000, read(out.copyOfRange(half, out.size)).time)
    assertArrayEquals(read(out.copyOfRange(half, out.size)).data[0], gop[0].data)
  }

  @Test fun whatIsNotAWholeClearFragmentIsRefusedOrAskedForAgain() {
    val at = SmoothFragment(0, 0, timescale, video = true, first = false)
    val whole = fragment(gop)
    for (cut in listOf(40, whole.size - 1)) {
      assertThrows("cut at $cut", MediaNetworkException::class.java) { rewrite(whole.copyOf(cut), at) }
    }
    val piff = byteArrayOf(-0x5E, 0x39, 0x4F, 0x52, 0x5A, -0x65, 0x4F, 0x14, -0x5E, 0x44, 0x6C, 0x42, 0x7C, 0x64, -0x73, -0x0C)
    for (encryption in listOf(box("uuid", piff, ints(2, 0)), box("senc", ints(0, 0)))) {
      val refused = assertThrows(MediaRefusedException::class.java) { rewrite(fragment(gop, extra = encryption), at) }
      assertEquals(ProbeFailure.DRM_PROTECTED, refused.reason)
    }
    val page = assertThrows(MediaRefusedException::class.java) { rewrite("<html><body>Not here</body></html>".toByteArray(), at) }
    assertEquals(ProbeFailure.UNSUPPORTED_FORMAT, page.reason)
  }
}
