package com.vidorax.media.library

import com.vidorax.media.InvalidRequestException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class WatermarkPlanTest {
  @Test
  fun `the words are cleaned and the place and size known ones`() {
    assertEquals(
      WatermarkSettings("© My channel", WatermarkPlace.BOTTOM_RIGHT, WatermarkSize.MEDIUM),
      WatermarkPlan.settings("  © My\n channel ", "bottomRight", "medium"),
    )
    assertThrows(InvalidRequestException::class.java) { WatermarkPlan.settings("  \n", "center", "small") }
    assertThrows(InvalidRequestException::class.java) { WatermarkPlan.settings(null, "center", "small") }
    assertThrows(InvalidRequestException::class.java) { WatermarkPlan.settings("a", "middle", "small") }
    assertThrows(InvalidRequestException::class.java) { WatermarkPlan.settings("a", "center", "huge") }
  }

  @Test
  fun `a logo needs no words, and is a file of the phone`() {
    assertEquals("content://media/1", WatermarkPlan.settings("", "center", "small", " content://media/1 ").image)
    assertThrows(InvalidRequestException::class.java) { WatermarkPlan.settings("", "center", "small", "https://x.example/a.png") }
    assertThrows(InvalidRequestException::class.java) { WatermarkPlan.settings("", "center", "small", " ") }
  }

  @Test
  fun `a logo keeps its shape and fits its part of the picture`() {
    assertEquals(237 to 118, WatermarkPlan.logoSize(WatermarkSize.MEDIUM, 1000, 500, 1080))
    assertEquals(118 to 237, WatermarkPlan.logoSize(WatermarkSize.MEDIUM, 50, 100, 1080))
    assertEquals(1 to 20, WatermarkPlan.logoSize(WatermarkSize.SMALL, 1, 1000, 144))
  }

  @Test
  fun `the limit counts letters, not the halves of an emoji`() {
    WatermarkPlan.settings("😀".repeat(WatermarkPlan.MAX_TEXT), "center", "small")
    assertThrows(InvalidRequestException::class.java) {
      WatermarkPlan.settings("a".repeat(WatermarkPlan.MAX_TEXT + 1), "center", "small")
    }
  }

  @Test
  fun `letters are as high in a portrait video as in a landscape one`() {
    val landscape = WatermarkPlan.textPixels(WatermarkSize.MEDIUM, 1920, 1080)
    assertEquals(landscape, WatermarkPlan.textPixels(WatermarkSize.MEDIUM, 1080, 1920), 0f)
    assertEquals(59.4f, landscape, 0.01f)
    assertEquals(10f, WatermarkPlan.textPixels(WatermarkSize.SMALL, 160, 120), 0f)
  }

  @Test
  fun `a watermark edit re-encodes the picture and keeps the sound's plan`() {
    val record = EditRequestRecord(
      sourceId = "a", kind = "watermark", video = "h264", audio = "copy", title = "x",
      watermarkText = "Me", watermarkPlace = "topLeft", watermarkSize = "large",
    )
    val request = record.toModel()
    assertEquals(EditKind.WATERMARK, request.kind)
    assertEquals(WatermarkSettings("Me", WatermarkPlace.TOP_LEFT, WatermarkSize.LARGE), request.watermark)
    assertThrows(InvalidRequestException::class.java) { record.copy(video = "copy").toModel() }
  }
}
