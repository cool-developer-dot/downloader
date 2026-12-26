package com.vidorax.web.navigation

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ForwardEdgeTest {
  @Test
  fun theBandIsTheMiddleOfOneEdge() {
    assertArrayEquals(intArrayOf(960, 700, 1080, 1300), ForwardEdge.band(1080, 2000, left = false, bandWidth = 120, bandHeight = 600))
    assertArrayEquals(intArrayOf(0, 700, 120, 1300), ForwardEdge.band(1080, 2000, left = true, bandWidth = 120, bandHeight = 600))
  }

  @Test
  fun aSmallPageGivesAllItsHeight() {
    assertArrayEquals(intArrayOf(960, 0, 1080, 300), ForwardEdge.band(1080, 300, left = false, bandWidth = 120, bandHeight = 600))
  }

  @Test
  fun noBandBeforeTheFirstLayout() {
    assertNull(ForwardEdge.band(0, 0, left = false, bandWidth = 120, bandHeight = 600))
  }
}
