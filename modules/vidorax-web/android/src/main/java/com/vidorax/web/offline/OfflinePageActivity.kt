package com.vidorax.web.offline

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import com.vidorax.web.R
import java.io.File

/**
 * B17 #178 — a saved page, read-only: its own WebView with **JavaScript off, network loads blocked, content access
 * off**, file access only so it can open this one archive (canonicalised, inside `offline-pages/`), and every link or
 * navigation refused. Not exported. It closes when the app leaves the screen, so coming back goes through App Lock in
 * the main activity. (The app's browser WebViews keep `webview-configuration.ts`'s rules: no file access.)
 */
class OfflinePageActivity : Activity() {
  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    setTheme(if (dark) android.R.style.Theme_Material_NoActionBar else android.R.style.Theme_Material_Light_NoActionBar)
    super.onCreate(savedInstanceState)
    val file = intent.getStringExtra(EXTRA_PATH)?.let { File(it) }
    if (file == null || !file.isFile || !OfflinePages.isInside(filesDir, file)) {
      closed()
      finish()
      return
    }
    title = intent.getStringExtra(EXTRA_TITLE)?.take(120)
    val view = WebView(this)
    view.settings.apply {
      javaScriptEnabled = false
      blockNetworkLoads = true
      allowContentAccess = false
      allowFileAccess = true
      @Suppress("DEPRECATION")
      allowFileAccessFromFileURLs = false
      @Suppress("DEPRECATION")
      allowUniversalAccessFromFileURLs = false
      builtInZoomControls = true
      displayZoomControls = false
    }
    view.webViewClient = ReadOnlyClient()
    setContentView(layout(view, dark))
    view.loadUrl(file.toURI().toString())
  }

  /**
   * The page under a bar of its own (back arrow, title). Android draws every window behind the status and navigation
   * bars now, and the system's title bar then covered the top of the page.
   */
  private fun layout(page: WebView, dark: Boolean): View {
    val surface = if (dark) Color.rgb(18, 18, 20) else Color.WHITE
    val ink = if (dark) Color.WHITE else Color.rgb(20, 20, 24)
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(surface)
    }
    val bar = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPaddingRelative(dp(4), 0, dp(16), 0)
    }
    val back = ImageButton(this).apply {
      setImageResource(R.drawable.vx_window_back)
      imageTintList = ColorStateList.valueOf(ink)
      contentDescription = getString(R.string.vidorax_offline_back)
      val ripple = TypedValue()
      theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true)
      setBackgroundResource(ripple.resourceId)
      setOnClickListener { finish() }
    }
    val name = TextView(this).apply {
      text = title
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
      setTextColor(ink)
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      textDirection = View.TEXT_DIRECTION_FIRST_STRONG
    }
    bar.addView(back, LinearLayout.LayoutParams(dp(48), dp(48)))
    bar.addView(name, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)))
    root.addView(page, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    window.setBackgroundDrawable(ColorDrawable(surface))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.setDecorFitsSystemWindows(false)
      root.setOnApplyWindowInsetsListener { view, insets ->
        val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
        WindowInsets.CONSUMED
      }
      val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      // The controller exists once the content is set.
      root.post { window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light) }
    }
    return root
  }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

  override fun onStop() {
    super.onStop()
    if (!isChangingConfigurations) {
      // Reported here, not when the app comes back: App Lock's "expected screen" ends as soon as the viewer goes.
      closed()
      finish()
    }
  }

  override fun onDestroy() {
    super.onDestroy()
    if (!isChangingConfigurations) closed()
  }

  private fun closed() = Companion.closed()

  /** Nothing navigates away from the archive (links, redirects, form posts). */
  private class ReadOnlyClient : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
  }

  companion object {
    /** Called once when the viewer stops or goes (openOfflinePage resolves). */
    @Volatile
    var onClosed: (() -> Unit)? = null

    fun closed() {
      val callback = onClosed
      onClosed = null
      callback?.invoke()
    }

    const val EXTRA_PATH = "com.vidorax.web.offline.PATH"
    const val EXTRA_TITLE = "com.vidorax.web.offline.TITLE"

    fun intent(context: Context, file: File, title: String): Intent =
      Intent(context, OfflinePageActivity::class.java).putExtra(EXTRA_PATH, file.path).putExtra(EXTRA_TITLE, title)
  }
}
