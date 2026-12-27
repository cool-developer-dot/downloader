package com.vidorax.media.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import com.vidorax.media.R
import java.io.File
import kotlin.math.max

/** #660: what the music widget shows. [id] opens the song again when nothing plays. */
internal data class MusicWidgetSong(
  val id: String,
  val title: String,
  val artist: String?,
  val artPath: String?,
  val playing: Boolean = false,
  val hasNext: Boolean = false,
  val hasPrevious: Boolean = false,
)

/** A press on the widget, handled by the player that is running. */
internal enum class MusicWidgetPress(val action: String) {
  PLAY_PAUSE("com.vidorax.media.action.MUSIC_PLAY_PAUSE"),
  NEXT("com.vidorax.media.action.MUSIC_NEXT"),
  PREVIOUS("com.vidorax.media.action.MUSIC_PREVIOUS"),
}

/**
 * #660 Music widget. While a song is open in the player, the player module keeps [song] current and takes the presses
 * ([onPress]); with none open the widget keeps the last song's name, and pressing it opens that song in VidoraX.
 * JavaScript never sends it a song of the Private Folder, and takes a song out once it is deleted or made private.
 */
internal object MusicWidget {
  private const val PREFS = "vidorax_music_widget"
  private const val ART_PIXELS = 160
  private const val REQUEST_OPEN = 6600

  /** The running player's; null while no song is open in it. */
  @Volatile
  var onPress: ((MusicWidgetPress) -> Unit)? = null

  /** The song open in the player now. */
  @Volatile
  var current: MusicWidgetSong? = null
    private set

  /** The last song stays readable after a restart of the phone. */
  fun last(context: Context): MusicWidgetSong? {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val id = prefs.getString("id", null) ?: return null
    return MusicWidgetSong(id, prefs.getString("title", null) ?: return null, prefs.getString("artist", null), prefs.getString("art", null))
  }

  /** [song] null takes the last one out. */
  fun show(context: Context, song: MusicWidgetSong?) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().run {
      if (song == null) clear() else putString("id", song.id).putString("title", song.title).putString("artist", song.artist).putString("art", song.artPath)
      apply()
    }
    current = song.takeIf { onPress != null }
    render(context, song)
  }

  /** No song is open any more: the last one stays, paused. */
  fun idle(context: Context) {
    onPress = null
    current = null
    render(context, last(context))
  }

  fun render(context: Context, song: MusicWidgetSong?, ids: IntArray? = null) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    val placed = ids ?: manager.getAppWidgetIds(ComponentName(context, MusicWidgetProvider::class.java))
    if (placed.isNotEmpty()) manager.updateAppWidget(placed, views(context, song))
  }

  private fun views(context: Context, song: MusicWidgetSong?): RemoteViews {
    val live = onPress != null
    val open = openIntent(context, song?.id)
    return RemoteViews(context.packageName, R.layout.vidorax_widget_music).apply {
      setTextViewText(R.id.vidorax_music_title, song?.title ?: context.getString(R.string.vidorax_music_none))
      setTextViewText(R.id.vidorax_music_artist, song?.artist ?: if (song == null) context.getString(R.string.vidorax_music_open) else "")
      setViewVisibility(R.id.vidorax_music_artist, if (song != null && song.artist.isNullOrBlank()) View.GONE else View.VISIBLE)
      val art = song?.artPath?.let(::readArt)
      if (art != null) setImageViewBitmap(R.id.vidorax_music_art, art) else setImageViewResource(R.id.vidorax_music_art, R.drawable.vidorax_music_note)
      val playing = live && song?.playing == true
      setImageViewResource(R.id.vidorax_music_play, if (playing) R.drawable.vidorax_music_pause else R.drawable.vidorax_music_play)
      setContentDescription(R.id.vidorax_music_play, context.getString(if (playing) R.string.vidorax_music_pause else R.string.vidorax_music_play))
      setViewVisibility(R.id.vidorax_music_previous, if (live && song?.hasPrevious == true) View.VISIBLE else View.INVISIBLE)
      setViewVisibility(R.id.vidorax_music_next, if (live && song?.hasNext == true) View.VISIBLE else View.INVISIBLE)
      setOnClickPendingIntent(R.id.vidorax_music_root, open)
      setOnClickPendingIntent(R.id.vidorax_music_play, if (live) press(context, MusicWidgetPress.PLAY_PAUSE) else open)
      setOnClickPendingIntent(R.id.vidorax_music_previous, press(context, MusicWidgetPress.PREVIOUS))
      setOnClickPendingIntent(R.id.vidorax_music_next, press(context, MusicWidgetPress.NEXT))
    }
  }

  /** At most [ART_PIXELS] on its short side: a widget's pictures travel to the launcher in one small message. */
  private fun readArt(path: String): Bitmap? = runCatching {
    if (!File(path).isFile) return null
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, size)
    val read = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sampleSize(size.outWidth, size.outHeight, ART_PIXELS) }) ?: return null
    val side = minOf(read.width, read.height)
    val square = Bitmap.createBitmap(read, (read.width - side) / 2, (read.height - side) / 2, side, side)
    if (side <= ART_PIXELS) square else Bitmap.createScaledBitmap(square, ART_PIXELS, ART_PIXELS, true)
  }.getOrNull()

  /** The biggest power of two that keeps the short side at [wanted] or more. */
  fun sampleSize(width: Int, height: Int, wanted: Int): Int {
    var sample = 1
    while (minOf(width, height) / (sample * 2) >= wanted) sample *= 2
    return max(1, sample)
  }

  fun openIntent(context: Context, id: String?): PendingIntent {
    val link = if (id == null) "vidorax://" else "vidorax://player/${Uri.encode(id)}"
    return PendingIntent.getActivity(
      context,
      REQUEST_OPEN,
      Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun press(context: Context, press: MusicWidgetPress): PendingIntent = PendingIntent.getBroadcast(
    context,
    REQUEST_OPEN + 1 + press.ordinal,
    Intent(context, MusicWidgetProvider::class.java).setAction(press.action),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )
}

/** Android's side of [MusicWidget]: the first drawing (also after a reboot or an update) and the buttons. */
class MusicWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    MusicWidget.render(context, MusicWidget.current ?: MusicWidget.last(context), appWidgetIds)
  }

  override fun onReceive(context: Context, intent: Intent) {
    val press = MusicWidgetPress.values().firstOrNull { it.action == intent.action } ?: return super.onReceive(context, intent)
    val player = MusicWidget.onPress
    if (player != null) {
      player(press)
      return
    }
    // Android ended VidoraX since the widget was drawn: the song opens instead.
    MusicWidget.idle(context)
    runCatching { MusicWidget.openIntent(context, MusicWidget.last(context)?.id).send() }
  }
}
