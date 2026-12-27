package com.vidorax.media.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class WaveformLevelsTest {
  @Test
  fun `the loudest part is 1 and the others follow it`() {
    val levels = Waveform.Levels(points = 4, durationUs = 4_000_000)
    levels.add(0, sum = 4.0, count = 4)
    levels.add(1_500_000, sum = 1.0, count = 4)
    levels.add(2_000_000, sum = 0.0, count = 4)
    levels.add(3_999_999, sum = 4.0, count = 4)
    assertEquals(listOf(1f, 0.5f, 0f, 1f), levels.scaled())
  }

  @Test
  fun `a part no sound was read for takes its neighbour's loudness`() {
    val levels = Waveform.Levels(points = 4, durationUs = 4_000_000)
    levels.add(1_200_000, sum = 4.0, count = 4)
    assertEquals(listOf(1f, 1f, 1f, 1f), levels.scaled())
  }

  @Test
  fun `sound past the known length counts for the last part`() {
    val levels = Waveform.Levels(points = 2, durationUs = 2_000_000)
    levels.add(0, sum = 1.0, count = 4)
    levels.add(9_000_000, sum = 4.0, count = 4)
    assertEquals(listOf(0.5f, 1f), levels.scaled())
  }

  @Test
  fun `a file with no sound is refused`() {
    assertThrows(Waveform.NoSoundException::class.java) { Waveform.Levels(4, 1_000).scaled() }
  }
}
