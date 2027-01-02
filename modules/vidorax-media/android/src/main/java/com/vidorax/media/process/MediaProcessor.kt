package com.vidorax.media.process

import android.media.MediaCodecList
import android.media.MediaFormat
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import com.vidorax.media.model.Container
import com.vidorax.media.model.DownloadErrorCode
import com.vidorax.media.model.ProcessingStage
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/** A downloaded track file and how to read it. */
internal data class TrackFile(
  val file: File,
  val container: TrackContainer,
  /** See [RemuxSource.timeOffsetUs]. */
  val timeOffsetUs: Long = 0,
)

/** What a download produced before processing. */
internal sealed interface ProcessingInput {
  /** One file with everything in it (a progressive download, a muxed HLS/DASH stream). */
  data class Single(val track: TrackFile) : ProcessingInput

  /**
   * Video and audio downloaded separately (split files, HLS/DASH separate audio): always merged.
   *
   * [sameTimeline]: the two playlists of one live stream, recorded side by side. They are one stream's tracks by
   * construction and in sync by their timestamps, but each recording starts and stops at its own playlist's segment
   * edges, so their lengths differ by up to a segment: the sound outside the picture is dropped instead of the merge
   * being refused as two different videos' tracks.
   */
  data class Split(val video: TrackFile, val audio: TrackFile, val sameTimeline: Boolean = false) : ProcessingInput

  /**
   * "Audio only": the sound of [track] — a video with its sound, or a separate audio track — as an M4A.
   * [brokenTimeline]: a stream cut by discontinuities, whose parts each have their own clock.
   */
  data class Sound(val track: TrackFile, val brokenTimeline: Boolean = false) : ProcessingInput
}

internal enum class ProcessingOperation { KEEP, REMUX, MERGE, TRANSCODE }

internal sealed interface ProcessingResult {
  /**
   * The finished file. For [ProcessingOperation.KEEP] it is the input file itself (byte for byte, nothing was
   * written) and [container] is only a hint — the caller keeps the container it classified; otherwise a new file in
   * the work folder.
   */
  data class Done(val file: File, val container: Container, val operation: ProcessingOperation, val note: String? = null) :
    ProcessingResult

  data class Failed(val code: DownloadErrorCode, val message: String) : ProcessingResult
}

/** Whether this device can decode a sample type; transcoding needs it. Best effort: unknown answers "yes". */
internal fun interface CodecSupport {
  fun canDecode(mimeType: String): Boolean

  companion object {
    val ASSUME_ALL = CodecSupport { true }
  }
}

internal object AndroidCodecSupport : CodecSupport {
  private val list by lazy { runCatching { MediaCodecList(MediaCodecList.REGULAR_CODECS) }.getOrNull() }

  override fun canDecode(mimeType: String): Boolean {
    // MP2 has no platform decoder anywhere; VidoraX decodes it itself (MpegAudioDecoder, via RoutingTranscoder).
    if (mimeType.equals(MpegAudioDecoder.MIME_TYPE, ignoreCase = true)) return true
    val codecs = list ?: return true
    return codecs.codecInfos.any { info -> !info.isEncoder && info.supportedTypes.any { it.equals(mimeType, ignoreCase = true) } }
  }
}

/**
 * Turns what the transfers downloaded into the one playable file the library keeps:
 *
 * - **Keep** a file that already is one: progressive MP4/MOV/M4V (not fragmented), WebM/MKV, 3GP — the original
 *   bytes, untouched. A container Media3 cannot read at all (ASF/WMV) is kept as downloaded: there is nothing to
 *   convert it with, and it opens in apps that can play it.
 * - **Remux** (no re-encoding) a file whose container plays or seeks poorly: MPEG-TS (HLS), fragmented MP4 (HLS fMP4,
 *   standalone fMP4), AVI, FLV → MP4. An MPEG program stream (F4) always becomes an MP4 too — its MPEG-1/2 video and
 *   MP2/AC-3 sound are converted, being nothing an MP4 can carry.
 * - **Merge** a separately downloaded video and audio track into one MP4 (or WebM for VP8/VP9 + Opus/Vorbis), keeping
 *   their timelines — the tracks are checked to be one video's (lengths agree) before a byte is written.
 * - **Transcode** only a track the output cannot carry (MP3/AC-3 audio in MP4, MPEG-2 video…) to AAC / H.264 with the
 *   platform codecs; everything else is copied.
 *
 * - **Sound** ("Audio only"): the audio track alone as an M4A — AAC copied as it is, anything else converted to AAC so
 *   it plays everywhere (copied when this device has no decoder for it but an MP4 can carry it).
 *
 * Every produced file is re-read and checked (a video track, the audio track when one went in, the expected length)
 * before it is reported as done. Failures carry the code the download fails with.
 */
