package com.vidorax.media.ftp

import java.io.InputStream

/** One file the FTP server shows; [open] gives its bytes. */
class FtpFile(val folder: String, val name: String, val size: Long, val modifiedAt: Long, val open: () -> InputStream)

/**
 * The folders and files the FTP server shows: VidoraX's own folders, built from the list the Files tab gives. Nothing
 * outside this tree can be named, whatever path a computer asks for. Pure.
 */
class FtpTree(files: List<FtpFile>, folders: List<String>) {
  class Entry(val name: String, val file: FtpFile?)

  private val children = HashMap<String, LinkedHashMap<String, Entry>>().apply { put("", LinkedHashMap()) }
  val fileCount: Int = files.size

  init {
    folders.forEach { folder(it) }
    files.forEach { file ->
      val siblings = children.getValue(folder(file.folder))
      val name = freeName(clean(file.name), siblings)
      siblings[name.lowercase()] = Entry(name, file)
    }
  }

  /** Makes the folder and the ones above it; answers its key. */
  private fun folder(path: String): String {
    var key = ""
    path.split('/').filter { it.isNotBlank() }.forEach { part ->
      val siblings = children.getValue(key)
      val name = clean(part)
      if (siblings[name.lowercase()] == null) siblings[name.lowercase()] = Entry(name, null)
      key = "$key/${name.lowercase()}"
      children.getOrPut(key) { LinkedHashMap() }
    }
    return key
  }

  /** What is in the folder [path], or null when there is no such folder. */
  fun list(path: String): List<Entry>? = children[key(path)]?.values?.toList()

  fun isFolder(path: String): Boolean = children.containsKey(key(path))

  /** A file or folder; null for the top folder and for what isn't there. */
  fun entry(path: String): Entry? = children[key(path.substringBeforeLast('/'))]?.get(path.substringAfterLast('/').lowercase())

  fun file(path: String): FtpFile? = entry(path)?.file

  private fun key(path: String) = path.trimEnd('/').lowercase()

  companion object {
    // What Windows can't have in a name, and what would break a line of the list.
    private val UNSAFE = Regex("[\\\\/:*?\"<>|\\p{Cntrl}]")

    private fun clean(name: String): String = name.replace(UNSAFE, "_").trim().trimEnd('.').take(200).ifEmpty { "file" }

    private fun freeName(name: String, taken: Map<String, Entry>): String {
      if (name.lowercase() !in taken) return name
      val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
      return generateSequence(2) { it + 1 }.map { "${name.take(dot)} ($it)${name.drop(dot)}" }.first { it.lowercase() !in taken }
    }

    /** The absolute path of [argument] seen from [folder]: `..` never leads above the top. */
    fun resolve(folder: String, argument: String): String {
      val parts = ArrayList<String>()
      val from = if (argument.startsWith("/")) argument else "$folder/$argument"
      from.replace('\\', '/').split('/').forEach { part ->
        when (part) {
          "", "." -> Unit
          ".." -> parts.removeLastOrNull()
          else -> parts += part
        }
      }
      return "/" + parts.joinToString("/")
    }
  }
}
