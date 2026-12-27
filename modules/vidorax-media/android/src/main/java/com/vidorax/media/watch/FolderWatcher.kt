package com.vidorax.media.watch

import android.net.Uri
import com.vidorax.media.NoSpaceException
import com.vidorax.media.incoming.IncomingMedia
import com.vidorax.media.incoming.IncomingMediaIntents
import com.vidorax.media.library.IncomingImport
import com.vidorax.media.library.MediaTypes
import java.io.File
import java.util.concurrent.CancellationException
import org.json.JSONArray
import org.json.JSONObject

/** The folder the user has VidoraX watch: one picked in Android's folder picker, or (no [tree]) the phone's Downloads. */
internal data class WatchedFolder(
  val tree: String?,
  val label: String,
  /** How many of its files were added so far. */
  val added: Int = 0,
  /** Why it can't go on: `no_access` or `no_space`. */
  val problem: String? = null,
)

/** A video or song in it. [id] is its place (a path), the same at every look. */
internal data class WatchedFile(val id: String, val uri: Uri, val name: String, val mimeType: String?, val sizeBytes: Long) {
  /** A file replaced by another of the same name counts as new. */
  val key: String get() = "$id|$sizeBytes"

  val isMedia: Boolean get() = MediaTypes.forFileName(name) != null || mimeType?.let(MediaTypes::forMimeType) != null

  fun toIncoming(): IncomingMedia {
    val type = MediaTypes.forFileName(name) ?: mimeType?.let(MediaTypes::forMimeType)
    return IncomingMedia(
      token = IncomingMediaIntents.tokenFor(uri),
      uri = uri,
      displayName = name,
      mimeType = mimeType ?: type?.mimeType,
      sizeBytes = sizeBytes,
      kind = if (type?.isAudioOnly == true) IncomingMedia.Kind.AUDIO else IncomingMedia.Kind.VIDEO,
    )
  }
}

/** What is watched, and which of its files were already there or dealt with; one small file outside the backups. */
internal class FolderWatchStore(private val file: File) {
  private var loaded = false
  private var folder: WatchedFolder? = null
  private val seen = LinkedHashSet<String>()

  @Synchronized
  fun folder(): WatchedFolder? {
    load()
    return folder
  }

  @Synchronized
  fun begin(next: WatchedFolder, there: Collection<String>) {
    loaded = true
    folder = next
    seen.clear()
    seen.addAll(there)
    save()
  }

  @Synchronized
  fun end() {
    loaded = true
    folder = null
    seen.clear()
    file.delete()
  }

  @Synchronized
  fun isSeen(key: String): Boolean {
    load()
    return key in seen
  }

  @Synchronized
  fun update(key: String? = null, change: (WatchedFolder) -> WatchedFolder = { it }) {
    load()
    val now = folder ?: return
    val next = change(now)
    if (next == now && (key == null || !seen.add(key))) return
    key?.let { seen.add(it) }
    folder = next
    save()
  }

  private fun load() {
    if (loaded) return
    loaded = true
    runCatching {
      val json = JSONObject(file.readText())
      folder = WatchedFolder(
        tree = json.optString("tree").ifEmpty { null },
        label = json.getString("label"),
        added = json.optInt("added"),
        problem = json.optString("problem").ifEmpty { null },
      )
      val keys = json.getJSONArray("seen")
      for (i in 0 until keys.length()) seen.add(keys.getString(i))
    }
  }

  private fun save() {
    val now = folder ?: return
    val json = JSONObject().put("tree", now.tree.orEmpty()).put("label", now.label).put("added", now.added)
      .put("problem", now.problem.orEmpty()).put("seen", JSONArray(seen))
    runCatching {
      file.parentFile?.mkdirs()
      val next = File(file.path + ".new")
      next.writeText(json.toString())
      if (!next.renameTo(file)) next.delete()
    }
  }
}

/**
 * #944 Watch Folder: every video or song that arrives in the watched folder is copied into VidoraX. What was there
 * when watching began stays where it is, the folder itself is never changed, and a file VidoraX already has is not
 * added twice. A file is only taken once it stopped growing: two looks at least [SETTLE_MS] apart find the same size.
 */
internal class FolderWatcher(
  private val store: FolderWatchStore,
  /** The folder's files now; throws when it can't be read. */
  private val list: suspend (WatchedFolder) -> List<WatchedFile>,
  private val importOne: suspend (IncomingMedia) -> IncomingImport.Outcome,
  private val now: () -> Long,
) {
  /** [names] were added; [waiting]: something is still arriving, so look again after [SETTLE_MS]. */
  data class Round(val names: List<String>, val waiting: Boolean)

  private class Growing(val size: Long, val since: Long)

  private val growing = HashMap<String, Growing>()
  private val failures = HashMap<String, Int>()

  suspend fun begin(folder: WatchedFolder) {
    val there = list(folder).filter { it.isMedia }.map { it.key }
    growing.clear()
    failures.clear()
    store.begin(folder, there)
  }

  suspend fun look(): Round {
    val folder = store.folder() ?: return Round(emptyList(), false)
    val files = try {
      list(folder)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      store.update { it.copy(problem = "no_access") }
      return Round(emptyList(), false)
    }
    if (folder.problem == "no_access") store.update { it.copy(problem = null) }
    val fresh = files.filter { it.isMedia && !store.isSeen(it.key) }
    growing.keys.retainAll(fresh.mapTo(HashSet()) { it.id })
    val added = ArrayList<String>()
    var waiting = false
    for (file in fresh) {
      val before = growing[file.id]
      if (before == null || before.size != file.sizeBytes || file.sizeBytes <= 0) {
        growing[file.id] = Growing(file.sizeBytes, now())
        waiting = true
        continue
      }
      if (now() - before.since < SETTLE_MS) {
        waiting = true
        continue
      }
      // Turned off, or another folder chosen, while a long file was copied.
      if (store.folder()?.tree != folder.tree || store.folder() == null) break
      try {
        val outcome = importOne(file.toIncoming())
        val new = outcome is IncomingImport.Outcome.Imported
        if (new) added += file.name
        store.update(file.key) { it.copy(added = it.added + if (new) 1 else 0, problem = null) }
      } catch (e: CancellationException) {
        throw e
      } catch (e: NoSpaceException) {
        store.update { it.copy(problem = "no_space") }
        break
      } catch (e: Exception) {
        // Not a video after all, or not readable: tried a few times, then left alone.
        val tries = (failures[file.key] ?: 0) + 1
        failures[file.key] = tries
        if (tries >= MAX_TRIES) store.update(file.key)
      }
      growing.remove(file.id)
    }
    return Round(added, waiting)
  }

  companion object {
    const val SETTLE_MS = 5_000L
    const val MAX_TRIES = 3
  }
}
