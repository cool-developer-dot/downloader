package com.vidorax.web.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.RemoteViews
import com.vidorax.web.R

/**
 * #30 — the home-screen "Scan QR" widget (1×1, resizable), light / dark and Urdu like the search widget. A tap starts
 * the app's launcher activity with a private action, handed to JS once ([takeScanTap]); JS opens the scanner after App
 * Lock. No periodic updates; nothing is read or shown but the label.
 */
internal object QrWidget {
  const val ACTION_SCAN = "com.vidorax.web.action.QR_WIDGET"
  private const val EXTRA_CONSUMED = "com.vidorax.web.extra.QR_WIDGET_CONSUMED"
  private const val REQUEST_CODE = 3001

  private fun pendingIntent(context: Context): PendingIntent {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val intent = Intent(ACTION_SCAN)
      .setPackage(context.packageName)
      .apply { launch?.component?.let { component = it } }
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return PendingIntent.getActivity(
      context,
      REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  fun render(context: Context, ids: IntArray) {
    val views = RemoteViews(context.packageName, R.layout.vidorax_qr_widget).apply {
      setOnClickPendingIntent(R.id.vidorax_qr_widget_button, pendingIntent(context))
    }
    val manager = AppWidgetManager.getInstance(context)
    for (id in ids) manager.updateAppWidget(id, views)
  }

  /** True once per intent that came from the widget (a JS reload doesn't open the scanner again). */
  fun takeScanTap(intent: Intent?): Boolean {
    if (intent == null || intent.action != ACTION_SCAN || intent.getBooleanExtra(EXTRA_CONSUMED, false)) return false
    intent.putExtra(EXTRA_CONSUMED, true)
    return true
  }

  /** Whether the launcher lets an app offer its widget (Android 8+). */
  fun canPin(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported

  /** Android's own "Add to home screen" dialog for this widget. */
  fun pin(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !canPin(context)) return false
    return AppWidgetManager.getInstance(context)
      .requestPinAppWidget(ComponentName(context, QrWidgetProvider::class.java), null, null)
  }
}

/** #30 — draws the widget when Android asks (placed, resized, after a reboot or an update). */
class QrWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    QrWidget.render(context.applicationContext, appWidgetIds)
  }
}
