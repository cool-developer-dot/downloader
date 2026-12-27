package com.vidorax.media.player

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The guide's Visualizer: the last second of what a player plays, as mono samples, and its loudness per frequency band.
 * [VidoraAudioProcessor] writes on the playback thread; [VisualizerView] reads on the main thread at each frame. A read
 * that crosses a write shows one frame's bars slightly off, which nobody sees, so there is no lock on the sound's path.
 *
 * The sound is written some time before it is heard (it waits in the phone's audio buffer), so a read looks
 * [HEARD_LATER_MS] back.
 */
class SpectrumTap {
  /** Set while a visualizer shows: nothing is copied otherwise. */
  @Volatile var enabled = false

  private val ring = FloatArray(RING)
  @Volatile private var written = 0L
  @Volatile private var sampleRate = 48_000

  fun configure(sampleRate: Int) {
    this.sampleRate = sampleRate.coerceAtLeast(8_000)
    reset()
  }

  /** A seek or another song: the old sound no longer belongs to what is heard. */
  fun reset() {
    written = 0
  }

  fun write(sample: Float) {
    ring[(written and MASK).toInt()] = sample
    written++
  }

  /**
   * The loudness of [bands] frequency bands (low to high), each 0–1, into [out]. All zero while there is too little
   * sound to look at.
   */
  fun read(bands: Int, out: FloatArray, real: FloatArray, imaginary: FloatArray) {
    val back = sampleRate * HEARD_LATER_MS / 1000L
    val end = written - back
    if (end < SIZE) {
      out.fill(0f, 0, bands)
      return
    }
    for (i in 0 until SIZE) {
      real[i] = ring[((end - SIZE + i) and MASK).toInt()] * WINDOW[i]
      imaginary[i] = 0f
    }
    Fft.forward(real, imaginary)
    bandLevels(real, imaginary, sampleRate, bands, out)
  }

  companion object {
    /** Samples per look: 21 ms at 48 kHz. */
    const val SIZE = 1024
    private const val RING = 1 shl 16
    private const val MASK = (RING - 1).toLong()
    private const val HEARD_LATER_MS = 260L
    private const val LOWEST_HZ = 45f
    private const val HIGHEST_HZ = 15_000f
    private const val FLOOR_DB = -72f
    private const val TOP_DB = -14f

    private val WINDOW = FloatArray(SIZE) { (0.5 - 0.5 * cos(2 * PI * it / (SIZE - 1))).toFloat() }

    /** Pure: the transform's bins gathered into equally wide musical steps, in dB, scaled to 0–1. */
    fun bandLevels(real: FloatArray, imaginary: FloatArray, sampleRate: Int, bands: Int, out: FloatArray) {
      val highest = min(HIGHEST_HZ, sampleRate / 2f * 0.95f)
      val step = ln(highest / LOWEST_HZ) / bands
      val hzPerBin = sampleRate.toFloat() / SIZE
      for (band in 0 until bands) {
        val from = LOWEST_HZ * Math.E.toFloat().pow(step * band)
        val to = LOWEST_HZ * Math.E.toFloat().pow(step * (band + 1))
        val first = max(1, (from / hzPerBin).toInt())
        val last = min(SIZE / 2 - 1, max(first, (to / hzPerBin).toInt() - 1))
        var loudest = 0f
        for (bin in first..last) {
          loudest = max(loudest, sqrt(real[bin] * real[bin] + imaginary[bin] * imaginary[bin]))
        }
        // A full-scale tone reads SIZE / 4 through this window. High notes carry less energy, so they get a small lift.
        val lift = 18f * band / bands
        val db = 20f * log10(max(loudest / (SIZE / 4f), 1e-7f)) + lift
        out[band] = ((db - FLOOR_DB) / (TOP_DB - FLOOR_DB)).coerceIn(0f, 1f)
      }
    }
  }
}

/** An in-place radix-2 FFT for sizes that are powers of two (JVM-tested). */
internal object Fft {
  fun forward(real: FloatArray, imaginary: FloatArray) {
    val n = real.size
    require(n > 1 && n and (n - 1) == 0 && imaginary.size == n)
    var j = 0
    for (i in 1 until n) {
      var bit = n shr 1
      while (j and bit != 0) {
        j = j xor bit
        bit = bit shr 1
      }
      j = j or bit
      if (i < j) {
        real[i] = real[j].also { real[j] = real[i] }
        imaginary[i] = imaginary[j].also { imaginary[j] = imaginary[i] }
      }
    }
    var length = 2
    while (length <= n) {
      val angle = -2 * PI / length
      val stepReal = cos(angle).toFloat()
      val stepImaginary = sin(angle).toFloat()
      for (start in 0 until n step length) {
        var wReal = 1f
        var wImaginary = 0f
        for (k in 0 until length / 2) {
          val a = start + k
          val b = a + length / 2
          val tReal = real[b] * wReal - imaginary[b] * wImaginary
          val tImaginary = real[b] * wImaginary + imaginary[b] * wReal
          real[b] = real[a] - tReal
          imaginary[b] = imaginary[a] - tImaginary
          real[a] += tReal
          imaginary[a] += tImaginary
          val next = wReal * stepReal - wImaginary * stepImaginary
          wImaginary = wReal * stepImaginary + wImaginary * stepReal
          wReal = next
        }
      }
      length = length shl 1
    }
  }
}
