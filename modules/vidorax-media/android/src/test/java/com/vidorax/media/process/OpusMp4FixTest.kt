package com.vidorax.media.process

import java.io.ByteArrayOutputStream
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OpusMp4FixTest {
  private fun box(type: String, payload: ByteArray): ByteArray {
    val out = ByteArrayOutputStream()
    val size = 8 + payload.size
    out.write(byteArrayOf((size ushr 24).toByte(), (size ushr 16).toByte(), (size ushr 8).toByte(), size.toByte()))
    out.write(type.toByteArray(Charsets.ISO_8859_1))
    out.write(payload)
    return out.toByteArray()
  }

  private val dopsPayload = { version: Int -> byteArrayOf(version.toByte(), 2, 1, 0x38, 0, 0, 0xbb.toByte(), 0x80.toByte(), 0, 0, 0) }

  private fun file(version: Int, dopsInMoov: Boolean = true): File {
    val dops = box("dOps", dopsPayload(version))
    val moov = box("moov", if (dopsInMoov) box("trak", box("Opus", dops)) else box("free", ByteArray(8)))
    val mdat = box("mdat", if (dopsInMoov) ByteArray(16) else dops)
    return File.createTempFile("opus", ".mp4").apply { writeBytes(box("ftyp", "isom".toByteArray() + ByteArray(4)) + moov + mdat) }
  }

  private fun versionOf(f: File): Int {
    val bytes = f.readBytes()
    val at = String(bytes, Charsets.ISO_8859_1).indexOf("dOps")
    return bytes[at + 4].toInt()
  }

  @Test fun versionOneBecomesZeroWhichIsWhatReadersRequire() {
    val f = file(1)
    assertTrue(OpusMp4Fix.patch(f))
    assertEquals(0, versionOf(f))
  }

  @Test fun aCorrectBoxIsLeftAlone() {
    val f = file(0)
    assertFalse(OpusMp4Fix.patch(f))
    assertEquals(0, versionOf(f))
  }

  @Test fun aWebmAudioBitDepthStoredAsAFloatBecomesTheIntegerSixteen() {
    val f = File.createTempFile("bitdepth", ".webm")
    f.writeBytes(byteArrayOf(0x1A, 0x45, 0xDF.toByte(), 0xA3.toByte(), 0x80.toByte(), 0x62, 0x64, 0x84.toByte(), 0xBF.toByte(), 0x80.toByte(), 0, 0, 0x55))
    assertTrue(OpusMp4Fix.patchWebmBitDepth(f))
    assertEquals(listOf<Byte>(0x62, 0x64, 0x84.toByte(), 0, 0, 0, 16, 0x55), f.readBytes().drop(5))
    assertFalse("nothing left to patch", OpusMp4Fix.patchWebmBitDepth(f))
  }

  @Test fun aDopsOutsideMoovIsNotMedia() {
    val f = file(1, dopsInMoov = false)
    assertFalse(OpusMp4Fix.patch(f))
    assertEquals(1, versionOf(f))
  }
}
