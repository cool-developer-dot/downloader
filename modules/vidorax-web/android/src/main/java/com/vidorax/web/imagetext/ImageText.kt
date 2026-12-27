package com.vidorax.web.imagetext

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.RectF
import com.caverock.androidsvg.SVG
import com.caverock.androidsvg.SVGParseException
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.vidorax.web.startpage.StartPageImages
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.tan

/**
 * #281 Copy text from image: reads the words in a picture on the phone (Google's text recogniser, its model is in the
 * app; Latin letters only). The picture is turned upright, made small enough for the memory, laid on white where it is
 * see-through, and a very long one (a full page capture) is read in pieces cut between two lines.
 * Answers { status, text }: `ok`, `empty` (no words found), `unreadable` (not a picture), `failed`.
 */
internal object ImageText {
  /** 12 MP of a 50 MP photo, 48 MB in memory: letters of a photographed page are still over 20 px high. */
  const val MAX_PIXELS = 16_000_000L
  /** One piece of a long picture; the recogniser makes a longer one smaller, and small print is lost. */
  const val PIECE_HEIGHT = 2_400
  /** A picture with a shorter side than this is made larger first: letters under about 16 px are read badly. */
  const val SMALL_SIDE = 480
  /** The recogniser refuses anything smaller. */
  const val SMALLEST_SIDE = 32
  const val MAX_TEXT = 100_000
  /** Lines with at most this many words, on average, are a column of a table and not of a text. */
  private const val CELL_WORDS = 2.5
  /** Lines with more words than this are an article: what stands next to it is not part of its rows. */
  private const val SENTENCE_WORDS = 7
  private const val SVG_SIDE = 1_600f
  /** A picture on a page: at most this much is fetched. */
  const val MAX_BYTES = 30L * 1024 * 1024
  private const val TIMEOUT_SECONDS = 30L

  /** Blocking: call off the main thread. `open` gives a fresh stream each call. */
  fun read(open: () -> InputStream?): Map<String, Any?> {
    val picture = try {
      decode(open)
    } catch (_: OutOfMemoryError) {
      null
    } ?: return result("unreadable")
    if (minOf(picture.width, picture.height) < SMALLEST_SIDE) {
      picture.recycle()
      return result("empty")
    }
    val recognizer = try {
      TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    } catch (_: RuntimeException) {
      picture.recycle()
      return result("failed")
    }
    return try {
      val text = readAll(picture) { piece ->
        val found = Tasks.await(recognizer.process(InputImage.fromBitmap(piece, 0)), TIMEOUT_SECONDS, TimeUnit.SECONDS)
        inRows(found.textBlocks.map { block -> block.lines.mapNotNull(::lineOf) })
      }
      if (text.isEmpty()) result("empty") else result("ok", text)
    } catch (_: Exception) {
      result("failed")
    } catch (_: OutOfMemoryError) {
      result("failed")
    } finally {
      recognizer.close()
      picture.recycle()
    }
  }

  fun result(status: String, text: String? = null): Map<String, Any?> = mapOf("status" to status, "text" to text?.take(MAX_TEXT))

  /**
   * The picture's words, piece by piece. White or light words on a see-through picture vanish on white, so when nothing
   * is found there it is read once more on black.
   */
  fun readAll(picture: Bitmap, recognize: (Bitmap) -> String): String {
    val first = readOn(picture, Color.WHITE, recognize)
    return if (first.isNotEmpty() || !picture.hasAlpha()) first else readOn(picture, Color.BLACK, recognize)
  }

  private fun readOn(picture: Bitmap, background: Int, recognize: (Bitmap) -> String): String {
    val whole = if (picture.hasAlpha()) flatten(picture, background) else picture
    try {
      return cuts(whole).zipWithNext().map { (top, bottom) ->
        val piece = if (top == 0 && bottom == whole.height) whole else Bitmap.createBitmap(whole, 0, top, whole.width, bottom - top)
        try {
          recognize(piece).trim()
        } finally {
          if (piece !== whole) piece.recycle()
        }
      }.filter { it.isNotEmpty() }.joinToString("\n")
    } finally {
      if (whole !== picture) whole.recycle()
    }
  }

