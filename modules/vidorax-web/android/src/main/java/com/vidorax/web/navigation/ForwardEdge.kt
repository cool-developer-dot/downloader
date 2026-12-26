package com.vidorax.web.navigation

import android.graphics.Rect
import android.os.Build
import android.view.View
import java.util.WeakHashMap
import kotlin.math.roundToInt

/**
 * B6 #45: with gesture navigation both screen edges are Android's Back. While the page in front has a page to go
 * forward to, the browser asks for the middle of one edge for itself, so swiping in there goes forward. Android 10+
 * gives an app at most 200 dp of an edge; the rest of it stays Back.
 */
internal object ForwardEdge {
  private const val WIDTH_DP = 40
  private const val HEIGHT_DP = 200

  private class Reservation(private val left: Boolean) : View.OnLayoutChangeListener {
    override fun onLayoutChange(v: View, l: Int, t: Int, r: Int, b: Int, ol: Int, ot: Int, or: Int, ob: Int) {
      if (r - l != or - ol || b - t != ob - ot) set(v)
    }

    fun set(view: View) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
      val density = view.resources.displayMetrics.density
      val band = band(view.width, view.height, left, (WIDTH_DP * density).roundToInt(), (HEIGHT_DP * density).roundToInt())
      view.systemGestureExclusionRects = if (band == null) emptyList() else listOf(Rect(band[0], band[1], band[2], band[3]))
    }
  }

  private val reservations = WeakHashMap<View, Reservation>()

  /** Left, top, right, bottom of the reserved band in a view of this size; null while it has none. */
  fun band(width: Int, height: Int, left: Boolean, bandWidth: Int, bandHeight: Int): IntArray? {
    if (width <= 0 || height <= 0) return null
    val w = minOf(bandWidth, width)
    val h = minOf(bandHeight, height)
    val top = (height - h) / 2
    return if (left) intArrayOf(0, top, w, top + h) else intArrayOf(width - w, top, width, top + h)
  }

  /** [side] "left" or "right"; anything else gives the edge back. False when Android can't do it. Main thread. */
  fun reserve(view: View, side: String): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
    reservations.remove(view)?.let { view.removeOnLayoutChangeListener(it) }
    if (side != "left" && side != "right") {
      view.systemGestureExclusionRects = emptyList()
      return false
    }
    val reservation = Reservation(side == "left")
    reservations[view] = reservation
    view.addOnLayoutChangeListener(reservation)
    reservation.set(view)
    return true
  }
}
