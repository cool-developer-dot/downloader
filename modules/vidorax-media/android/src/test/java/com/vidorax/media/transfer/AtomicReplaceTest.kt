package com.vidorax.media.transfer

import java.io.File
import java.nio.file.AccessDeniedException
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AtomicReplaceTest {
  @get:Rule val tmp = TemporaryFolder()
  private val realMove = checkpointMove

  @After fun restore() { checkpointMove = realMove }

  private fun checkpoint() = HlsCheckpoint(fingerprint = "fp", completed = 3, partBytes = 1234L, lastInitIndex = null, container = null)

  @Test fun aWindowsAccessDeniedMoveIsRetriedUntilItPasses() {
    val file = File(tmp.root, "hls.checkpoint")
    var calls = 0
    checkpointMove = { from, to ->
      calls += 1
      if (calls <= 3) throw AccessDeniedException(from.path, to.path, "in use")
      realMove(from, to)
    }
    HlsCheckpoint.write(file, checkpoint())

    assertEquals(4, calls)
    assertEquals(3, HlsCheckpoint.read(file)!!.completed)
    assertFalse(File(tmp.root, "hls.checkpoint.tmp").exists())
  }

  @Test fun aMoveWindowsNeverAllowsFallsBackToCopyingTheBytesOver() {
    val file = File(tmp.root, "hls.checkpoint")
    checkpointMove = { from, to -> throw AccessDeniedException(from.path, to.path, "in use") }
    HlsCheckpoint.write(file, checkpoint())

    assertNotNull(HlsCheckpoint.read(file))
    assertTrue(file.exists())
    assertFalse(File(tmp.root, "hls.checkpoint.tmp").exists())
  }

  @Test fun anExistingCheckpointIsReplacedNotKept() {
    val file = File(tmp.root, "hls.checkpoint")
    HlsCheckpoint.write(file, checkpoint())
    HlsCheckpoint.write(file, checkpoint().copy(completed = 9))
    assertEquals(9, HlsCheckpoint.read(file)!!.completed)
  }
}