  /** A line of words as the recogniser found it: where it is, and how it leans (degrees, clockwise). */
  data class Line(val text: String, val left: Int, val right: Int, val middle: Float, val height: Int, val angle: Float = 0f)

  private fun lineOf(line: Text.Line): Line? {
    val box = line.boundingBox ?: return null
    return Line(line.text, box.left, box.right, box.exactCenterY(), box.height(), line.angle)
  }

  /**
   * The words in the order they are read. The recogniser may give the prices of a receipt after all its items, and lines
   * of one column out of turn. So a short piece goes back to the row it stands in, and each line above the lower ones of
   * its own column. Columns of sentences stay one after the other. Ornaments it took for dots and dashes are left out.
   */
  fun inRows(found: List<List<Line>>): String {
    val blocks = found.map { block -> block.filter { hasWords(it.text) } }
    val all = blocks.flatten()
    val rowMates = HashMap<Line, MutableList<Line>>()
    val placed = HashSet<Line>()
    // The lines of its block above and below it, itself among them.
    val paragraphs = blocks.flatMap { block -> block.map { line -> line to block.filter { sameColumn(it, line) } } }.toMap()
    for ((cell, paragraph) in paragraphs) {
      if (wordsPerLine(paragraph) > CELL_WORDS) continue
      val before = all.filter { it.left < cell.left && it.right <= cell.left + cell.height / 2 && sameRow(it, cell) }.maxByOrNull { it.right } ?: continue
      val beside = paragraphs.getValue(before)
      if (beside.size >= 3 && wordsPerLine(beside) > SENTENCE_WORDS) continue
      rowMates.getOrPut(before) { mutableListOf() } += cell
      placed += cell
    }
    val ordered = mutableListOf<Line>()
    for (line in all) {
      if (line in placed) continue
      val lower = ordered.indexOfFirst { sameColumn(it, line) && it.middle > line.middle }
      ordered.add(if (lower < 0) ordered.size else lower, line)
    }
    fun row(line: Line): String =
      (listOf(line.text) + rowMates[line].orEmpty().sortedBy { it.left }.map(::row)).joinToString("  ")
    return ordered.joinToString("\n", transform = ::row)
  }

  private fun hasWords(text: String): Boolean =
    text.any { it.isLetterOrDigit() || it.category == CharCategory.CURRENCY_SYMBOL || it.category == CharCategory.MATH_SYMBOL }

  private fun wordsPerLine(lines: List<Line>): Double = lines.sumOf { it.text.trim().split(' ').size }.toDouble() / lines.size

  /** Whether one line is above the other: at least half of the narrower one. */
  private fun sameColumn(a: Line, b: Line): Boolean =
    (minOf(a.right, b.right) - maxOf(a.left, b.left)) * 2 >= minOf(a.right - a.left, b.right - b.left)

  /** Whether `cell` stands where the line before it would go on, also in a photo that was not held straight. */
  private fun sameRow(before: Line, cell: Line): Boolean {
    val across = (cell.left + cell.right - before.left - before.right) / 2f
    val expected = before.middle + across * tan(Math.toRadians(before.angle.toDouble())).toFloat()
    return abs(expected - cell.middle) < cell.height / 2f
  }

  fun flatten(picture: Bitmap, background: Int): Bitmap {
    val flat = Bitmap.createBitmap(picture.width, picture.height, Bitmap.Config.ARGB_8888)
    Canvas(flat).apply { drawColor(background) }.drawBitmap(picture, 0f, 0f, null)
    flat.setHasAlpha(false)
    return flat
  }

  /**
   * Where a long picture is cut: 0, …, its height. Each piece ends on the plainest row of its last third, so a line of
   * words is not cut in two.
   */
  fun cuts(picture: Bitmap): List<Int> {
    val cuts = mutableListOf(0)
    val row = IntArray(picture.width)
    while (picture.height - cuts.last() > PIECE_HEIGHT * 4 / 3) {
      val end = cuts.last() + PIECE_HEIGHT
      var best = end
      var least = Int.MAX_VALUE
      var y = end
      while (y > end - PIECE_HEIGHT / 3 && least > 0) {
        picture.getPixels(row, 0, picture.width, 0, y, picture.width, 1)
        val changes = changesIn(row)
        if (changes < least) {
          least = changes
          best = y
        }
        y -= 2
      }
      cuts += best
    }
    cuts += picture.height
    return cuts
  }

