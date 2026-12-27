package com.vidorax.media.dlna

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.system.ErrnoException
import android.system.OsConstants
import androidx.annotation.RequiresApi
import com.vidorax.media.files.PlayWhileDownloading
import java.io.FileNotFoundException
import java.io.IOException
import java.util.UUID

/**
 * #665: hands a media server's file to the in-app player as `content://<applicationId>.vidorax.home/f/<token>`. The
 * player's own web requests may not use plain http, which is all these servers speak; [HomeHttp] reads it instead,
 * from the home network only. Not exported. A token stands for one file the user opened in this run.
 */
class HomeMediaProvider : ContentProvider() {
  override fun onCreate(): Boolean = true

  override fun getType(uri: Uri): String? = shared(uri)?.mimeType

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw FileNotFoundException("Read only")
    if (Build.VERSION.SDK_INT < PlayWhileDownloading.MIN_SDK) throw FileNotFoundException("Not supported on this Android version")
    val file = shared(uri) ?: throw FileNotFoundException("Unknown URI")
    return open(context ?: throw FileNotFoundException("No context"), file)
  }

  @RequiresApi(Build.VERSION_CODES.O)
  private fun open(context: Context, shared: Shared): ParcelFileDescriptor {
    val file = try {
      HomeFile.open(HomeNetwork.http(context), shared.url)
    } catch (e: IOException) {
      throw FileNotFoundException("java.io.IOException: the media server did not answer")
    }
    val thread = HandlerThread("vidorax-home-file").apply { start() }
    val callback = object : ProxyFileDescriptorCallback() {
      override fun onGetSize(): Long = file.size

      override fun onRead(offset: Long, size: Int, data: ByteArray): Int = try {
        file.read(offset, size, data)
      } catch (e: IOException) {
        throw ErrnoException("onRead", OsConstants.EIO)
      }

      override fun onRelease() {
        file.close()
        thread.quitSafely()
      }
    }
    return try {
      context.getSystemService(StorageManager::class.java)
        .openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY, callback, Handler(thread.looper))
    } catch (e: IOException) {
      file.close()
      thread.quitSafely()
      throw FileNotFoundException("Could not open the file for playback")
    }
  }

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  internal class Shared(val url: HomeUrl, val mimeType: String)

  internal companion object {
    private const val PATH = "f"
    private const val KEPT = 16

    private val files = object : LinkedHashMap<String, Shared>() {
      override fun removeEldestEntry(eldest: Map.Entry<String, Shared>): Boolean = size > KEPT
    }

    fun share(context: Context, url: HomeUrl, mimeType: String): Uri {
      val token = UUID.randomUUID().toString()
      synchronized(files) { files[token] = Shared(url, mimeType) }
      return Uri.Builder().scheme("content").authority("${context.packageName}.vidorax.home").appendPath(PATH).appendPath(token).build()
    }

    private fun shared(uri: Uri): Shared? {
      val token = uri.pathSegments.takeIf { it.size == 2 && it[0] == PATH }?.get(1) ?: return null
      return synchronized(files) { files[token] }
    }
  }
}
