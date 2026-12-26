package com.vidorax.web.navigation

import android.annotation.SuppressLint
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import kotlin.math.abs

/**
 * B6 #53 Scroll speed for the finger. Android has no setting for it, so a drag up or down reaches the page as a longer
 * or shorter one: the page follows it, and the fling after it (Chromium measures it on the same movement) is faster or
 * slower by the same share. Only while the user chose Slow or Fast; at Normal the view has no listener at all.
 *
 * Taps, long presses, sideways drags and two-finger zooming reach the page exactly where the finger is: nothing changes
 * before the finger has clearly moved up or down, and a second finger ends it.
 */
internal class ScrollSpeedTouch(private val factor: Float) : View.OnTouchListener {
  private var startX = 0f
  private var startY = 0f
  private var lastY = 0f
  private var shift = 0f
  private var undecided = false
  private var scrolling = false

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouch(view: View, event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        startX = event.x
        startY = event.y
        lastY = event.y
        shift = 0f
        undecided = true
        scrolling = false
        // Every movement by itself: several in one event would all be moved by the last one's distance.
        view.requestUnbufferedDispatch(event)
      }
      MotionEvent.ACTION_POINTER_DOWN -> {
        undecided = false
        scrolling = false
      }
      MotionEvent.ACTION_MOVE -> {
        if (undecided) decide(view, event)
        if (scrolling) shift += (event.y - lastY) * (factor - 1f)
        lastY = event.y
      }
    }
    if (shift == 0f) return false
    val moved = MotionEvent.obtain(event)
    moved.offsetLocation(0f, shift)
    return try {
      view.onTouchEvent(moved)
    } finally {
      moved.recycle()
    }
  }

  private fun decide(view: View, event: MotionEvent) {
    val dx = abs(event.x - startX)
    val dy = abs(event.y - startY)
    val slop = ViewConfiguration.get(view.context).scaledTouchSlop
    if (dx <= slop && dy <= slop) return
    undecided = false
    scrolling = dy > dx
  }

  companion object {
    const val MIN_FACTOR = 0.3f
    const val MAX_FACTOR = 3f

    /** Main thread. A factor of 1 (or anything unusable) is Android's own speed. */
    fun apply(view: View, factor: Float) {
      val usable = factor.isFinite() && factor != 1f
      view.setOnTouchListener(if (usable) ScrollSpeedTouch(factor.coerceIn(MIN_FACTOR, MAX_FACTOR)) else null)
    }
  }
}
