package com.vidorax.media.watch

import android.net.Uri
import com.vidorax.media.InvalidRequestException
import com.vidorax.media.NoSpaceException
import com.vidorax.media.incoming.IncomingMedia
import com.vidorax.media.library.IncomingImport
import com.vidorax.media.library.SavedCopy
import com.vidorax.media.model.Container
import com.vidorax.media.model.LibraryItem
import com.vidorax.media.model.SiteId
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FolderWatcherTest {
  @get:Rule val temp = TemporaryFolder()

  private var files = listOf<WatchedFile>()
  private var clock = 1_000L
  private val imported = mutableListOf<String>()
  private var answer: (IncomingMedia) -> IncomingImport.Outcome = { IncomingImport.Outcome.Imported(item()) }
  private lateinit var store: FolderWatchStore
  private lateinit var watcher: FolderWatcher
  private val folder = WatchedFolder("content://x/tree/a", "Films")

  private fun item() = LibraryItem(
    id = "1", title = "t", site = SiteId.DEVICE, pageUrl = null, sourceUrl = null, file = File("/x.mp4"), mimeType = "video/mp4",
    container = Container.MP4, videoCodec = null, audioCodec = null, hasAudio = true, width = null, height = null, durationMs = null,
    sizeBytes = 1, thumbnail = null, favorite = false, galleryUri = null, createdAt = 0, completedAt = 0,
  )

  private fun file(name: String, size: Long, mime: String? = null) = WatchedFile("a/$name", Uri.parse("content://x/$name"), name, mime, size)

  private fun watcher(at: File) = FolderWatchStore(at).let { s ->
    store = s
    FolderWatcher(s, { files }, { media -> imported += media.displayName!!; answer(media) }, { clock })
  }

  @Before fun begin() {
    watcher = watcher(File(temp.root, "watch.json"))
    files = listOf(file("old.mp4", 10))
    runBlocking { watcher.begin(folder) }
  }

  private fun look() = runBlocking { watcher.look() }

  private fun settle() {
    clock += FolderWatcher.SETTLE_MS
  }

  @Test
  fun `only what arrives after watching began, and only videos and songs`() {
    files = files + file("new.mp4", 20) + file("song.mp3", 5) + file("page.pdf", 5) + file("odd", 5, "video/mp4")
    assertTrue(look().waiting)
    assertEquals(emptyList<String>(), imported)
    settle()
    val round = look()
    assertEquals(listOf("new.mp4", "song.mp3", "odd"), round.names)
    assertFalse(round.waiting)
    assertEquals(3, store.folder()?.added)
    settle()
    assertEquals(FolderWatcher.Round(emptyList(), false), look())
    assertEquals(3, imported.size)
  }

  @Test
  fun `a file still arriving is waited for`() {
    for (size in listOf(0L, 5L, 9L)) {
      files = listOf(file("old.mp4", 10), file("big.mkv", size))
      assertTrue(look().waiting)
      settle()
    }
    clock -= 1
    assertTrue(look().waiting)
    assertEquals(0, imported.size)
    clock += 1
    assertEquals(listOf("big.mkv"), look().names)
  }

  @Test
  fun `what was dealt with is remembered after a restart, and a replaced file is new`() {
    files = files + file("new.mp4", 20)
    look()
    settle()
    look()
    watcher = watcher(File(temp.root, "watch.json"))
    assertEquals("Films", store.folder()?.label)
    assertFalse(look().waiting)
    files = listOf(file("old.mp4", 11))
    look()
    settle()
    assertEquals(listOf("old.mp4"), look().names)
    assertEquals(2, store.folder()?.added)
  }

  @Test
  fun `one VidoraX has is not counted, one it can't take is left after three tries`() {
    answer = { IncomingImport.Outcome.Duplicate(SavedCopy("1", null)) }
    files = files + file("same.mp4", 20)
    look()
    settle()
    assertEquals(emptyList<String>(), look().names)
    assertEquals(0, store.folder()?.added)
    answer = { throw InvalidRequestException("no") }
    files = files + file("bad.mp4", 7)
    repeat(12) {
      look()
      settle()
    }
    assertEquals(3, imported.count { it == "bad.mp4" })
  }

  @Test
  fun `a full phone and a closed folder are said, and it goes on afterwards`() {
    answer = { throw NoSpaceException("full") }
    files = files + file("new.mp4", 20)
    look()
    settle()
    look()
    assertEquals("no_space", store.folder()?.problem)
    answer = { IncomingImport.Outcome.Imported(item()) }
    settle()
    assertEquals(listOf("new.mp4"), look().names)
    assertNull(store.folder()?.problem)
    watcher = FolderWatcher(store, { throw SecurityException() }, { error("none") }, { clock })
    look()
    assertEquals("no_access", store.folder()?.problem)
    store.end()
    assertNull(FolderWatchStore(File(temp.root, "watch.json")).folder())
  }
}
