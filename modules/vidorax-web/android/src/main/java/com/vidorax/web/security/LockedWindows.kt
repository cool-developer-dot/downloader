package com.vidorax.web.security

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.annotation.MainThread
import com.facebook.react.bridge.WindowFocusChangeListener
import com.facebook.react.interfaces.ExtraWindowEventListener

/**
 * App Lock draws the PIN screen in the app's main window, but every sheet, menu and dialog is a window of its own in
 * front of that one, so its content stayed readable without the PIN. While the app is locked those windows are see-through
 * and take no touches, keys or keyboard: nothing typed or chosen in them is lost, and they are back after the PIN. One that
 * opens while the app is locked waits like that too.
 *
 * They are not hidden as `Dialog.hide()` does it: React Native doesn't close a Modal whose dialog says it isn't showing, and
 * one that closes while the app is locked would come back as an empty window over the whole app.
 *
 * React Native tells about its Modals before they are drawn. Other dialogs (a page's own `alert()`, a list to choose from)
 * are looked up when the app is locked and whenever the main window loses or gets the focus. That lookup needs Android 10;
 * before it, Android's fingerprint prompt is a dialog of the app itself and must stay.
 */
internal class LockedWindows(private val activity: () -> Activity?) : ExtraWindowEventListener, WindowFocusChangeListener {
  private val modals = ArrayList<Window>()
  private val hidden = ArrayList<Hidden>()
  private var locked = false

  /** A window's root view, and how it was. */
  private class Hidden(val view: View, val alpha: Float, val flags: Int)

  @MainThread
  fun setLocked(value: Boolean) {
    if (locked == value) return
    locked = value
    if (value) return hideAll()
    hidden.forEach { change(it.view, it.alpha, it.flags) }
    hidden.clear()
  }

  override fun onExtraWindowCreate(window: Window) {
    modals += window
    if (locked) hide(window.decorView)
  }

  override fun onExtraWindowDestroy(window: Window) {
    modals -= window
    hidden.removeAll { it.view === window.decorView }
  }

  override fun onWindowFocusChange(hasFocus: Boolean) {
    if (locked) hideAll()
  }

  private fun hideAll() {
    modals.forEach { hide(it.decorView) }
    dialogs().forEach(::hide)
  }

  private fun hide(view: View) {
    val window = windowOf(view) ?: return
    if (hidden.any { it.view === view }) return
    hidden += Hidden(view, window.alpha, window.flags and FLAGS)
    change(view, 0f, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
  }

  private fun change(view: View, alpha: Float, flags: Int) {
    val window = windowOf(view) ?: return
    if (view.parent == null) return // Closed meanwhile. (`isAttachedToWindow` is still false for one that just opened.)
    window.alpha = alpha
    window.flags = window.flags and FLAGS.inv() or flags
    view.context.getSystemService(WindowManager::class.java).updateViewLayout(view, window)
  }

  /** The dialogs of the app's main screen. A separate browser window is a screen of its own and keeps its dialogs. */
  private fun dialogs(): List<View> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return emptyList()
    val screen = activity()?.window?.decorView?.let(::windowOf)?.token ?: return emptyList()
    return WindowInspector.getGlobalWindowViews().filter { view ->
      windowOf(view).let { it?.type == WindowManager.LayoutParams.TYPE_APPLICATION && it.token == screen }
    }
  }

  private fun windowOf(view: View) = view.layoutParams as? WindowManager.LayoutParams

  private companion object {
    /** What is changed while locked; without `DIM_BEHIND` a see-through dialog would still darken the PIN screen. */
    const val FLAGS = WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
      WindowManager.LayoutParams.FLAG_DIM_BEHIND
  }
}