  /** How often the brightness jumps from one pixel to the next: 0 between two lines, many in a line of words. */
  private fun changesIn(row: IntArray): Int {
    var changes = 0
    for (x in 1 until row.size) {
      val before = row[x - 1]
      val now = row[x]
      val jump = abs(Color.red(now) - Color.red(before)) + abs(Color.green(now) - Color.green(before)) +
        abs(Color.blue(now) - Color.blue(before))
      if (jump > 48) changes++
    }
    return changes
  }

  /** The step that leaves at most `MAX_PIXELS`; a long picture is read in pieces, but is in memory whole. */
  fun sampleSize(width: Int, height: Int): Int {
    var sample = 1
    while ((width.toLong() / sample) * (height.toLong() / sample) > MAX_PIXELS) sample *= 2
    return sample
  }

  /** A small picture is read twice (or up to four times) as large. */
  fun growBy(width: Int, height: Int): Int {
    val shorter = minOf(width, height)
    if (shorter <= 0) return 1
    var grow = 1
    while (grow < 4 && shorter * grow < SMALL_SIDE && width.toLong() * height * (grow * 2) * (grow * 2) <= MAX_PIXELS) grow *= 2
    return grow
  }

  fun decode(open: () -> InputStream?, readOrientation: (() -> InputStream?) -> Int = StartPageImages::exifOrientation): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    quietly(open) { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return drawSvg(open)
    val options = BitmapFactory.Options().apply { inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight) }
    val decoded = quietly(open) { BitmapFactory.decodeStream(it, null, options) } ?: return null
    val rotation = StartPageImages.rotationFor(readOrientation(open))
    val grow = growBy(decoded.width, decoded.height)
    if (rotation == 0 && grow == 1) return decoded
    val matrix = Matrix().apply {
      postRotate(rotation.toFloat())
      postScale(grow.toFloat(), grow.toFloat())
    }
    return Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true).also { if (it !== decoded) decoded.recycle() }
  }

  /** An SVG drawing (many logos on pages), drawn large: it has no pixels of its own. Null when it isn't one. */
  private fun drawSvg(open: () -> InputStream?): Bitmap? = try {
    quietly(open) { SVG.getFromInputStream(it) }?.let { svg ->
      val box = svg.documentViewBox ?: RectF(0f, 0f, svg.documentWidth, svg.documentHeight).also { svg.setDocumentViewBox(0f, 0f, it.right, it.bottom) }
      if (box.width() <= 0 || box.height() <= 0) return null
      val scale = SVG_SIDE / maxOf(box.width(), box.height())
      svg.setDocumentWidth("100%")
      svg.setDocumentHeight("100%")
      Bitmap.createBitmap(maxOf(1, (box.width() * scale).toInt()), maxOf(1, (box.height() * scale).toInt()), Bitmap.Config.ARGB_8888)
        .also { svg.renderToCanvas(Canvas(it)) }
    }
  } catch (_: SVGParseException) {
    null
  } catch (_: RuntimeException) {
    null
  }

  private fun <T> quietly(open: () -> InputStream?, read: (InputStream) -> T): T? = try {
    open()?.use(read)
  } catch (_: IOException) {
    null
  } catch (_: SecurityException) {
    null
  }

  /** What a browser tells a picture's own site about the page it is on: only the page's site, and never over plain http. */
  fun refererOf(pageUrl: String?): String? {
    val page = try {
      java.net.URI(pageUrl ?: return null)
    } catch (_: java.net.URISyntaxException) {
      return null
    }
    val host = page.host ?: return null
    if (!page.scheme.equals("https", ignoreCase = true)) return null
    return "https://$host${if (page.port > 0) ":${page.port}" else ""}/"
  }
}
