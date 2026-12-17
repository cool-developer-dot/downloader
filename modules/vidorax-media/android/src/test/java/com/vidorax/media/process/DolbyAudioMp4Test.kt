package com.vidorax.media.process

import androidx.media3.common.MimeTypes
import com.vidorax.media.model.Container
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * Dolby sound (AC-3, E-AC-3: Dolby's own streams, broadcasters' HLS/DASH) merged into an MP4 as it is, with no Dolby
 * decoder on the phone: the frames are untouched and the MP4's sample entry is `ac-3`/`ec-3` with its `dac3`/`dec3`.
 * Fixtures: ffmpeg's AC-3 (stereo) and E-AC-3 (5.1) encoders, fragmented like CMAF.
 */
@RunWith(RobolectricTestRunner::class)
class DolbyAudioMp4Test {
  @get:Rule val tmp = TemporaryFolder()

  private fun fixture(name: String): File {
    val bytes = checkNotNull(javaClass.getResourceAsStream("/media/process/$name")) { "missing fixture $name" }.use { it.readBytes() }
    return File(tmp.root, name).apply { writeBytes(bytes) }
  }

  /** The raw bytes of every audio sample of [file], in order. */
  private fun audioSamples(file: File): List<ByteArray> {
    val extractor = MediaFiles.open(file, TrackContainer.MP4)
    try {
      val index = (0 until extractor.trackCount).first { MediaFiles.track(it, extractor.getTrackFormat(it))?.kind == TrackKind.AUDIO }
      extractor.selectTrack(index)
      val samples = ArrayList<ByteArray>()
      val buffer = java.nio.ByteBuffer.allocate(1 shl 16)
      while (extractor.sampleTrackIndex >= 0) {
        buffer.clear()
        val read = extractor.readSampleData(buffer, 0)
        samples += ByteArray(read).also { buffer.position(0); buffer.get(it) }
        extractor.advance()
      }
      return samples
    } finally {
      extractor.release()
    }
  }

  private fun merge(audio: String): File {
    val out = File(tmp.root, "out-$audio")
    Remuxer().remux(
      listOf(
        RemuxSource(fixture("split-video.mp4"), TrackContainer.MP4, takeAudio = false),
        RemuxSource(fixture(audio), TrackContainer.MP4, takeVideo = false),
      ),
      out,
      OutputContainer.MP4,
    )
    return out
  }

  @Test fun `E-AC-3 5_1 sound is merged into an MP4 as it is`() {
    val out = merge("eac3-audio.mp4")
    val info = checkNotNull(MediaFiles.read(out, TrackContainer.MP4))
    assertEquals("video/avc", info.video?.mimeType)
    assertEquals(MimeTypes.AUDIO_E_AC3, info.audio?.mimeType)
    assertEquals(6, info.audio?.format?.channelCount)
    assertEquals(48000, info.audio?.format?.sampleRate)
    assertFalse(info.fragmented)
    // Not one byte of the sound changed.
    val source = audioSamples(fixture("eac3-audio.mp4"))
    val written = audioSamples(out)
    assertEquals(source.size, written.size)
    source.zip(written).forEach { (a, b) -> assertArrayEquals(a, b) }
  }

  @Test fun `AC-3 sound is merged into an MP4 as it is`() {
    val out = merge("ac3-audio.mp4")
    val info = checkNotNull(MediaFiles.read(out, TrackContainer.MP4))
    assertEquals(MimeTypes.AUDIO_AC3, info.audio?.mimeType)
    assertEquals(2, info.audio?.format?.channelCount)
    assertEquals(audioSamples(fixture("ac3-audio.mp4")).size, audioSamples(out).size)
  }

  @Test fun `a phone without a Dolby decoder still gets the merged file`() = runBlocking {
    // Before: the E-AC-3 track had to be converted to AAC, which needs the decoder this phone does not have.
    val processor = MediaProcessor(codecs = CodecSupport { it !in DolbyAudioMp4.MIME_TYPES })
    val result = processor.process(
      ProcessingInput.Split(
        TrackFile(fixture("split-video.mp4"), TrackContainer.MP4),
        TrackFile(fixture("eac3-audio.mp4"), TrackContainer.MP4),
      ),
      tmp.newFolder("work"),
    )
    if (result is ProcessingResult.Failed) fail("${result.code}: ${result.message}")
    result as ProcessingResult.Done
    assertEquals(ProcessingOperation.MERGE, result.operation)
    assertEquals(Container.MP4, result.container)
    assertEquals(MimeTypes.AUDIO_E_AC3, MediaFiles.read(result.file, TrackContainer.MP4)?.audio?.mimeType)
  }

  @Test fun `the dac3 and dec3 boxes describe the stream`() {
    val ac3 = audioSamples(fixture("ac3-audio.mp4")).first()
    val dac3 = checkNotNull(DolbyAudioMp4.specificBox(MimeTypes.AUDIO_AC3, ac3))
    assertEquals("dac3", String(dac3, 4, 4, Charsets.ISO_8859_1))
    assertEquals(11, dac3.size)
    // fscod 0 (48 kHz), bsid 8, bsmod 0, acmod 2 (L R), lfeon 0, bit_rate_code 8 (128 kbps: 32, 40, 48, 56, 64, 80, 96, 112, 128…).
    val bits = dac3.copyOfRange(8, 11).fold(0) { acc, b -> (acc shl 8) or (b.toInt() and 0xFF) }
    assertEquals(0, bits ushr 22)
    assertEquals(8, (bits ushr 17) and 0x1F)
    assertEquals(2, (bits ushr 11) and 0x7)
    assertEquals(8, (bits ushr 5) and 0x1F)

    val eac3 = audioSamples(fixture("eac3-audio.mp4")).first()
    val dec3 = checkNotNull(DolbyAudioMp4.specificBox(MimeTypes.AUDIO_E_AC3, eac3))
    assertEquals("dec3", String(dec3, 4, 4, Charsets.ISO_8859_1))
    val payload = dec3.copyOfRange(8, dec3.size).fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xFF) }
    val bitsLen = (dec3.size - 8) * 8
    val dataRate = (payload ushr (bitsLen - 13)).toInt()
    assertTrue("data rate $dataRate kbps", dataRate in 180..200)
    assertEquals("one independent substream", 0, ((payload ushr (bitsLen - 16)) and 0x7).toInt())
    // acmod 7 (3/2) with LFE: 5.1.
    val acmod = ((payload ushr (bitsLen - 16 - 2 - 5 - 1 - 1 - 3 - 3)) and 0x7).toInt()
    assertEquals(7, acmod)

    assertNotNull(DolbyAudioMp4.specificBox(MimeTypes.AUDIO_E_AC3_JOC, eac3))
    assertEquals(null, DolbyAudioMp4.specificBox(MimeTypes.AUDIO_AC3, ByteArray(16)))
  }
}
