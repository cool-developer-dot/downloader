package com.vidorax.web.imagetext

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.media.ExifInterface
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

/** The recogniser itself runs on phones only; here is everything the picture goes through before and after it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ImageTextTest {
  private val upright: (() -> InputStream?) -> Int = { ExifInterface.ORIENTATION_NORMAL }

  private fun bitmap(width: Int, height: Int, color: Int) = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }

  private fun png(picture: Bitmap): ByteArray = ByteArrayOutputStream().also { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()

  @Test fun aCameraPhotoIsMadeSmallerAndAFullPageCaptureIsNot() {
    assertEquals(1, ImageText.sampleSize(4000, 3000))
    assertEquals(2, ImageText.sampleSize(8160, 6144))
    assertEquals(4, ImageText.sampleSize(16320, 12240))
    assertEquals(1, ImageText.sampleSize(1080, 12_000))
  }

  @Test fun onlyASmallPictureIsMadeLarger() {
    assertEquals(1, ImageText.growBy(1080, 720))
    assertEquals(2, ImageText.growBy(640, 300))
    assertEquals(4, ImageText.growBy(200, 60))
    assertEquals("a long thin strip stays within the memory", 1, ImageText.growBy(20_000, 400))
  }

  @Test fun aTurnedPhotoIsReadUpright() {
    val bytes = png(bitmap(800, 600, Color.WHITE))
    val picture = ImageText.decode({ ByteArrayInputStream(bytes) }) { ExifInterface.ORIENTATION_ROTATE_90 }!!
    assertEquals(600 to 800, picture.width to picture.height)
    assertNull(ImageText.decode({ ByteArrayInputStream("not a picture".toByteArray()) }, upright))
    assertNull(ImageText.decode({ null }, upright))
  }

  @Test fun anSvgLogoIsDrawnLarge() {
    fun svg(attributes: String) = """<svg xmlns="http://www.w3.org/2000/svg" $attributes><rect width="50" height="50" fill="#ff0000"/></svg>""".toByteArray()
    for (attributes in listOf("""viewBox="0 0 100 50"""", """width="100" height="50"""", """width="20" height="10" viewBox="0 0 100 50"""")) {
      val picture = ImageText.decode({ ByteArrayInputStream(svg(attributes)) }, upright)!!
      assertEquals(attributes, 1600 to 800, picture.width to picture.height)
      assertEquals(attributes, Color.RED, picture.getPixel(400, 400))
      assertEquals("nothing drawn stays see-through", 0, picture.getPixel(1200, 400))
      assertTrue(picture.hasAlpha())
    }
    assertNull("no size", ImageText.decode({ ByteArrayInputStream(svg("")) }, upright))
    assertNull("broken", ImageText.decode({ ByteArrayInputStream("<svg".toByteArray()) }, upright))
  }

  @Test fun seeThroughPicturesAreReadOnWhiteAndThenOnBlack() {
    val behind = mutableListOf<Int>()
    val clear = bitmap(500, 500, Color.TRANSPARENT)
    assertEquals("found", ImageText.readAll(clear) { behind += it.getPixel(0, 0); if (behind.size == 2) "found" else "" })
    assertEquals(listOf(Color.WHITE, Color.BLACK), behind)

    behind.clear()
    assertEquals("dark words", ImageText.readAll(clear) { behind += it.getPixel(0, 0); "dark words" })
    assertEquals("found on white: not read again", 1, behind.size)

    var reads = 0
    val photo = bitmap(500, 500, Color.BLUE).apply { setHasAlpha(false) }
    assertEquals("", ImageText.readAll(photo) { reads++; "" })
    assertEquals(1, reads)
    assertFalse("the picture itself is left alone", photo.isRecycled || clear.isRecycled)
  }

  @Test fun aLongPictureIsCutBetweenItsLines() {
    val page = bitmap(600, 6000, Color.WHITE).apply { setHasAlpha(false) }
    // "Lines of words": 40 px of stripes every 60 px, so 20 px between two lines.
    val canvas = Canvas(page)
    val ink = Paint().apply { color = Color.BLACK }
    for (top in 0 until 6000 step 60) for (x in 0 until 600 step 8) canvas.drawRect(x.toFloat(), top.toFloat(), x + 4f, top + 40f, ink)
    val cuts = ImageText.cuts(page)
    assertEquals(0, cuts.first())
    assertEquals(6000, cuts.last())
    assertTrue("more than one piece", cuts.size > 2)
    for (cut in cuts.drop(1).dropLast(1)) assertTrue("$cut is between two lines", cut % 60 >= 40)
    assertTrue(cuts.zipWithNext().all { (a, b) -> b - a in 1..ImageText.PIECE_HEIGHT * 4 / 3 })

    val heights = mutableListOf<Int>()
    val text = ImageText.readAll(page) { heights += it.height; if (heights.size == 2) " " else "piece ${heights.size}" }
    assertEquals("every row is read once", 6000, heights.sum())
    assertTrue("a piece without words leaves no blank line", text.startsWith("piece 1\npiece 3") || text == "piece 1")
    assertEquals(listOf(0, 3000), ImageText.cuts(bitmap(100, 3000, Color.WHITE)))
  }

  private fun line(text: String, left: Int, middle: Int, angle: Float = 0f) =
    ImageText.Line(text, left, left + text.length * 18, middle.toFloat(), 40, angle)

  @Test fun thePricesOfAReceiptStandNextToTheirItems() {
    val items = listOf(line("CITY BOOK STORE", 60, 80), line("2 x Notebook A5", 60, 200), line("1 x Fountain pen", 60, 260), line("Thank you very much", 60, 380))
    val prices = listOf(line("450.00", 700, 201), line("1,250.00", 690, 262))
    assertEquals("CITY BOOK STORE\n2 x Notebook A5  450.00\n1 x Fountain pen  1,250.00\nThank you very much", ImageText.inRows(listOf(items, prices)))
    assertEquals("the order of the blocks does not matter", ImageText.inRows(listOf(items, prices)), ImageText.inRows(listOf(prices, items)))
  }

  /** The order the recogniser gave for a receipt on a phone (2026-12-27). */
  @Test fun linesGivenOutOfTurnComeInTheirPlace() {
    val got = ImageText.inRows(
      listOf(
        listOf(line("CITY BOOK STORE", 60, 80), line("2x Notebook A5", 60, 200), line("1 x Fountain pen", 60, 260), line("Total Rs 1,700.00", 60, 320)),
        listOf(line("450.00", 700, 200)),
        listOf(line("Phone 042-3578 1199", 60, 440)),
        listOf(line("1,250.00", 690, 260), line("Email: help@citybooks.example", 60, 380), line("Thank you for shopping with us!", 60, 500)),
      ),
    )
    assertEquals(
      "CITY BOOK STORE\n2x Notebook A5  450.00\n1 x Fountain pen  1,250.00\nTotal Rs 1,700.00\n" +
        "Email: help@citybooks.example\nPhone 042-3578 1199\nThank you for shopping with us!",
      got,
    )
  }

  @Test fun aMenuBesideAnArticleIsNotMixedIntoIt() {
    val article = (0..3).map { line("the government said on Monday that the road is open $it", 60, 200 + it * 60) }
    val menu = listOf(line("News", 1300, 200), line("Sport", 1300, 260))
    assertEquals((article + menu).joinToString("\n") { it.text }, ImageText.inRows(listOf(article, menu)))
  }

  @Test fun ornamentsAreLeftOut() {
    val poster = listOf(line(":::", 300, 40), line("FREEDOM IS", 60, 100), line("- . -", 300, 160), line("€", 60, 220), line("5 + 7", 60, 280))
    assertEquals("FREEDOM IS\n€\n5 + 7", ImageText.inRows(listOf(poster)))
    assertEquals("", ImageText.inRows(listOf(listOf(line("...", 0, 10)))))
  }

  @Test fun aTableIsReadRowByRow() {
    val names = listOf(line("Item", 60, 80), line("Apples", 60, 140), line("Pears", 60, 200))
    val counts = listOf(line("Count", 400, 80), line("12", 400, 140), line("7", 400, 200))
    val prices = listOf(line("Price", 700, 80), line("90", 700, 140), line("", 700, 200))
    assertEquals("Item  Count  Price\nApples  12  90\nPears  7", ImageText.inRows(listOf(names, counts, prices.dropLast(1))))
  }

  @Test fun columnsOfSentencesStayOneAfterTheOther() {
    val left = listOf(line("Left column starts here", 60, 80), line("and it goes on for a few", 60, 140), line("lines.", 60, 200))
    val right = listOf(line("Right column is second", 820, 80), line("and should come after", 820, 140))
    assertEquals((left + right).joinToString("\n") { it.text }, ImageText.inRows(listOf(left, right)))
  }

  @Test fun rowsAreFoundInAPhotoThatLeans() {
    // 3 degrees over 1,000 px is 52 px: more than half a line, so without the lean each price would be one row off.
    val items = (0..3).map { line("a long item number $it", 60, 200 + it * 60, 3f) }
    val prices = (0..3).map { line("$it.50", 1230, 200 + it * 60 + 52, 3f) }
    assertEquals((0..3).joinToString("\n") { "a long item number $it  $it.50" }, ImageText.inRows(listOf(items, prices)))
    assertEquals("", ImageText.inRows(emptyList()))
  }

  @Test fun aPicturesSiteLearnsOnlyThePagesSite() {
    assertEquals("https://a.test/", ImageText.refererOf("https://a.test/private/page?user=1#x"))
    assertEquals("https://a.test:8443/", ImageText.refererOf("https://a.test:8443/p"))
    assertNull(ImageText.refererOf("http://a.test/p"))
    assertNull(ImageText.refererOf("not a page"))
    assertNull(ImageText.refererOf(null))
  }

  @Test fun answersAreCutToWhatTheAppCanShow() {
    assertEquals(ImageText.MAX_TEXT, (ImageText.result("ok", "x".repeat(ImageText.MAX_TEXT + 5))["text"] as String).length)
    assertEquals(mapOf("status" to "empty", "text" to null), ImageText.result("empty"))
  }
}
