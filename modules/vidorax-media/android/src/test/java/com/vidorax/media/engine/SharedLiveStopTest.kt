package com.vidorax.media.engine

import com.vidorax.media.transfer.LiveStopReason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** F6: how the two tracks of one live recording (video + its separate sound) stop each other. */
class SharedLiveStopTest {
  private class Control : LiveRecordControl {
    var clock = 1_000L
    var stop = false

    override fun now(): Long = clock

    override fun freeBytes(): Long = Long.MAX_VALUE

    override val stopRequested: Boolean get() = stop

    override suspend fun pause(ms: Long): Boolean = stop
  }

  @Test fun theStreamEndingLetsTheOtherTrackRecordToItsOwnEndForAWhile() {
    val control = Control()
    val shared = SharedLiveStop(control)
    assertFalse(shared.stopRequested)

    shared.ended(LiveStopReason.ENDED)
    assertFalse("its last segment is the stream's too", shared.stopRequested)
    control.clock += SharedLiveStop.ENDED_GRACE_MS - 1
    assertFalse(shared.stopRequested)
    control.clock += 1
    assertTrue("an end that never comes does not hold the recording open", shared.stopRequested)
    assertEquals(LiveStopReason.ENDED, shared.firstReason)
  }

  @Test fun anyOtherStopStopsBothAtOnceAndTheFirstReasonIsTheRecordings() {
    val control = Control()
    val shared = SharedLiveStop(control)
    shared.ended(LiveStopReason.LOW_STORAGE)
    assertTrue(shared.stopRequested)
    shared.ended(LiveStopReason.ENDED)
    assertEquals(LiveStopReason.LOW_STORAGE, shared.firstReason)
  }

  @Test fun theUsersStopStopsBoth() {
    val control = Control()
    val shared = SharedLiveStop(control)
    shared.ended(LiveStopReason.ENDED)
    control.stop = true
    assertTrue(shared.stopRequested)
  }
}
