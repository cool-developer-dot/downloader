package com.vidorax.media.ftp

import android.app.DownloadManager
import android.content.Context
import android.util.Log
import com.vidorax.media.MediaServices
import com.vidorax.media.library.StoragePaths
import com.vidorax.media.remote.AppVisibility
import com.vidorax.media.remote.LanAddress
import com.vidorax.media.remote.NoWifiException
import com.vidorax.media.remote.RemoteStopPolicy
import com.vidorax.media.remote.RemoteStopReason
import com.vidorax.media.runner.BackgroundDownloads
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File
import java.io.FileNotFoundException
import java.net.InetAddress
import java.security.SecureRandom

/** A file of the Files tab, for the FTP server: at [uri] in VidoraX, or [downloadId] of Android's Downloads. */
class FtpEntry : Record {
  @Field val folder: String = ""
  @Field val name: String = ""
  @Field val uri: String? = null
  @Field val downloadId: String? = null
  @Field val size: Double = 0.0
  @Field val modifiedAt: Double = 0.0
}

class FtpStartException(cause: Throwable?) : CodedException("ERR_FTP_START", "The FTP server could not start", cause)

/**
 * #887 the FTP server's life: off until the user turns it on, a new password each time, on the phone's Wi-Fi address
 * only. It stops by the same rules as Remote control ([RemoteStopPolicy]), and never while files are being copied.
 */
internal object FtpControl {
  private class Running(val server: FtpServer, val address: String, val password: String, val watch: Job)

  private const val TAG = "VidoraFtp"
  private const val USER = "vidorax"
  private val PORTS = listOf(2121, 2221, 3121, 0)

  @Volatile private var running: Running? = null
  @Volatile private var tree = FtpTree(emptyList(), emptyList())
  @Volatile private var lastUse = 0L
  @Volatile private var stopReason: RemoteStopReason? = null

  fun status(): Map<String, Any?> {
    val now = running
    val meter = TransferMeter.shared.snapshot()
    return mapOf(
      "running" to (now != null),
      "url" to now?.let { "ftp://${it.address}:${it.server.port}" },
      "user" to now?.let { USER },
      "password" to now?.password,
      "files" to tree.fileCount,
      "computers" to (now?.server?.signedIn ?: 0),
      "stopReason" to if (now == null) stopReason?.wire else null,
      "speedBps" to meter.speedBps.toDouble(),
      "bytesSent" to meter.bytesSent.toDouble(),
      "filesSent" to meter.filesSent,
      "sending" to meter.sending.map { mapOf("name" to it.name, "sent" to it.sent.toDouble(), "size" to it.size.toDouble()) },
    )
  }

  /** What the server shows from now on. */
  fun show(context: Context, files: List<FtpEntry>, folders: List<String>) {
    tree = FtpTree(files.mapNotNull { file(context.applicationContext, it) }, folders)
  }

  @Synchronized
  fun start(context: Context) {
    if (running != null) return
    val app = context.applicationContext
    val address = LanAddress.all(app).firstOrNull()?.address ?: throw NoWifiException()
    AppVisibility.install(app)
    val password = (SecureRandom().nextInt(900_000) + 100_000).toString()
    lastUse = System.currentTimeMillis()
    var problem: Throwable? = null
    for (port in PORTS) {
      val server = FtpServer(InetAddress.getByName(address), USER, password, { tree }, TransferMeter.shared, { lastUse = System.currentTimeMillis() })
      try {
        server.start(port)
      } catch (e: Exception) {
        problem = e
        server.stop()
        continue
      }
      stopReason = null
      running = Running(server, address, password, watch(app))
      Log.i(TAG, "on, port ${server.port}")
      return
    }
    throw FtpStartException(problem)
  }

  fun stop(reason: RemoteStopReason) {
    val stopped = synchronized(this) { running.also { running = null } } ?: return
    stopReason = reason
    tree = FtpTree(emptyList(), emptyList())
    stopped.server.stop()
    Log.i(TAG, "off: ${reason.wire}")
    stopped.watch.cancel()
  }

  private fun watch(context: Context): Job = MediaServices.get(context).scope.launch {
    while (isActive) {
      delay(RemoteStopPolicy.CHECK_INTERVAL_MS)
      val now = running ?: break
      val reason = RemoteStopPolicy.check(
        now = System.currentTimeMillis(),
        lastRequestAt = lastUse,
        backgroundSince = AppVisibility.backgroundSince,
        // A computer that is still copying (also between two files) keeps it on with the screen off.
        hasLiveWork = System.currentTimeMillis() - lastUse < RemoteStopPolicy.BACKGROUND_GRACE_MS || BackgroundDownloads.hasLiveWork(),
        boundAddress = now.address,
        currentLanAddress = now.address.takeIf { address -> LanAddress.all(context).any { it.address == address } },
      )
      if (reason != null) stop(reason)
    }
  }

  private fun file(context: Context, entry: FtpEntry): FtpFile? {
    val download = entry.downloadId?.toLongOrNull()
    if (download != null) {
      return FtpFile(entry.folder, entry.name, entry.size.toLong(), entry.modifiedAt.toLong()) {
        val uri = context.getSystemService(DownloadManager::class.java)?.getUriForDownloadedFile(download)
        uri?.let(context.contentResolver::openInputStream) ?: throw FileNotFoundException()
      }
    }
    val file = entry.uri?.let { File(it.removePrefix("file://")) } ?: return null
    if (!isOwn(context, file) || !file.isFile) return null
    return FtpFile(entry.folder, entry.name, file.length(), entry.modifiedAt.toLong().takeIf { it > 0 } ?: file.lastModified()) { file.inputStream() }
  }

  /** Only what the Files tab holds: the library and the files made in VidoraX, never the Private Folder or settings. */
  private fun isOwn(context: Context, file: File): Boolean {
    val paths = StoragePaths.from(context)
    val path = file.canonicalPath
    return listOf(paths.libraryDir, paths.legacyDownloadsDir, File(context.filesDir, "my-files"))
      .any { path.startsWith(it.canonicalPath + File.separator) }
  }
}
