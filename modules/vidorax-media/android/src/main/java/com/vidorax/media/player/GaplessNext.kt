package com.vidorax.media.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import expo.modules.video.player.VideoPlayer
import expo.modules.video.records.VideoSource

/**
 * #642 Gapless Playback: the song after this one, prepared inside the same ExoPlayer, so the sound goes on without a
 * pause (ExoPlayer also drops the silence encoders add to the ends of MP3 and AAC files).
 *
 * expo-video plays one item. Here a second one waits behind it; when the player reaches it, the finished item is taken
 * out and [onAdvance] tells JavaScript, whose session then goes on as the next song's (use-gapless.ts). Anything that
 * loads another source replaces the whole playlist, and the waiting song with it. Main thread only.
 */
@OptIn(UnstableApi::class)
internal class GaplessNext(private val owner: VideoPlayer, private val onAdvance: (String) -> Unit) : Player.Listener {
  private val player: ExoPlayer = owner.player
  private var waiting: String? = null
  private val handler = Handler(Looper.getMainLooper())

  init {
    player.addListener(this)
  }

  /** Puts [source] behind the song playing (null: takes the waiting one out). Returns whether it waits now. */
  fun set(context: Context, source: VideoSource?, mediaId: String?): Boolean {
    clearWaiting()
    if (source == null || mediaId == null || player.mediaItemCount != 1) return false
    val next = source.toMediaSource(context) ?: return false
    waiting = mediaId
    player.addMediaSource(1, next)
    return true
  }

  private fun clearWaiting() {
    waiting = null
    if (player.mediaItemCount > 1) {
      val current = player.currentMediaItemIndex
      if (current < player.mediaItemCount - 1) player.removeMediaItems(current + 1, player.mediaItemCount)
    }
  }

  override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
    val mediaId = waiting ?: return
    if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED || player.currentMediaItemIndex == 0) return
    waiting = null
    // After every listener of this change has run: taking an item out while they do would change what they read.
    handler.post {
      if (player.currentMediaItemIndex > 0) player.removeMediaItems(0, player.currentMediaItemIndex)
      // expo-video reads the length only when it starts to buffer, which this song never had to.
      if (player.duration != C.TIME_UNSET) owner.duration = player.duration / 1000f
      onAdvance(mediaId)
    }
  }

  override fun onTimelineChanged(timeline: Timeline, reason: Int) {
    // Another source replaced the playlist: nothing waits any more.
    if (waiting != null && player.mediaItemCount < 2) waiting = null
  }

  fun release() {
    waiting = null
    handler.removeCallbacksAndMessages(null)
    player.removeListener(this)
  }
}
