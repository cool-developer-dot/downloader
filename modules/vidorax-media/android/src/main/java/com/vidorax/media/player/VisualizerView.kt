package com.vidorax.media.player

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.Choreographer
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import expo.modules.video.player.VideoPlayer
import kotlin.math.max

/**
 * The guide's Visualizer: bars that move with the sound of an expo-video player. It draws itself at each screen frame
 * from the player's [SpectrumTap], so nothing passes through JavaScript. While paused the bars fall and drawing stops.
 */
@OptIn(UnstableApi::class)
class VisualizerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val levels = FloatArray(BANDS)
  private val shown = FloatArray(BANDS)
  private val real = FloatArray(SpectrumTap.SIZE)
  private val imaginary = FloatArray(SpectrumTap.SIZE)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private var tap: SpectrumTap? = null
  private var running = false

  private val frame = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      if (!running) return
      step()
      Choreographer.getInstance().postFrameCallback(this)
    }
  }

  init {
    setWillNotDraw(false)
  }

  fun setPlayer(player: VideoPlayer?) {
    val next = player?.audioProcessor()?.spectrum
    if (next === tap) return
    tap?.enabled = false
    tap = next
    if (isAttachedToWindow) next?.enabled = true
  }

  fun setBarColor(color: Int) {
    paint.color = color
    invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    tap?.enabled = true
    running = true
    Choreographer.getInstance().postFrameCallback(frame)
  }

  override fun onDetachedFromWindow() {
    running = false
    Choreographer.getInstance().removeFrameCallback(frame)
    tap?.enabled = false
    super.onDetachedFromWindow()
  }

  /** Set by JavaScript with the session's own state: a paused player leaves its last sound in the tap. */
  var playing = false

  private fun step() {
    val source = tap
    if (source != null && playing) source.read(BANDS, levels, real, imaginary) else levels.fill(0f)
    var moved = false
    for (i in 0 until BANDS) {
      // Up at once, down slowly: the way a level meter is easy to look at.
      val next = if (levels[i] > shown[i]) shown[i] + (levels[i] - shown[i]) * 0.6f else max(levels[i], shown[i] - FALL)
      if (next != shown[i]) {
        shown[i] = next
        moved = true
      }
    }
    if (moved) invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val slot = width.toFloat() / BANDS
    val bar = slot * 0.62f
    val radius = bar / 2
    for (i in 0 until BANDS) {
      val tall = max(bar, shown[i] * height)
      val left = slot * i + (slot - bar) / 2
      canvas.drawRoundRect(left, height - tall, left + bar, height.toFloat(), radius, radius, paint)
    }
  }

  companion object {
    const val BANDS = 32
    private const val FALL = 0.028f
  }
}
