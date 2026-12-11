package com.vidorax.media.files

import android.database.MatrixCursor
import android.provider.DocumentsContract
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FolderAccessTest {
  private fun cursor(vararg rows: Array<Any?>) = MatrixCursor(FolderAccess.PROJECTION).apply { rows.forEach(::addRow) }

  @Test
  fun `children are mapped, folders first then by name, hidden names skipped`() {
    val docs = FolderAccess.readDocuments(
      cursor(
        arrayOf("primary:Movies/b.mp4", "b.mp4", "video/mp4", 2048L, 1_700L),
        arrayOf("primary:Movies/Series", "Series", DocumentsContract.Document.MIME_TYPE_DIR, null, 1_600L),
        arrayOf("primary:Movies/.nomedia", ".nomedia", "application/octet-stream", 0L, 1L),
        arrayOf("primary:Movies/A.mkv", "A.mkv", "video/x-matroska", 10L, null),
      ),
      limit = 100,
    ) { id -> "content://tree/doc/$id" }

    assertEquals(listOf("Series", "A.mkv", "b.mp4"), docs.map { it.name })
    val folder = docs[0]
    assertTrue(folder.isDirectory)
    assertNull(folder.mimeType)
    assertNull(folder.sizeBytes)
    val file = docs[2]
    assertFalse(file.isDirectory)
    assertEquals("video/mp4", file.mimeType)
    assertEquals(2048L, file.sizeBytes)
    assertEquals(1_700L, file.modifiedAt)
    assertEquals("content://tree/doc/primary:Movies/b.mp4", file.uri)
    assertNull(docs[1].modifiedAt)
  }

  @Test
  fun `the limit caps the rows read and rows without an id or name are skipped`() {
    val docs = FolderAccess.readDocuments(
      cursor(
        arrayOf(null, "x.mp4", "video/mp4", 1L, 1L),
        arrayOf("id2", null, "video/mp4", 1L, 1L),
        arrayOf("id3", "c.mp4", "video/mp4", 1L, 1L),
        arrayOf("id4", "d.mp4", "video/mp4", 1L, 1L),
        arrayOf("id5", "e.mp4", "video/mp4", 1L, 1L),
      ),
      limit = 2,
    ) { it }
    assertEquals(listOf("c.mp4", "d.mp4"), docs.map { it.name })
  }

  @Test
  fun `a names-only read (big folders) has the types but no sizes or dates`() {
    val names = MatrixCursor(FolderAccess.NAMES_PROJECTION).apply {
      addRow(arrayOf("primary:DCIM/Camera/IMG_2.jpg", "IMG_2.jpg", "image/jpeg"))
      addRow(arrayOf("primary:DCIM/Camera/Sub", "Sub", DocumentsContract.Document.MIME_TYPE_DIR))
      addRow(arrayOf("primary:DCIM/Camera/IMG_1.jpg", "IMG_1.jpg", "image/jpeg"))
    }
    val docs = FolderAccess.readDocuments(names, limit = 100) { it }
    assertEquals(listOf("Sub", "IMG_1.jpg", "IMG_2.jpg"), docs.map { it.name })
    assertEquals("image/jpeg", docs[1].mimeType)
    assertNull(docs[1].sizeBytes)
    assertNull(docs[1].modifiedAt)
    assertTrue(docs[0].isDirectory)
  }

  @Test
  fun `the names-only projection asks for no size or date`() {
    assertFalse(FolderAccess.NAMES_PROJECTION.contains(DocumentsContract.Document.COLUMN_SIZE))
    assertFalse(FolderAccess.NAMES_PROJECTION.contains(DocumentsContract.Document.COLUMN_LAST_MODIFIED))
    assertTrue(FolderAccess.PROJECTION.contains(DocumentsContract.Document.COLUMN_SIZE))
  }

  @Test
  fun `the bound never cuts a phone's camera folder`() {
    assertTrue(FolderAccess.MAX_CHILDREN >= 50_000)
  }

  @Test
  fun `a listing goes to JavaScript as one array per column`() {
    val listing = FolderListing(
      listOf(
        FolderDocument("d", "u1", "Camera", null, null, 5L, true),
        FolderDocument("f", "u2", "a.jpg", "image/jpeg", 7L, null, false),
      ),
      total = 3,
    )
    val columns = listing.toColumns()
    assertEquals(listOf("d", "f"), columns["ids"])
    assertEquals(listOf("u1", "u2"), columns["uris"])
    assertEquals(listOf("Camera", "a.jpg"), columns["names"])
    assertEquals(listOf(null, "image/jpeg"), columns["mimeTypes"])
    assertEquals(listOf(null, 7.0), columns["sizes"])
    assertEquals(listOf(5.0, null), columns["modified"])
    assertEquals(listOf(true, false), columns["directories"])
    assertEquals(3, columns["total"])
  }

  @Test
  fun `toMap sends numbers as doubles for JavaScript`() {
    val map = FolderDocument("id", "uri", "n.mp4", "video/mp4", 5L, 6L, false).toMap()
    assertEquals(5.0, map["sizeBytes"])
    assertEquals(6.0, map["modifiedAt"])
    assertEquals(false, map["isDirectory"])
  }

  @Test
  fun `open with covers only files inside a picked folder`() {
    val tree = "content://com.android.externalstorage.documents/tree/primary%3AMyDocuments"
    val granted = listOf(tree)
    assertTrue(FolderAccess.coversDocument("$tree/document/primary%3AMyDocuments%2FVISA.pdf", granted))
    assertTrue(FolderAccess.coversDocument("$tree/document/primary%3AMyDocuments%2Fsub%2Fa.docx", listOf("$tree/")))
    assertFalse(FolderAccess.coversDocument("$tree/document/x.pdf", emptyList()))
    assertFalse(FolderAccess.coversDocument("content://com.android.externalstorage.documents/tree/primary%3AOther/document/x.pdf", granted))
    assertFalse(FolderAccess.coversDocument("${tree}Extra/document/x.pdf", granted))
    assertFalse(FolderAccess.coversDocument("file:///sdcard/x.pdf", granted))
  }
}
