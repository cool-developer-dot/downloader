package com.vidorax.media.player

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/**
 * #650 Waveform: how loud a file's sound is along its length, as [read]'s `points` values from 0 to 1. The phone's own
 * decoder reads the sound; nothing is written and nothing leaves the phone.
 *
 * Up to [WHOLE_FILE_US] the whole sound is decoded. A longer file (an audiobook, a film) is looked at in short pieces,
 * one per point, so an hour takes a few seconds, not a minute.
 */
internal object Waveform {
  private const val WHOLE_FILE_US = 6 * 60 * 1_000_000L
  private const val PIECE_US = 120_000L
  private const val WAIT_US = 10_000L

  class NoSoundException : Exception("This file has no sound that this phone can read")

  suspend fun read(context: Context, uri: Uri, points: Int): List<Float> = withContext(Dispatchers.IO) {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      if (uri.scheme == "file" || uri.scheme == null) extractor.setDataSource(requireNotNull(uri.path)) else extractor.setDataSource(context, uri, null)
      val track = (0 until extractor.trackCount).firstOrNull {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      } ?: throw NoSoundException()
      extractor.selectTrack(track)
      val format = extractor.getTrackFormat(track)
      val durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
      if (durationUs <= 0) throw NoSoundException()
      val decoder = MediaCodec.createDecoderByType(requireNotNull(format.getString(MediaFormat.KEY_MIME)))
      codec = decoder
      decoder.configure(format, null, null, 0)
      decoder.start()
      val levels = Levels(points, durationUs)
      if (durationUs <= WHOLE_FILE_US) {
        decode(extractor, decoder, levels, untilUs = Long.MAX_VALUE) { ensureActive() }
      } else {
        for (point in 0 until points) {
          val at = durationUs * point / points
          extractor.seekTo(at, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
          decoder.flush()
          decode(extractor, decoder, levels, untilUs = at + PIECE_US) { ensureActive() }
        }
      }
      levels.scaled()
    } catch (error: IllegalStateException) {
      if (error is kotlinx.coroutines.CancellationException) throw error
      throw NoSoundException()
    } finally {
      runCatching { codec?.stop() }
      codec?.release()
      extractor.release()
    }
  }

  private fun decode(extractor: MediaExtractor, codec: MediaCodec, levels: Levels, untilUs: Long, check: () -> Unit) {
    val info = MediaCodec.BufferInfo()
    var inputDone = false
    var idle = 0
    while (idle < 200) {
      check()
      if (!inputDone) {
        val index = codec.dequeueInputBuffer(WAIT_US)
        if (index >= 0) {
          val buffer = requireNotNull(codec.getInputBuffer(index))
          val size = extractor.readSampleData(buffer, 0)
          if (size < 0 || extractor.sampleTime > untilUs) {
            // A piece of a long file ends without "end of stream": the codec is flushed and used for the next one.
            if (untilUs == Long.MAX_VALUE) {
              codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            } else {
              codec.queueInputBuffer(index, 0, 0, 0, 0)
            }
            inputDone = true
          } else {
            codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val out = codec.dequeueOutputBuffer(info, WAIT_US)
      if (out >= 0) {
        idle = 0
        if (info.size > 0) levels.add(requireNotNull(codec.getOutputBuffer(out)), info, codec.outputFormat)
        codec.releaseOutputBuffer(out, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      } else if (inputDone) {
        if (untilUs != Long.MAX_VALUE) return
        idle++
      }
    }
  }

  /** Pure apart from the codec's buffer: the mean square of the sound of each point (JVM-tested). */
  internal class Levels(private val points: Int, private val durationUs: Long) {
    private val sums = DoubleArray(points)
    private val counts = LongArray(points)

    fun add(buffer: ByteBuffer, info: MediaCodec.BufferInfo, format: MediaFormat) {
      val float = format.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
        format.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
      buffer.position(info.offset)
      buffer.limit(info.offset + info.size)
      buffer.order(ByteOrder.nativeOrder())
      var sum = 0.0
      var count = 0L
      if (float) {
        while (buffer.remaining() >= 4) {
          val v = buffer.getFloat().toDouble()
          sum += v * v
          count++
        }
      } else {
        while (buffer.remaining() >= 2) {
          val v = buffer.getShort() / 32768.0
          sum += v * v
          count++
        }
      }
      add(info.presentationTimeUs, sum, count)
    }

    fun add(timeUs: Long, sum: Double, count: Long) {
      if (count <= 0) return
      val point = (timeUs.coerceAtLeast(0) * points / durationUs).toInt().coerceIn(0, points - 1)
      sums[point] += sum
      counts[point] += count
    }

    /** 0–1, the loudest point at 1. A point no sound fell in takes its neighbour's; silence stays 0. */
    fun scaled(): List<Float> {
      if (counts.all { it == 0L }) throw NoSoundException()
      val rms = DoubleArray(points) { if (counts[it] > 0) sqrt(sums[it] / counts[it]) else -1.0 }
      for (i in 1 until points) if (rms[i] < 0) rms[i] = rms[i - 1]
      for (i in points - 2 downTo 0) if (rms[i] < 0) rms[i] = rms[i + 1]
      val top = max(rms.max(), 1e-4)
      return rms.map { min(1.0, it / top).toFloat() }
    }
  }
}
