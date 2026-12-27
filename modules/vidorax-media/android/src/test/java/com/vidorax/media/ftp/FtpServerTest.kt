package com.vidorax.media.ftp

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicInteger
import org.apache.commons.net.ftp.FTP
import org.apache.commons.net.ftp.FTPClient
import org.apache.commons.net.ftp.FTPReply
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #887 FTP Server and #889 Transfer Speed, with a real FTP client (Apache Commons Net) on this computer. */
class FtpServerTest {
  private val movie = ByteArray(700_000) { (it * 31).toByte() }
  private val when_ = 1_766_800_000_000L
  private val meter = TransferMeter()
  private val uses = AtomicInteger()

  private fun file(folder: String, name: String, bytes: ByteArray) = FtpFile(folder, name, bytes.size.toLong(), when_) { ByteArrayInputStream(bytes) }

  private var tree = FtpTree(
    listOf(
      file("", "Trip.mp4", movie),
      file("Movies/Old ones", "گانا ü.mp4", "one".toByteArray()),
      file("Movies", "a:b?.mp3", "two".toByteArray()),
      file("Movies", "a_b_.mp3", "three".toByteArray()),
      FtpFile("Movies", "gone.mp4", 5, when_) { throw java.io.FileNotFoundException() },
    ),
    listOf("Empty"),
  )
  private val server = FtpServer(InetAddress.getByName("127.0.0.1"), "vidorax", "482913", { tree }, meter, { uses.incrementAndGet() })
    .also { it.start(0) }

  @After fun stop() = server.stop()

  private fun client(user: String = "vidorax", password: String = "482913", signedIn: Boolean = true) = FTPClient().apply {
    controlEncoding = "UTF-8"
    connect("127.0.0.1", server.port)
    assertEquals(signedIn, login(user, password))
    enterLocalPassiveMode()
    setFileType(FTP.BINARY_FILE_TYPE)
  }

  @Test fun aComputerSeesTheFoldersAndCopiesAFile() {
    val client = client()
    assertEquals(1, server.signedIn)
    val top = client.listFiles("/")
    assertEquals(setOf("Trip.mp4", "Movies", "Empty"), top.map { it.name }.toSet())
    val trip = top.first { it.name == "Trip.mp4" }
    assertTrue(trip.isFile && trip.size == movie.size.toLong())
    assertTrue(top.first { it.name == "Movies" }.isDirectory)
    assertEquals(0, client.listFiles("/Empty").size)

    // Two names Windows would store as one get different names; Urdu and accents stay.
    assertEquals(setOf("a_b_.mp3", "a_b_ (2).mp3", "gone.mp4", "Old ones"), client.listNames("/Movies").toSet())
    assertTrue(client.changeWorkingDirectory("/Movies/Old ones"))
    assertEquals("/Movies/Old ones", client.printWorkingDirectory())
    assertEquals(listOf("گانا ü.mp4"), client.mlistDir().map { it.name })
    val song = ByteArrayOutputStream()
    assertTrue(client.retrieveFile("گانا ü.mp4", song))
    assertEquals("one", song.toString())
    assertEquals("20251227014640", client.getModificationTime("/Trip.mp4").takeLast(14))

    val copy = ByteArrayOutputStream()
    assertTrue(client.retrieveFile("/Trip.mp4", copy))
    assertArrayEquals(movie, copy.toByteArray())
    val sent = meter.snapshot()
    assertEquals(movie.size + 3L, sent.bytesSent)
    assertEquals(2, sent.filesSent)
    assertTrue(!meter.busy && uses.get() > 5)
    client.logout()
  }

  @Test fun aStoppedCopyGoesOnFromWhereItWas() {
    val client = client()
    client.restartOffset = 600_000
    val rest = ByteArrayOutputStream()
    assertTrue(client.retrieveFile("Trip.mp4", rest))
    assertArrayEquals(movie.copyOfRange(600_000, movie.size), rest.toByteArray())
    // The offset is for one file only.
    val whole = ByteArrayOutputStream()
    assertTrue(client.retrieveFile("Trip.mp4", whole))
    assertEquals(movie.size, whole.size())
  }

