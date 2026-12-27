package com.vidorax.media.library

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.annotation.OptIn
import androidx.media3.common.OverlaySettings
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import com.vidorax.media.InvalidRequestException
import kotlin.math.ceil

/** Where the words stand; [x] and [y] as OpenGL has them (-1 left / bottom, 1 right / top). */
internal enum class WatermarkPlace(val wire: String, val x: Float, val y: Float) {
  TOP_LEFT("topLeft", -1f, 1f),
  TOP_RIGHT("topRight", 1f, 1f),
  CENTER("center", 0f, 0f),
  BOTTOM_LEFT("bottomLeft", -1f, -1f),
  BOTTOM_RIGHT("bottomRight", 1f, -1f),
}

/** How big, as a part of the video's short side: the words' height ([part]), a logo's longer side ([logoPart]). */
internal enum class WatermarkSize(val wire: String, val part: Float, val logoPart: Float) {
  SMALL("small", 0.035f, 0.14f),
  MEDIUM("medium", 0.055f, 0.22f),
  LARGE("large", 0.09f, 0.36f),
}

/** The user's words, or with [image] (a content:// or file:// uri) their logo. */
internal data class WatermarkSettings(val text: String, val place: WatermarkPlace, val size: WatermarkSize, val image: String? = null)

/**
 * #683 Watermark: the user's own words, or their logo, on every frame of a NEW copy. [MediaEditor] runs it like any other edit; the
 * video is re-encoded to H.264 (its picture changes), the sound goes as in an MP4 conversion. It is drawn once, at
 * the size of the video being written; words are white with a dark edge so that they show on any picture.
 */
@OptIn(UnstableApi::class)
internal object WatermarkPlan {
  const val MAX_TEXT = 60
  private const val EDGE = 0.94f
  private const val ALPHA = 0.8f
  private const val LOGO_PIXELS = 1_024

  /** The settings JavaScript sent, checked. Rejects with ERR_INVALID_REQUEST. */
  fun settings(text: String?, place: String?, size: String?, image: String? = null): WatermarkSettings {
    val words = text?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
    val logo = image?.trim()?.ifEmpty { null }
    if (words.isEmpty() && logo == null) throw InvalidRequestException("A watermark needs a text or a logo")
    if (logo != null && !Regex("^(content|file)://.+").matches(logo)) throw InvalidRequestException("The logo is not a file of the phone")
    if (words.codePointCount(0, words.length) > MAX_TEXT) throw InvalidRequestException("The watermark's text is too long")
    return WatermarkSettings(
      words,
      WatermarkPlace.values().firstOrNull { it.wire == place } ?: throw InvalidRequestException("Unknown watermark place"),
      WatermarkSize.values().firstOrNull { it.wire == size } ?: throw InvalidRequestException("Unknown watermark size"),
      logo,
    )
  }

  /** Letters this high (pixels) in a video of [width] × [height]. */
  fun textPixels(size: WatermarkSize, width: Int, height: Int): Float = (minOf(width, height) * size.part).coerceAtLeast(10f)

  /** A logo of [width] × [height] in a video whose short side is [shortSide]: its size there, its shape kept. */
  fun logoSize(size: WatermarkSize, width: Int, height: Int, shortSide: Int): Pair<Int, Int> {
    val scale = shortSide * size.logoPart / maxOf(width, height)
    return (width * scale).toInt().coerceAtLeast(1) to (height * scale).toInt().coerceAtLeast(1)
  }

  /** Reads the logo now, so a picture that can't be read stops the edit before it starts. */
  fun effects(context: Context, settings: WatermarkSettings): Effects {
    val logo = settings.image?.let { readLogo(context, Uri.parse(it)) }
    return Effects(emptyList(), listOf(OverlayEffect(listOf(MarkOverlay(settings, logo)))))
  }

  private fun readLogo(context: Context, uri: Uri): Bitmap = try {
    val resolver = context.contentResolver
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val longest = maxOf(info.size.width, info.size.height)
        if (longest > LOGO_PIXELS) {
          val scale = LOGO_PIXELS.toFloat() / longest
          decoder.setTargetSize((info.size.width * scale).toInt().coerceAtLeast(1), (info.size.height * scale).toInt().coerceAtLeast(1))
        }
      }
    } else {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
      val options = BitmapFactory.Options()
      while (maxOf(bounds.outWidth, bounds.outHeight) / options.inSampleSize.coerceAtLeast(1) > LOGO_PIXELS) options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
      checkNotNull(resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) })
    }
  } catch (e: Exception) {
    throw EditRefusedException("The logo cannot be read")
  }

  /** An HDR video is written as a normal one: the words have no HDR brightness of their own. */
  fun composition(item: EditedMediaItem): Composition =
    Composition.Builder(EditedMediaItemSequence.Builder(item).build())
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()

  private class MarkOverlay(private val settings: WatermarkSettings, private val logo: Bitmap?) : BitmapOverlay() {
    private var mark: Bitmap? = null
    private val placed = StaticOverlaySettings.Builder()
      .setBackgroundFrameAnchor(settings.place.x * EDGE, settings.place.y * EDGE)
      .setOverlayFrameAnchor(settings.place.x, settings.place.y)
      .setAlphaScale(if (logo == null) ALPHA else 1f)
      .build()

    override fun configure(videoSize: Size) {
      super.configure(videoSize)
      mark = if (logo == null) {
        draw(settings, videoSize.width, videoSize.height)
      } else {
        val (width, height) = logoSize(settings.size, logo.width, logo.height, minOf(videoSize.width, videoSize.height))
        Bitmap.createScaledBitmap(logo, width, height, true)
      }
    }

    override fun getBitmap(presentationTimeUs: Long): Bitmap = checkNotNull(mark) { "Not configured" }

    override fun getOverlaySettings(presentationTimeUs: Long): OverlaySettings = placed
  }

  private fun draw(settings: WatermarkSettings, width: Int, height: Int): Bitmap {
    val pixels = textPixels(settings.size, width, height)
    val paint = TextPaint(TextPaint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      textSize = pixels
      typeface = Typeface.DEFAULT_BOLD
      setShadowLayer(pixels * 0.12f, 0f, pixels * 0.04f, Color.argb(200, 0, 0, 0))
    }
    val room = (width * 0.88f).toInt().coerceAtLeast(1)
    val needed = ceil(Layout.getDesiredWidth(settings.text, paint)).toInt().coerceIn(1, room)
    val alignment = when (settings.place.x) {
      0f -> Layout.Alignment.ALIGN_CENTER
      else -> Layout.Alignment.ALIGN_NORMAL
    }
    val layout = StaticLayout.Builder.obtain(settings.text, 0, settings.text.length, paint, needed).setAlignment(alignment).build()
    val margin = ceil(pixels * 0.2f).toInt()
    val bitmap = Bitmap.createBitmap(layout.width + 2 * margin, layout.height + 2 * margin, Bitmap.Config.ARGB_8888)
    Canvas(bitmap).apply {
      translate(margin.toFloat(), margin.toFloat())
      layout.draw(this)
    }
    return bitmap
  }
}
