package com.vidorax.media.transfer

import com.vidorax.media.plan.HlsKeys
import com.vidorax.media.plan.HlsSegmentRef
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * Turns a segment as its server sent it into the bytes a download keeps of it: decrypted (AES-128), or rewritten to
 * stand in a file (Smooth Streaming). Most segments are both already, and are left alone.
 */
internal object SegmentBytes {
  /** [file] holds the whole segment before, and what belongs in the `.part` after. [key] reads a key by its URL. */
  fun finish(ref: HlsSegmentRef, file: File, key: (url: String) -> ByteArray) {
    ref.key?.let { encrypted -> replace(file) { clear -> HlsKeys.decryptFile(file, clear, key(encrypted.url), encrypted.iv) } }
    ref.smooth?.let { fragment -> replace(file) { standing -> SmoothFragments.rewrite(file, standing, fragment) } }
  }

  private fun replace(file: File, write: (File) -> Unit) {
    val made = File(file.path + ".made")
    try {
      write(made)
      diskWrite { Files.move(made.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING) }
    } finally {
      made.delete()
    }
  }
}