@OptIn(UnstableApi::class)
internal class MediaProcessor(
  private val remuxer: Remuxer = Remuxer(),
  private val transcoder: Transcoder = Transcoder.UNAVAILABLE,
  private val codecs: CodecSupport = CodecSupport.ASSUME_ALL,
) {
  suspend fun process(
    input: ProcessingInput,
    workDir: File,
    onProgress: (ProcessingStage, Double?) -> Unit = { _, _ -> },
  ): ProcessingResult = withContext(Dispatchers.IO) {
    try {
      when (input) {
        is ProcessingInput.Single -> single(input.track, workDir, onProgress)
        is ProcessingInput.Split -> split(input.video, input.audio, workDir, onProgress, input.sameTimeline)
        is ProcessingInput.Sound -> sound(input.track, input.brokenTimeline, workDir, onProgress)
      }
    } catch (e: ProcessingException) {
      ProcessingResult.Failed(e.code, e.message ?: "processing failed")
    }
  }

  // --- one file ---

  private suspend fun single(track: TrackFile, workDir: File, onProgress: (ProcessingStage, Double?) -> Unit): ProcessingResult {
    if (track.container == TrackContainer.MPEG_PS && Mpeg1SystemStream.isMpeg1(track.file)) return mpeg1System(track, workDir, onProgress)
    val info = MediaFiles.read(track.file, track.container)
      ?: return keep(track, "container not readable by Media3; kept as downloaded")
    if (info.encrypted) return ProcessingResult.Failed(DownloadErrorCode.DRM_PROTECTED, "This video is protected")
    // An AVI whose video codec Media3 cannot name (DivX 3) still has its picture: keep it as downloaded for "Open
    // with", as a WMV is kept.
    if (info.video == null && track.container == TrackContainer.AVI && AviHeader.declaresVideoStream(track.file)) {
      return keep(track, "video codec not readable by Media3; kept as downloaded")
    }
    // Likewise a ProRes or Motion JPEG movie: its header lists a video track Media3 has no name for.
    if (info.video == null && track.container in ISO_CONTAINERS && IsoHeader.declaresVideoTrack(track.file)) {
      return keep(track, "video codec not readable by Media3; kept as downloaded")
    }
    val video = info.video ?: return ProcessingResult.Failed(DownloadErrorCode.VIDEO_TRACK_MISSING, "This file has no video")
    val audio = info.audio

    val needsContainer = when (track.container) {
      TrackContainer.MP4 -> info.fragmented
      TrackContainer.TS, TrackContainer.AVI, TrackContainer.FLV, TrackContainer.MPEG_PS, TrackContainer.PACKED_AUDIO -> true
      TrackContainer.WEBM, TrackContainer.MKV, TrackContainer.THREE_GP, TrackContainer.UNKNOWN -> false
    }
    if (!needsContainer) return keep(track, null)

    val output = File(workDir, PROCESSED_MP4)
    val videoFits = mp4Carries(video)
    val audioFits = audio == null || audio.mimeType in Remuxer.MP4_AUDIO
    if (videoFits && audioFits) {
      onProgress(ProcessingStage.REMUXING, 0.0)
      val outcome = remux(listOf(RemuxSource(track.file, track.container, timeOffsetUs = track.timeOffsetUs)), output, OutputContainer.MP4) {
        onProgress(ProcessingStage.REMUXING, it)
      }
      return verified(outcome.output, expectAudio = audio != null, expectedDurationUs = info.durationUs, operation = ProcessingOperation.REMUX, onProgress)
    }
    // A track an MP4 cannot hold: convert only that one, when this device can decode it; the other is copied.
    val transcodeVideo = !videoFits
    val transcodeAudio = !audioFits
    if ((transcodeVideo && !codecs.canDecode(video.mimeType)) || (transcodeAudio && audio != null && !codecs.canDecode(audio.mimeType))) {
      return keep(track, "no decoder for ${if (transcodeVideo) video.mimeType else audio?.mimeType}; kept as downloaded")
    }
    val merged = transcodeAndMerge(
      video = track,
      audio = if (audio != null) track else null,
      transcodeVideo = transcodeVideo,
      transcodeAudio = transcodeAudio,
      workDir = workDir,
      onProgress = onProgress,
    )
    return verified(merged.output, expectAudio = audio != null, expectedDurationUs = info.durationUs, operation = ProcessingOperation.TRANSCODE, onProgress)
  }

  /**
   * An MPEG-1 system stream (F4): Media3 reads program streams only in MPEG-2 packaging, so its packets are first
   * re-packaged ([Mpeg1SystemStream], payload untouched) and that copy is converted. When the copy would only be kept
   * (no decoder for a track), the original download is what is kept.
   */
  private suspend fun mpeg1System(track: TrackFile, workDir: File, onProgress: (ProcessingStage, Double?) -> Unit): ProcessingResult {
    val rewrapped = File(workDir, REWRAPPED_PS)
    val context = currentCoroutineContext()
    onProgress(ProcessingStage.REMUXING, null)
    Mpeg1SystemStream.rewrap(track.file, rewrapped) { context.ensureActive() }
    return try {
      when (val result = single(track.copy(file = rewrapped), workDir, onProgress)) {
        is ProcessingResult.Done -> if (result.operation == ProcessingOperation.KEEP) keep(track, result.note) else result
        is ProcessingResult.Failed -> result
      }
    } finally {
      rewrapped.delete()
    }
  }

  /**
   * Re-encodes only the tracks that need it — each into its own single-track file — and merges them losslessly with
   * the tracks that are copied as they are. A re-encoded track keeps its place on the source's timeline (the
   * transcoder starts its output at zero), so audio and video stay in sync.
   */
  private suspend fun transcodeAndMerge(
    video: TrackFile,
    audio: TrackFile?,
    transcodeVideo: Boolean,
    transcodeAudio: Boolean,
    workDir: File,
    onProgress: (ProcessingStage, Double?) -> Unit,
  ): RemuxOutcome {
    val parts = (if (transcodeVideo) 1 else 0) + (if (transcodeAudio && audio != null) 1 else 0)
    var done = 0
    suspend fun convert(source: TrackFile, kind: TrackKind): RemuxSource {
      onProgress(ProcessingStage.TRANSCODING, done.toDouble() / parts)
      val out = File(workDir, if (kind == TrackKind.VIDEO) TRANSCODED_VIDEO else TRANSCODED_AUDIO)
      transcoder.transcode(TranscodeRequest(source.file, kind), out) { onProgress(ProcessingStage.TRANSCODING, (done + it) / parts) }
      done += 1
      // The converted file starts at zero: it goes back where the source track started (edit-list delay included).
      val start = (firstSampleTimeUs(source, kind) ?: 0L) + (FragmentEdits.correctionsUs(source.file, source.container)[kind] ?: 0L)
      return RemuxSource(
        out,
        TrackContainer.MP4,
        takeVideo = kind == TrackKind.VIDEO,
        takeAudio = kind == TrackKind.AUDIO,
        timeOffsetUs = start + source.timeOffsetUs,
      )
    }
    val videoSource = if (transcodeVideo) {
      convert(video, TrackKind.VIDEO)
    } else {
      RemuxSource(video.file, video.container, takeVideo = true, takeAudio = false, timeOffsetUs = video.timeOffsetUs)
    }
    val audioSource = audio?.let {
      if (transcodeAudio) {
        convert(it, TrackKind.AUDIO)
      } else {
        RemuxSource(it.file, it.container, takeVideo = false, takeAudio = true, timeOffsetUs = it.timeOffsetUs)
      }
    }
    onProgress(ProcessingStage.MERGING, 0.0)
    return remux(listOfNotNull(videoSource, audioSource), File(workDir, PROCESSED_MP4), OutputContainer.MP4) {
      onProgress(ProcessingStage.MERGING, it)
    }
  }

  /** Where [kind]'s first sample sits on [source]'s own timeline (the earliest of its first samples). */
  private fun firstSampleTimeUs(source: TrackFile, kind: TrackKind): Long? {
    val extractor = try {
      MediaFiles.open(source.file, source.container)
    } catch (e: Exception) {
      return null
    }
    return try {
      val index = (0 until extractor.trackCount).firstOrNull { MediaFiles.track(it, extractor.getTrackFormat(it))?.kind == kind }
        ?: return null
      extractor.selectTrack(index)
      var first: Long? = null
      var n = 0
      while (extractor.sampleTrackIndex >= 0 && n++ < 48) {
        first = first?.let { minOf(it, extractor.sampleTime) } ?: extractor.sampleTime
        extractor.advance()
      }
      first
    } catch (e: Exception) {
      null
    } finally {
      extractor.release()
    }
  }

  /**
   * An MP4 can carry this video track as it is. VP9 needs its codec configuration (`vpcC`), which a track read from
   * WebM does not have: such a track is not copied into an MP4.
   */
  private fun mp4Carries(track: MediaTrack): Boolean =
    track.mimeType in Remuxer.MP4_VIDEO && (track.mimeType != "video/x-vnd.on2.vp9" || track.format.initializationData.isNotEmpty())

  private fun keep(track: TrackFile, note: String?): ProcessingResult =
    ProcessingResult.Done(track.file, keptContainer(track.container), ProcessingOperation.KEEP, note)

  // --- separate video + audio ---

  private suspend fun split(
    videoFile: TrackFile,
    audioFile: TrackFile,
    workDir: File,
    onProgress: (ProcessingStage, Double?) -> Unit,
    sameTimeline: Boolean = false,
  ): ProcessingResult {
    val videoInfo = MediaFiles.read(videoFile.file, videoFile.container)
      ?: return ProcessingResult.Failed(DownloadErrorCode.INVALID_MEDIA, "The downloaded video track cannot be read")
    val audioInfo = MediaFiles.read(audioFile.file, audioFile.container)
      ?: return ProcessingResult.Failed(DownloadErrorCode.INVALID_MEDIA, "The downloaded audio track cannot be read")
    if (videoInfo.encrypted || audioInfo.encrypted) {
      return ProcessingResult.Failed(DownloadErrorCode.DRM_PROTECTED, "This video is protected")
    }
    val video = videoInfo.video
      ?: return ProcessingResult.Failed(DownloadErrorCode.VIDEO_TRACK_MISSING, "The video track has no picture")
    val audio = audioInfo.audio
      ?: return ProcessingResult.Failed(DownloadErrorCode.AUDIO_TRACK_MISSING, "The audio track has no sound")
    // Never merge the tracks of two different videos: their lengths must agree (a live recording's two playlists
    // are one stream's, cut at their own segment edges: the remux trims the sound to the picture instead).
    val vd = videoInfo.durationUs
    val ad = audioInfo.durationUs
    if (!sameTimeline && vd != null && ad != null && !lengthsAgree(vd, ad)) {
      return ProcessingResult.Failed(
        DownloadErrorCode.TRACK_MISMATCH,
        "The audio (${ad / 1000} ms) does not belong to this video (${vd / 1000} ms)",
      )
    }

    val sources = listOf(
      RemuxSource(videoFile.file, videoFile.container, takeVideo = true, takeAudio = false, timeOffsetUs = videoFile.timeOffsetUs),
      RemuxSource(audioFile.file, audioFile.container, takeVideo = false, takeAudio = true, timeOffsetUs = audioFile.timeOffsetUs),
    )
    // The picture decides how long the video is; a padded or trimmed audio track does not.
    val expected = vd ?: ad
    when {
      // VP8/VP9 with Opus/Vorbis stay WebM: that is what they were made for, and a VP9 track read from WebM has no
      // codec configuration record an MP4 could carry.
      video.mimeType in Remuxer.WEBM_VIDEO && audio.mimeType in Remuxer.WEBM_AUDIO -> {
        onProgress(ProcessingStage.MERGING, 0.0)
        val out = remux(sources, File(workDir, PROCESSED_WEBM), OutputContainer.WEBM, sameTimeline) { onProgress(ProcessingStage.MERGING, it) }
        return verified(out.output, expectAudio = true, expectedDurationUs = expected, operation = ProcessingOperation.MERGE, onProgress, out, sameTimeline)
      }
      mp4Carries(video) && audio.mimeType in Remuxer.MP4_AUDIO -> {
        onProgress(ProcessingStage.MERGING, 0.0)
        val out = remux(sources, File(workDir, PROCESSED_MP4), OutputContainer.MP4, sameTimeline) { onProgress(ProcessingStage.MERGING, it) }
        return verified(out.output, expectAudio = true, expectedDurationUs = expected, operation = ProcessingOperation.MERGE, onProgress, out, sameTimeline)
      }
    }
    val transcodeVideo = !mp4Carries(video)
    val transcodeAudio = audio.mimeType !in Remuxer.MP4_AUDIO
    if (transcodeVideo && !codecs.canDecode(video.mimeType)) {
      return ProcessingResult.Failed(DownloadErrorCode.TRANSCODE_FAILED, "This device cannot decode ${video.mimeType}")
    }
    if (transcodeAudio && !codecs.canDecode(audio.mimeType)) {
      return ProcessingResult.Failed(DownloadErrorCode.TRANSCODE_FAILED, "This device cannot decode ${audio.mimeType}")
    }
    val merged = transcodeAndMerge(videoFile, audioFile, transcodeVideo, transcodeAudio, workDir, onProgress)
    return verified(merged.output, expectAudio = true, expectedDurationUs = expected, operation = ProcessingOperation.TRANSCODE, onProgress, merged, sameTimeline)
  }

  // --- the sound alone ---

  /**
   * The sound of a transport stream cut by discontinuities: taken part by part ([TsParts]), then joined — copied when
   * every part has the same sound format, else converted into one. A part without sound (a silent ad) is left out.
   */
  private suspend fun soundOfParts(
    track: TrackFile,
    parts: List<Pair<Long, Long>>,
    workDir: File,
    onProgress: (ProcessingStage, Double?) -> Unit,
  ): ProcessingResult {
    val context = currentCoroutineContext()
    val cut = File(workDir, "sound-part.ts")
    val sounds = ArrayList<File>(parts.size)
    try {
      for ((index, range) in parts.withIndex()) {
        copyRange(track.file, range.first, range.second, cut) { context.ensureActive() }
        when (val result = sound(track.copy(file = cut), brokenTimeline = true, workDir, onProgress = { _, _ -> }, whole = true)) {
          is ProcessingResult.Done -> {
            val kept = File(workDir, "sound-part-$index.m4a")
            kept.delete()
            if (!result.file.renameTo(kept)) return ProcessingResult.Failed(DownloadErrorCode.MUX_FAILED, "A part of the sound could not be kept")
            sounds += kept
          }
          is ProcessingResult.Failed -> if (result.code != DownloadErrorCode.AUDIO_TRACK_MISSING) return result
        }
        onProgress(ProcessingStage.REMUXING, (index + 1.0) / parts.size)
      }
      if (sounds.isEmpty()) return ProcessingResult.Failed(DownloadErrorCode.AUDIO_TRACK_MISSING, "This video has no sound")
      val output = File(workDir, PROCESSED_SOUND)
      val copied = SoundJoiner.fits(sounds)
      if (copied) {
        SoundJoiner.join(sounds, output) { context.ensureActive() }
      } else {
        val converted = File(workDir, TRANSCODED_AUDIO)
        onProgress(ProcessingStage.TRANSCODING, 0.0)
        transcoder.transcode(TranscodeRequest(sounds.first(), TrackKind.AUDIO, next = sounds.drop(1)), converted) {
          onProgress(ProcessingStage.TRANSCODING, it)
        }
        SoundJoiner.join(listOf(converted), output) { context.ensureActive() }
        converted.delete()
      }
      return verifiedSound(output, if (copied) ProcessingOperation.REMUX else ProcessingOperation.TRANSCODE, onProgress)
    } finally {
      cut.delete()
      sounds.forEach { it.delete() }
    }
  }

  private fun copyRange(from: File, start: Long, end: Long, to: File, ensureActive: () -> Unit) {
    try {
      java.io.RandomAccessFile(from, "r").use { input ->
        input.seek(start)
        to.outputStream().use { out ->
          val bytes = ByteArray(256 * 1024)
          var left = end - start
          while (left > 0) {
            ensureActive()
            val n = input.read(bytes, 0, minOf(left, bytes.size.toLong()).toInt())
            if (n < 0) break
            out.write(bytes, 0, n)
            left -= n
          }
        }
      }
    } catch (e: java.io.IOException) {
      val full = e.message?.contains("ENOSPC") == true || e.message?.contains("No space left", ignoreCase = true) == true
      throw ProcessingException(if (full) DownloadErrorCode.NO_SPACE else DownloadErrorCode.MUX_FAILED, "A part of the video could not be read", e)
    }
  }

  /** [whole]: the file is one part already, not to be cut again. */
  private suspend fun sound(
    downloaded: TrackFile,
    brokenTimeline: Boolean,
    workDir: File,
    onProgress: (ProcessingStage, Double?) -> Unit,
    whole: Boolean = false,
  ): ProcessingResult {
    if (brokenTimeline && !whole && downloaded.container == TrackContainer.TS) {
      val context = currentCoroutineContext()
      val parts = TsParts.find(downloaded.file) { context.ensureActive() }
      if (parts.size > 1) return soundOfParts(downloaded, parts, workDir, onProgress)
    }
    if (downloaded.container == TrackContainer.MPEG_PS && Mpeg1SystemStream.isMpeg1(downloaded.file)) {
      val rewrapped = File(workDir, REWRAPPED_PS)
      val context = currentCoroutineContext()
      onProgress(ProcessingStage.REMUXING, null)
      Mpeg1SystemStream.rewrap(downloaded.file, rewrapped) { context.ensureActive() }
      return try {
        sound(downloaded.copy(file = rewrapped), brokenTimeline, workDir, onProgress)
      } finally {
        rewrapped.delete()
      }
    }
    // Packed audio is read as ADTS; one that is not (MP3) is recognised from its bytes.
    val track = if (MediaFiles.read(downloaded.file, downloaded.container) != null) downloaded else downloaded.copy(container = TrackContainer.UNKNOWN)
    val info = MediaFiles.read(track.file, track.container)
      ?: return ProcessingResult.Failed(DownloadErrorCode.UNSUPPORTED_FORMAT, "The sound of this video cannot be read")
    if (info.encrypted) return ProcessingResult.Failed(DownloadErrorCode.DRM_PROTECTED, "This video is protected")
    val audio = info.audio ?: return ProcessingResult.Failed(DownloadErrorCode.AUDIO_TRACK_MISSING, "This video has no sound")

    val output = File(workDir, PROCESSED_SOUND)
    val copied = audio.mimeType == AAC || (!codecs.canDecode(audio.mimeType) && audio.mimeType in Remuxer.MP4_AUDIO)
    if (!copied && !codecs.canDecode(audio.mimeType)) {
      return ProcessingResult.Failed(DownloadErrorCode.TRANSCODE_FAILED, "This device cannot decode ${audio.mimeType}")
    }
    val converted = File(workDir, TRANSCODED_AUDIO)
    val source = if (copied) {
      RemuxSource(track.file, track.container, takeVideo = false)
    } else {
      onProgress(ProcessingStage.TRANSCODING, 0.0)
      transcoder.transcode(TranscodeRequest(track.file, TrackKind.AUDIO), converted) { onProgress(ProcessingStage.TRANSCODING, it) }
      // Written again below: the converter leaves some 400 KB of free space at the front of its file.
      RemuxSource(converted, TrackContainer.MP4, takeVideo = false)
    }
    val context = currentCoroutineContext()
    onProgress(ProcessingStage.REMUXING, 0.0)
    remuxer.remux(
      listOf(source),
      output,
      OutputContainer.MP4,
      onProgress = { onProgress(ProcessingStage.REMUXING, it) },
      ensureActive = { context.ensureActive() },
      soundOnly = true,
      joinTimeline = brokenTimeline && copied,
    )
    converted.delete()
    return verifiedSound(output, if (copied) ProcessingOperation.REMUX else ProcessingOperation.TRANSCODE, onProgress)
  }

  private fun verifiedSound(output: File, operation: ProcessingOperation, onProgress: (ProcessingStage, Double?) -> Unit): ProcessingResult {
    onProgress(ProcessingStage.VERIFYING, null)
    val produced = MediaFiles.read(output, TrackContainer.MP4)
    if (produced == null || produced.audio == null || produced.video != null) {
      output.delete()
      return ProcessingResult.Failed(DownloadErrorCode.INVALID_MEDIA, "The audio file cannot be read back")
    }
    return ProcessingResult.Done(output, Container.M4A, operation)
  }

  // --- helpers ---

  private suspend fun remux(
    sources: List<RemuxSource>,
    output: File,
    container: OutputContainer,
    trimAudioToVideo: Boolean = false,
    onProgress: (Double) -> Unit,
  ): RemuxOutcome {
    val context = currentCoroutineContext()
    // Blocking, on this IO thread; cancellation is honoured between samples (never by interrupting file I/O).
    return remuxer.remux(sources, output, container, onProgress, ensureActive = { context.ensureActive() }, trimAudioToVideo = trimAudioToVideo)
  }

  /**
   * The produced file is only "done" when it reads back as what was meant: a video track, the audio when one went in,
   * about the length of its sources, and (merged) audio and video that start together.
   */
  private fun verified(
    output: File,
    expectAudio: Boolean,
    expectedDurationUs: Long?,
    operation: ProcessingOperation,
    onProgress: (ProcessingStage, Double?) -> Unit,
    remux: RemuxOutcome? = null,
    sameTimeline: Boolean = false,
  ): ProcessingResult {
    onProgress(ProcessingStage.VERIFYING, null)
    val container = if (output.name.endsWith(".webm")) TrackContainer.WEBM else TrackContainer.MP4
    val info = MediaFiles.read(output, container)
    if (info == null || !output.isFile || output.length() == 0L) {
      output.delete()
      return ProcessingResult.Failed(DownloadErrorCode.INVALID_MEDIA, "The processed file cannot be read back")
    }
    if (info.video == null) {
      output.delete()
      return ProcessingResult.Failed(DownloadErrorCode.VIDEO_TRACK_MISSING, "The processed file has no video")
    }
    if (expectAudio && info.audio == null) {
      output.delete()
      return ProcessingResult.Failed(DownloadErrorCode.AUDIO_TRACK_MISSING, "The processed file lost its audio")
    }
    val produced = info.durationUs
    if (remux?.audioSpanUs == null && expectedDurationUs != null && produced != null && !lengthsAgree(expectedDurationUs, produced)) {
      output.delete()
      return ProcessingResult.Failed(
        DownloadErrorCode.INVALID_MEDIA,
        "The processed file is ${produced / 1000} ms long, expected ${expectedDurationUs / 1000} ms",
      )
    }
    // Merged tracks start together and last as long as each other: otherwise they are not one video's (fragmented
    // sources often state no length up front, so this is decided from the samples that were actually written). A live
    // recording's two playlists start and stop at their own segment edges: one stream's tracks, kept in sync by their
    // timestamps, with the sound already trimmed to the picture.
    val audioSpan = remux?.audioSpanUs
    val videoSpan = remux?.videoSpanUs
    if (audioSpan != null && videoSpan != null && !sameTimeline) {
      if (abs(videoSpan.first - audioSpan.first) > MAX_START_SKEW_US) {
        output.delete()
        return ProcessingResult.Failed(DownloadErrorCode.TRACK_MISMATCH, "The audio and video do not start together")
      }
      val videoLength = videoSpan.last - videoSpan.first
      val audioLength = audioSpan.last - audioSpan.first
      if (!lengthsAgree(videoLength, audioLength)) {
        output.delete()
        return ProcessingResult.Failed(
          DownloadErrorCode.TRACK_MISMATCH,
          "The audio (${audioLength / 1000} ms) does not belong to this video (${videoLength / 1000} ms)",
        )
      }
    }
    return ProcessingResult.Done(output, if (container == TrackContainer.WEBM) Container.WEBM else Container.MP4, operation)
  }

  companion object {
    const val PROCESSED_MP4 = "processed.mp4"
    const val PROCESSED_WEBM = "processed.webm"
    const val PROCESSED_SOUND = "processed-sound.m4a"
    private const val AAC = "audio/mp4a-latm"
    const val TRANSCODED_VIDEO = "transcoded-video.mp4"
    const val TRANSCODED_AUDIO = "transcoded-audio.mp4"

    /** An MPEG-1 system stream re-packaged as an MPEG-2 program stream, while it is converted. */
    const val REWRAPPED_PS = "rewrapped-mpeg2.vob"

    /** Audio and video of one video end within this of each other (encoders pad audio; players trim). */
    private const val MIN_LENGTH_SLACK_US = 1_500_000L
    private const val LENGTH_SLACK_FRACTION = 0.05

    /** Merged tracks whose first samples are further apart than this were not cut from one timeline. */
    const val MAX_START_SKEW_US = 2_000_000L

    fun lengthsAgree(a: Long, b: Long): Boolean {
      val slack = maxOf(MIN_LENGTH_SLACK_US, (maxOf(a, b) * LENGTH_SLACK_FRACTION).toLong())
      return abs(a - b) <= slack
    }

    private val ISO_CONTAINERS = setOf(TrackContainer.MP4, TrackContainer.THREE_GP)

    /** The container a downloaded file is recorded as when it is kept. */
    fun keptContainer(container: TrackContainer): Container = when (container) {
      TrackContainer.MP4 -> Container.MP4
      TrackContainer.WEBM -> Container.WEBM
      TrackContainer.MKV -> Container.MKV
      TrackContainer.TS -> Container.TS
      TrackContainer.AVI -> Container.AVI
      TrackContainer.FLV -> Container.FLV
      TrackContainer.THREE_GP -> Container.THREE_GP
      TrackContainer.MPEG_PS -> Container.MPEG_PS
      TrackContainer.PACKED_AUDIO, TrackContainer.UNKNOWN -> Container.UNKNOWN
    }

    /** How the engine reads a file it downloaded as [container]. */
    fun trackContainer(container: Container): TrackContainer = when (container) {
      Container.MP4, Container.MOV -> TrackContainer.MP4
      Container.WEBM -> TrackContainer.WEBM
      Container.MKV -> TrackContainer.MKV
      Container.TS -> TrackContainer.TS
      Container.AVI -> TrackContainer.AVI
      Container.FLV -> TrackContainer.FLV
      Container.THREE_GP, Container.THREE_G2 -> TrackContainer.THREE_GP
      Container.MPEG_PS -> TrackContainer.MPEG_PS
      Container.WMV, Container.UNKNOWN -> TrackContainer.UNKNOWN
      Container.MP3, Container.M4A, Container.AAC, Container.OGG, Container.OPUS, Container.FLAC, Container.WAV -> TrackContainer.UNKNOWN
    }
  }
}
