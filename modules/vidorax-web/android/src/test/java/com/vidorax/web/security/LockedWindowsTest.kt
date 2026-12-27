package com.vidorax.web.security

import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.os.Build
import android.view.WindowManager
import android.widget.EditText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class LockedWindowsTest {
  private lateinit var activity: Activity
  private lateinit var windows: LockedWindows

  @Before fun open() {
    activity = newActivity()
    windows = LockedWindows { activity }
  }

  private fun newActivity() = Robolectric.buildActivity(Activity::class.java).setup().get()

  /** A React Native Modal: a dialog it tells about. */
  private fun modal() = Dialog(activity).apply {
    setContentView(EditText(activity))
    show()
    windows.onExtraWindowCreate(window!!)
  }

  private fun alert(on: Activity = activity) = AlertDialog.Builder(on).setMessage("The page says").show()

  /** Seen, touched and typed in; or none of the three. */
  private fun visible(dialog: Dialog): Boolean {
    val look = dialog.window!!.decorView.layoutParams as WindowManager.LayoutParams
    val out = look.flags and (WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
    assertEquals("all or nothing", look.alpha == 0f, out == WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
    if (look.alpha == 0f) assertEquals("doesn't darken the PIN screen", 0, look.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND)
    return look.alpha == 1f && out == 0
  }

  private fun dims(dialog: Dialog) = dialog.window!!.attributes.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND != 0

  @Test fun anOpenSheetIsHiddenWhileLockedAndBackAsItWas() {
    val sheet = modal()
    val field = (sheet.window!!.findViewById<android.view.ViewGroup>(android.R.id.content)).getChildAt(0) as EditText
    field.setText("half a sentence")
    windows.setLocked(true)
    assertEquals(false, visible(sheet))
    assertEquals("the PIN screen's own window stays", 1f, activity.window.attributes.alpha)
    windows.setLocked(false)
    assertTrue(visible(sheet))
    assertEquals("half a sentence", field.text.toString())
  }

  @Test fun aSheetThatOpensWhileLockedWaitsForThePin() {
    windows.setLocked(true)
    val sheet = modal()
    assertEquals(false, visible(sheet))
    windows.setLocked(false)
    assertTrue(visible(sheet))
    assertTrue("nothing is hidden while unlocked", visible(modal()))
  }

  @Test fun otherDialogsAreHiddenToo() {
    val open = alert()
    assertTrue(dims(open))
    windows.setLocked(true)
    assertEquals(false, visible(open))
    val late = alert()
    windows.onWindowFocusChange(false)
    assertEquals("a dialog takes the focus from the main window", false, visible(late))
    windows.setLocked(false)
    assertTrue(visible(open) && visible(late))
    assertTrue("as it was", dims(open))
    windows.onWindowFocusChange(false)
    assertTrue("left alone while unlocked", visible(late))
  }

  @Test fun aSeparateBrowserWindowKeepsItsDialogs() {
    val elsewhere = alert(newActivity())
    windows.setLocked(true)
    assertTrue(visible(elsewhere))
  }

  /** React Native closes a Modal only when its dialog says it is showing. */
  @Test fun aSheetCanCloseWhileLocked() {
    val sheet = modal()
    val alert = alert()
    windows.setLocked(true)
    assertTrue(sheet.isShowing)
    windows.onExtraWindowDestroy(sheet.window!!)
    sheet.dismiss()
    alert.dismiss()
    windows.onWindowFocusChange(true)
    windows.setLocked(false)
    assertEquals(false, sheet.isShowing || alert.isShowing)
    windows.setLocked(true)
    windows.setLocked(false)
    assertTrue("the next one is not touched by it", visible(modal()))
  }

  @Test fun noScreenIsHarmless() {
    val none = LockedWindows { null }
    none.setLocked(true)
    none.setLocked(false)
  }

  /** Before Android 10 the fingerprint prompt is a dialog of the app: only React Native's own windows are hidden. */
  @Test fun onOldAndroidOnlySheetsAreHidden() {
    ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", 28)
    val sheet = modal()
    val prompt = alert()
    windows.setLocked(true)
    assertEquals(false, visible(sheet))
    assertTrue(visible(prompt))
  }
}
