package com.vidorax.media.process

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.Mp4Muxer
import com.vidorax.media.model.DownloadErrorCode
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer

/** Writes several sound-only MP4 files one after the other into one, without re-encoding. */
@OptIn(UnstableApi::class)
internal object SoundJoiner {
  /** One AAC frame at 44.1 kHz, until the track's own spacing is known. */
  private const val DEFAULT_FRAME_US = 23_220L

  /** Whether one track can hold them all: the same codec set up the same way. */
  fun fits(files: List<File>): Boolean {
    val formats = files.map { MediaFiles.read(it, TrackContainer.MP4)?.audio?.format ?: return false }
    val first = formats.first()
    return formats.all {
      it.sampleMimeType == first.sampleMimeType && it.sampleRate == first.sampleRate && it.channelCount == first.channelCount &&
        it.initializationDataEquals(first)
    }
  }

  fun join(files: List<File>, output: File, ensureActive: () -> Unit = {}) {
    output.delete()
    var done = false
    val muxer = Mp4Muxer.Builder(FileOutputStream(output)).setSampleCopyingEnabled(true).setAttemptStreamableOutputEnabled(false).build()
    try {
      var track = -1
      var startUs = 0L
      var buffer = ByteBuffer.allocateDirect(64 * 1024)
      for (file in files) {
        ensureActive()
        val extractor = MediaFiles.open(file, TrackContainer.MP4)
        try {
          val index = (0 until extractor.trackCount).first { MediaFiles.track(it, extractor.getTrackFormat(it))?.kind == TrackKind.AUDIO }
          if (track < 0) track = muxer.addTrack(MediaFiles.track(index, extractor.getTrackFormat(index))!!.format)
          extractor.selectTrack(index)
          var first: Long? = null
          var lastUs = startUs
          var frameUs = DEFAULT_FRAME_US
          while (extractor.sampleTrackIndex >= 0) {
            val size = extractor.sampleSize.toInt()
            if (buffer.capacity() < size) buffer = ByteBuffer.allocateDirect(size * 2)
            buffer.clear()
            val read = extractor.readSampleData(buffer, 0)
            if (read > 0) {
              val origin = first ?: extractor.sampleTime.also { first = it }
              val timeUs = startUs + extractor.sampleTime - origin
              if (timeUs > lastUs) frameUs = timeUs - lastUs
              buffer.position(0)
              buffer.limit(read)
              muxer.writeSampleData(track, buffer, BufferInfo(timeUs, read, C.BUFFER_FLAG_KEY_FRAME))
              lastUs = timeUs
            }
            extractor.advance()
          }
          if (first != null) startUs = lastUs + frameUs
        } finally {
          extractor.release()
        }
      }
      muxer.close()
      done = true
    } catch (e: kotlinx.coroutines.CancellationException) {
      throw e
    } catch (e: Exception) {
      throw ProcessingException(DownloadErrorCode.MUX_FAILED, "joining the sound failed: ${e.message}", e)
    } finally {
      if (!done) {
        runCatching { muxer.close() }
        output.delete()
      }
    }
  }
}
