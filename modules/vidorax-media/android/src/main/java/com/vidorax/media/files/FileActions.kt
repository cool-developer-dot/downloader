package com.vidorax.media.files

import android.app.Activity
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.vidorax.media.NoAppException
import com.vidorax.media.model.LibraryItem
import java.io.File

/**
 * Hands library files to other apps through [VidoraFileProvider]. Read access travels with the intent's ClipData, so
 * only the app the user picks can read the file, and only for that task. Call on the main thread.
 */
class FileActions(private val context: Context) {
  private val authority = "${context.packageName}.vidorax.files"

  /** Opens the system chooser to play [item] in another app. Rejects with ERR_NO_APP when no app can. */
  fun openWith(activity: Activity?, item: LibraryItem) {
    val uri = contentUri(item.file)
    val view = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, item.mimeType)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    view.clipData = ClipData.newRawUri(item.title, uri)
    if (view.resolveActivity(context.packageManager) == null) {
      throw NoAppException("No installed app opens ${item.mimeType}")
    }
    start(activity, Intent.createChooser(view, null))
  }

  /**
   * System chooser for a file another app opened in VidoraX ([uri] as it came, read access forwarded), without
   * VidoraX itself among the choices.
   */
  fun openIncomingWith(activity: Activity?, uri: Uri, mimeType: String?, title: String?) {
    val type = mimeType?.takeIf { it.contains('/') && !it.endsWith("/*") } ?: mimeType ?: "video/*"
    val view = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, type)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    view.clipData = ClipData.newRawUri(title, uri)
    val others = context.packageManager.queryIntentActivities(view, 0)
      .filter { it.activityInfo.packageName != context.packageName }
    if (others.isEmpty()) throw NoAppException("No other installed app opens $type")
    val chooser = Intent.createChooser(view, null)
    chooser.putExtra(
      Intent.EXTRA_EXCLUDE_COMPONENTS,
      arrayOf(ComponentName(context.packageName, "com.anonymous.vidorax.MainActivity")),
    )
    start(activity, chooser)
  }

  /**
   * System chooser to play an online stream ([url], http or https) in another player app, without VidoraX itself among
   * the choices — for a stream this phone cannot decode (an old FLV codec, Dolby Vision…). [headers] (Referer,
   * User-Agent, Origin; never cookies) go along in the `headers` extra players such as MX Player and VLC read.
   */
  fun openStreamWith(activity: Activity?, url: String, mimeType: String?, title: String?, headers: Map<String, String>) {
    val uri = Uri.parse(url)
    val scheme = uri.scheme?.lowercase()
    if (scheme != "http" && scheme != "https") throw IllegalArgumentException("Not a web address")
    val type = mimeType?.takeIf { it.contains('/') } ?: "video/*"
    val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type)
    title?.takeIf { it.isNotBlank() }?.let { view.putExtra("title", it) }
    if (headers.isNotEmpty()) view.putExtra("headers", headers.flatMap { listOf(it.key, it.value) }.toTypedArray())
    var others = context.packageManager.queryIntentActivities(view, 0).filter { it.activityInfo.packageName != context.packageName }
    if (others.isEmpty() && type != "video/*") {
      // No app claims the stream type (an MPD, a playlist): most players still open the address as a video.
      view.setDataAndType(uri, "video/*")
      others = context.packageManager.queryIntentActivities(view, 0).filter { it.activityInfo.packageName != context.packageName }
    }
    if (others.isEmpty()) throw NoAppException("No other installed app plays $type")
    val chooser = Intent.createChooser(view, null)
    chooser.putExtra(
      Intent.EXTRA_EXCLUDE_COMPONENTS,
      arrayOf(ComponentName(context.packageName, "com.anonymous.vidorax.MainActivity")),
    )
    start(activity, chooser)
  }

  /** Opens the share sheet with the files of [items] attached. [items] must not be empty. */
  fun share(activity: Activity?, items: List<LibraryItem>) {
    val uris = items.map { contentUri(it.file) }
    val send = if (uris.size == 1) {
      Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris.single())
    } else {
      Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
    }
    send.type = shareMimeType(items.map { it.mimeType })
    send.clipData = ClipData.newRawUri(null, uris.first()).apply {
      uris.drop(1).forEach { addItem(ClipData.Item(it)) }
    }
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    start(activity, Intent.createChooser(send, null))
  }

  /** A file made in VidoraX (`my-files/`, placement guide), handed to another app: opened, or shared with others. */
  fun handOver(activity: Activity?, paths: List<String>, mimeTypes: List<String>, share: Boolean) {
    val folder = File(context.filesDir, "my-files").canonicalPath + File.separator
    val files = paths.map { File(it.removePrefix("file://")).canonicalFile }
    if (files.isEmpty() || files.any { !it.path.startsWith(folder) || !it.isFile }) throw NoAppException("Not a file of VidoraX")
    val uris = files.map { contentUri(it) }
    val type = shareMimeType(mimeTypes)
    val intent = when {
      !share -> Intent(Intent.ACTION_VIEW).setDataAndType(uris.first(), type)
      uris.size == 1 -> Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uris.first())
      else -> Intent(Intent.ACTION_SEND_MULTIPLE).setType(type).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
    }
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    intent.clipData = ClipData.newRawUri(null, uris.first()).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
    if (!share && intent.resolveActivity(context.packageManager) == null) throw NoAppException("No installed app opens $type")
    start(activity, Intent.createChooser(intent, null))
  }

  private fun contentUri(file: File): Uri = FileProvider.getUriForFile(context, authority, file)

  private fun start(activity: Activity?, intent: Intent) {
    if (activity != null) {
      activity.startActivity(intent)
    } else {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }
}

// One MIME type for several files: the exact type when they all match, the family wildcard (e.g. video/*) when they
// share a family, otherwise any type.
internal fun shareMimeType(mimeTypes: List<String>): String {
  val distinct = mimeTypes.distinct()
  if (distinct.size == 1) return distinct.single()
  val families = distinct.map { it.substringBefore('/') }.distinct()
  return if (families.size == 1) "${families.single()}/*" else "*/*"
}
