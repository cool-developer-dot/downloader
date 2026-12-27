package com.vidorax.media.player

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpectrumTapTest {
  private val out = FloatArray(BANDS)
  private val real = FloatArray(SpectrumTap.SIZE)
  private val imaginary = FloatArray(SpectrumTap.SIZE)

  private fun levelsOf(hz: Double, volume: Double, rate: Int = 48_000): FloatArray {
    val tap = SpectrumTap().apply { configure(rate) }
    for (i in 0 until rate) tap.write((volume * sin(2 * PI * hz * i / rate)).toFloat())
    tap.read(BANDS, out, real, imaginary)
    return out.copyOf()
  }

  @Test
  fun `a transform finds the tone it is given`() {
    for (i in real.indices) real[i] = sin(2 * PI * 32 * i / real.size).toFloat()
    imaginary.fill(0f)
    Fft.forward(real, imaginary)
    val sizes = FloatArray(real.size / 2) { abs(real[it]) + abs(imaginary[it]) }
    assertEquals(32, sizes.indices.maxBy { sizes[it] })
    assertEquals(real.size / 2f, sizes[32], 1f)
  }

  @Test
  fun `low notes move the first bars and high notes the last`() {
    val low = levelsOf(100.0, 0.5)
    val high = levelsOf(8_000.0, 0.5)
    assertTrue(low.indices.maxBy { low[it] } < BANDS / 3)
    assertTrue(high.indices.maxBy { high[it] } > BANDS * 2 / 3)
  }

  @Test
  fun `louder sound makes taller bars and silence none`() {
    assertTrue(levelsOf(1_000.0, 0.5).max() > levelsOf(1_000.0, 0.02).max())
    assertEquals(0f, levelsOf(1_000.0, 0.0).max(), 0f)
  }

  @Test
  fun `nothing shows before there is sound, nor after a seek`() {
    val tap = SpectrumTap().apply { configure(48_000) }
    tap.read(BANDS, out, real, imaginary)
    assertEquals(0f, out.max(), 0f)
    repeat(48_000) { tap.write(0.5f) }
    tap.reset()
    tap.read(BANDS, out, real, imaginary)
    assertEquals(0f, out.max(), 0f)
  }

  private companion object {
    const val BANDS = 32
  }
}