  @Test fun aProgramMayOpenTheDataPortAfterSayingWhereToGoOn() {
    val client = client()
    client.sendCommand("REST", "600000")
    // Opens a new data port before RETR.
    assertEquals(229, client.epsv())
    val port = Regex("\\|\\|\\|(\\d+)\\|").find(client.replyString)!!.groupValues[1].toInt()
    val rest = java.net.Socket("127.0.0.1", port).use { data ->
      client.sendCommand("RETR", "Trip.mp4")
      data.getInputStream().readBytes()
    }
    assertArrayEquals(movie.copyOfRange(600_000, movie.size), rest)
  }

  @Test fun nothingCanBeChangedOrReachedOutsideTheFolders() {
    val client = client()
    assertFalse(client.storeFile("new.txt", ByteArrayInputStream(byteArrayOf(1))))
    assertFalse(client.deleteFile("/Trip.mp4"))
    assertFalse(client.makeDirectory("/x"))
    assertFalse(client.rename("/Trip.mp4", "/y"))
    assertFalse(client.changeWorkingDirectory("/../../data"))
    assertTrue(client.changeWorkingDirectory("../../.."))
    assertEquals("/", client.printWorkingDirectory())
    assertFalse(client.retrieveFile("/../etc/passwd", ByteArrayOutputStream()))
    assertFalse(client.retrieveFile("/Movies/gone.mp4", ByteArrayOutputStream()))
    // Sending to another address is refused.
    assertEquals(502, client.sendCommand("PORT", "10,0,0,1,4,1"))
  }

  @Test fun withoutThePasswordNothingIsShown() {
    val stranger = client(user = "anonymous", password = "me@example.com", signedIn = false)
    assertEquals(530, stranger.sendCommand("LIST"))
    assertEquals(530, stranger.sendCommand("RETR", "Trip.mp4"))
    assertEquals(530, stranger.sendCommand("PASV"))
    assertEquals(0, server.signedIn)
    client(password = "482914", signedIn = false)
    client()
  }

  @Test fun fiveWrongPasswordsPauseSigningIn() {
    var time = 0L
    val guard = SignInGuard { time }
    repeat(SignInGuard.TRIES) { assertEquals(false, guard.check(false)) }
    assertNull(guard.check(true))
    time += SignInGuard.FIRST_PAUSE_MS
    assertEquals(true, guard.check(true))
    repeat(SignInGuard.TRIES) { guard.check(false) }
    time += SignInGuard.FIRST_PAUSE_MS
    // Twice as long the second time.
    assertNull(guard.check(true))
    time += SignInGuard.FIRST_PAUSE_MS
    assertEquals(true, guard.check(true))
  }

  @Test fun aNewListShowsAtOnceAndStoppingEndsEveryConnection() {
    val client = client()
    tree = FtpTree(listOf(file("", "New.mp4", byteArrayOf(1))), emptyList())
    assertEquals(listOf("New.mp4"), client.listNames().toList())
    server.stop()
    assertTrue(runCatching { client.sendCommand("NOOP") }.fold({ !FTPReply.isPositiveCompletion(it) }, { true }))
    assertTrue(runCatching { Socket("127.0.0.1", server.port) }.isFailure)
  }

  @Test fun theSpeedIsThatOfTheLastSeconds() {
    var time = 10_000L
    val speed = TransferMeter { time }
    val stream = speed.counting(ByteArrayInputStream(ByteArray(6_000)), "clip.mp4", 6_000)
    val buffer = ByteArray(1_000)
    repeat(4) {
      stream.read(buffer)
      time += 1_000
    }
    // The first second has left the window: 3 000 bytes in 3 seconds.
    val now = speed.snapshot()
    assertEquals(1_000L, now.speedBps)
    assertEquals(4_000L, now.sending.single().sent)
    assertEquals(4_000L, now.bytesSent)
    stream.close()
    time += 5_000
    assertEquals(0L, speed.snapshot().speedBps)
    // Closed before its end: not a file sent.
    assertEquals(0, speed.snapshot().filesSent)
    assertFalse(speed.busy)
  }

  @Test fun smallFilesOneAfterTheOtherStillShowAsBeingSent() {
    var time = 10_000L
    val speed = TransferMeter { time }
    for (name in listOf("1.jpg", "2.jpg")) {
      speed.counting(ByteArrayInputStream(ByteArray(3_000)), name, 3_000).use { it.readBytes() }
      time += 1_000
    }
    val between = speed.snapshot()
    assertEquals("2.jpg", between.sending.single().name)
    assertEquals(3_000L, between.speedBps)
    assertEquals(2, between.filesSent)
    assertFalse(speed.busy)
    time += 1_000
    assertTrue(speed.snapshot().sending.isEmpty())
  }
}
