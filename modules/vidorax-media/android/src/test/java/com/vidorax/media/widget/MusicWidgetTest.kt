package com.vidorax.media.widget

import org.junit.Assert.assertEquals
import org.junit.Test

class MusicWidgetTest {
  @Test
  fun `a cover is read no bigger than needed, and never smaller`() {
    assertEquals(1, MusicWidget.sampleSize(160, 160, 160))
    assertEquals(1, MusicWidget.sampleSize(319, 900, 160))
    assertEquals(2, MusicWidget.sampleSize(320, 320, 160))
    assertEquals(16, MusicWidget.sampleSize(3000, 4000, 160))
    assertEquals(1, MusicWidget.sampleSize(0, 0, 160))
  }

  @Test
  fun `each button has an action of its own`() {
    assertEquals(3, MusicWidgetPress.values().map { it.action }.toSet().size)
  }
}
