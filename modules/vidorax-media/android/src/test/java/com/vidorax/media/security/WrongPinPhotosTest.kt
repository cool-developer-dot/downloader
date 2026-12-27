package com.vidorax.media.security

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** #913 Intruder Selfie: the photos kept on the phone. */
class WrongPinPhotosTest {
  @get:Rule val tmp = TemporaryFolder()

  @Test fun theNewestPhotosAreKeptNewestFirst() {
    val folder = File(tmp.root, "wrong-pin")
    val photos = WrongPinPhotos(folder)
    assertTrue(photos.list().isEmpty())
    for (time in 1L..WrongPinPhotos.MOST + 3L) photos.save(byteArrayOf(1, 2), time)
    assertEquals(WrongPinPhotos.MOST, photos.list().size)
    assertEquals(WrongPinPhotos.MOST + 3L, photos.list().first().takenAt)
    assertEquals(4L, photos.list().last().takenAt)
    // A photo cut off while it was written, and anything else in the folder, is no photo.
    File(folder, "99.part").writeBytes(byteArrayOf(1))
    File(folder, "98.jpg").createNewFile()
    assertEquals(WrongPinPhotos.MOST, photos.list().size)
  }

  @Test fun oneOrAllAreDeleted() {
    val photos = WrongPinPhotos(tmp.root)
    for (time in 1L..3L) photos.save(byteArrayOf(1), time)
    photos.delete(2)
    assertEquals(listOf(3L, 1L), photos.list().map { it.takenAt })
    photos.delete(null)
    assertTrue(photos.list().isEmpty())
  }

  @Test fun thePhotoIsUprightHoweverThePhoneIsHeld() {
    assertEquals(270, FrontCamera.upright(270, 0))
    assertEquals(0, FrontCamera.upright(270, 90))
    assertEquals(180, FrontCamera.upright(270, 270))
  }
}
