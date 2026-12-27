package com.vidorax.media.watch

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.database.ContentObserver
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.DocumentsContract
import android.provider.MediaStore
import com.vidorax.media.InvalidRequestException
import com.vidorax.media.MediaServices
import com.vidorax.media.R
import com.vidorax.media.StoragePermissionException
import com.vidorax.media.files.FolderAccess
import com.vidorax.media.library.DeviceVideos
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * #944 Watch Folder on the phone. While VidoraX runs, Android says when the folder changes; with it closed, a job
 * looks every 15 minutes (Android's shortest), and for the phone's Downloads Android also starts one as soon as a new
 * video is there. The Downloads folder is read through MediaStore with the "Videos" permission the app already asks
 * for, because Android's folder picker doesn't give that folder to any app; so of it, videos only.
 */
internal object FolderWatch {
  private const val PERIODIC_JOB = 0x5651
  private const val TRIGGER_JOB = 0x5652
  private const val PERIOD_MS = 15L * 60 * 1000
  private const val MAX_ROUNDS = 60
  private const val CHANNEL = "vidorax_watch_folder"
  private const val NOTIFICATION = 0x7001

  private val turn = Mutex()
  private val main = Handler(Looper.getMainLooper())
  private var opened: Cursor? = null
  private var observer: ContentObserver? = null
  private var pending: Job? = null

  @Volatile private var watcherInstance: FolderWatcher? = null
  @Volatile private var storeInstance: FolderWatchStore? = null

  private fun store(context: Context): FolderWatchStore = storeInstance ?: synchronized(this) {
    storeInstance ?: FolderWatchStore(File(context.applicationContext.noBackupFilesDir, "folder-watch.json")).also { storeInstance = it }
  }

  private fun watcher(context: Context): FolderWatcher = watcherInstance ?: synchronized(this) {
    val app = context.applicationContext
    watcherInstance ?: FolderWatcher(
      store = store(app),
      list = { folder -> withContext(Dispatchers.IO) { if (folder.tree == null) downloads(app) else picked(app, folder.tree) } },
      importOne = { media -> MediaServices.get(app).incomingImport.import(media) },
      now = SystemClock::elapsedRealtime,
    ).also { watcherInstance = it }
  }

  fun status(context: Context): Map<String, Any?>? = store(context).folder()?.let {
    mapOf("treeUri" to it.tree, "label" to it.label, "added" to it.added, "problem" to it.problem)
  }

  /** Watches [tree] (null = the phone's Downloads) from now on, in place of any other folder. */
  suspend fun begin(context: Context, tree: String?, label: String) {
    if (tree == null && DeviceVideos(context).access() != DeviceVideos.Access.FULL) throw StoragePermissionException("The phone's videos can't be read")
    turn.withLock {
      try {
        watcher(context).begin(WatchedFolder(tree, label))
      } catch (e: SecurityException) {
        throw StoragePermissionException("The folder can't be read")
      }
    }
    resume(context)
  }

  fun end(context: Context) {
    store(context).end()
    val scheduler = context.getSystemService(JobScheduler::class.java)
    runCatching { scheduler?.cancel(PERIODIC_JOB) }
    runCatching { scheduler?.cancel(TRIGGER_JOB) }
    val app = context.applicationContext
    MediaServices.get(app).scope.launch(Dispatchers.IO) { observe(app) }
  }

  /** At the app's start and return: the jobs are in place, changes are heard, and what came meanwhile is taken. */
  fun resume(context: Context) {
    if (store(context).folder() == null) return
    val app = context.applicationContext
    schedule(app)
    MediaServices.get(app).scope.launch(Dispatchers.IO) { observe(app) }
    poke(app, 0)
  }

  /** Looks soon; many changes in a row are one look. */
  private fun poke(context: Context, afterMs: Long) {
    synchronized(this) {
      if (pending?.isActive == true) return
      pending = MediaServices.get(context).scope.launch {
        delay(afterMs)
        synchronized(this@FolderWatch) { pending = null }
        run(context)
      }
    }
  }

  /** Looks until nothing is still arriving (a file that takes longer is taken at the next look). */
  suspend fun run(context: Context) {
    turn.withLock {
      val names = ArrayList<String>()
      for (round in 0 until MAX_ROUNDS) {
        val result = watcher(context).look()
        names += result.names
        if (!result.waiting) break
        delay(FolderWatcher.SETTLE_MS + 200)
      }
      if (names.isNotEmpty()) announce(context, names)
    }
  }

  private fun schedule(context: Context) {
    val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
    val folder = store(context).folder() ?: return
    val service = ComponentName(context, FolderWatchJobService::class.java)
    val waiting = scheduler.allPendingJobs.map { it.id }
    if (PERIODIC_JOB !in waiting) {
      runCatching { scheduler.schedule(JobInfo.Builder(PERIODIC_JOB, service).setPeriodic(PERIOD_MS).setPersisted(true).build()) }
    }
    if (folder.tree != null) {
      runCatching { scheduler.cancel(TRIGGER_JOB) }
    } else if (TRIGGER_JOB !in waiting) {
      listen(context, scheduler)
    }
  }

  /** The job Android starts at the next new video; it runs once. */
  private fun listen(context: Context, scheduler: JobScheduler): Boolean {
    val trigger = JobInfo.TriggerContentUri(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS)
    val job = JobInfo.Builder(TRIGGER_JOB, ComponentName(context, FolderWatchJobService::class.java)).addTriggerContentUri(trigger)
      .setTriggerContentUpdateDelay(2_000).setTriggerContentMaxDelay(30_000).build()
    return runCatching { scheduler.schedule(job) == JobScheduler.RESULT_SUCCESS }.getOrDefault(false)
  }

  /**
   * [job] did its work. The content job is put in place again instead of being finished: that is Android's way to miss
   * no change in between. True when it was, so that it must not be finished too.
   */
  fun again(context: Context, job: Int): Boolean {
    val folder = store(context).folder() ?: return false
    if (job == TRIGGER_JOB) return folder.tree == null && context.getSystemService(JobScheduler::class.java)?.let { listen(context, it) } == true
    schedule(context)
    return false
  }

  /** Hears of changes while the app runs. A picked folder is only watched by Android while a list of it is open. */
  @Synchronized
  private fun observe(context: Context) {
    val resolver = context.contentResolver
    observer?.let { old ->
      runCatching { opened?.unregisterContentObserver(old) }
      runCatching { resolver.unregisterContentObserver(old) }
    }
    runCatching { opened?.close() }
    opened = null
    observer = null
    val folder = store(context).folder() ?: return
    val next = object : ContentObserver(main) {
      override fun onChange(selfChange: Boolean) = poke(context, 1_000)
    }
    runCatching {
      if (folder.tree == null) {
        resolver.registerContentObserver(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, next)
      } else {
        val tree = Uri.parse(folder.tree)
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        opened = resolver.query(children, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null)?.also { it.registerContentObserver(next) }
      }
      observer = next
    }
  }

  private suspend fun picked(context: Context, tree: String): List<WatchedFile> {
    if (tree !in FolderAccess(context.contentResolver).grantedTrees()) throw SecurityException("The folder is no longer open to VidoraX")
    return FolderAccess(context.contentResolver).listDocuments(tree, null).filter { !it.isDirectory }.map {
      WatchedFile(it.documentId, Uri.parse(it.uri), it.name, it.mimeType, it.sizeBytes ?: 0)
    }
  }

  @Suppress("DEPRECATION")
  private fun downloads(context: Context): List<WatchedFile> {
    if (DeviceVideos(context).access() != DeviceVideos.Access.FULL) throw SecurityException("No permission for the phone's videos")
    val places = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    val collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
    val place = if (places) MediaStore.MediaColumns.RELATIVE_PATH else MediaStore.MediaColumns.DATA
    val columns = arrayOf(
      MediaStore.MediaColumns._ID,
      MediaStore.MediaColumns.DISPLAY_NAME,
      MediaStore.MediaColumns.MIME_TYPE,
      MediaStore.MediaColumns.SIZE,
      place,
    )
    val root = Environment.DIRECTORY_DOWNLOADS
    val under = if (places) "$root/%" else Environment.getExternalStoragePublicDirectory(root).path + "/%"
    // What VidoraX itself saved there is in the app already. Asked for on its own: since Android 14 a query that names
    // the owner column only ever returns the asking app's own files.
    val own = HashSet<Long>()
    if (places) {
      context.contentResolver.query(collection, arrayOf(MediaStore.MediaColumns._ID), "$place LIKE ? AND owner_package_name = ?", arrayOf(under, context.packageName), null)
        ?.use { c -> while (c.moveToNext()) own += c.getLong(0) }
    }
    val out = ArrayList<WatchedFile>()
    val cursor = context.contentResolver.query(collection, columns, "$place LIKE ?", arrayOf(under), null) ?: throw SecurityException("No answer")
    cursor.use { c ->
      while (c.moveToNext()) {
        if (c.getLong(0) in own) continue
        val name = c.getString(1) ?: continue
        val path = c.getString(4).orEmpty()
        out += WatchedFile(if (places) path + name else path, ContentUris.withAppendedId(collection, c.getLong(0)), name, c.getString(2), c.getLong(3))
      }
    }
    return out
  }

  /** Says what was added, unless the user is looking at the app (the list shows it). */
  private fun announce(context: Context, names: List<String>) {
    val state = ActivityManager.RunningAppProcessInfo().also { ActivityManager.getMyMemoryState(it) }
    if (state.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.vidorax_watch_folder), NotificationManager.IMPORTANCE_LOW))
    }
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    val tap = PendingIntent.getActivity(context, NOTIFICATION, open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) android.app.Notification.Builder(context, CHANNEL) else android.app.Notification.Builder(context)
    builder.setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(if (names.size == 1) context.getString(R.string.vidorax_watch_added_one) else context.getString(R.string.vidorax_watch_added, names.size))
      .setContentText(names.joinToString(", "))
      .setContentIntent(tap)
      .setAutoCancel(true)
    runCatching { manager.notify(NOTIFICATION, builder.build()) }
  }

  fun requireTree(tree: String?): String? {
    if (tree != null && !DocumentsContract.isTreeUri(Uri.parse(tree))) throw InvalidRequestException("Not a picked folder")
    return tree
  }
}

/** The jobs of [FolderWatch]: look, then let the phone sleep again. */
class FolderWatchJobService : JobService() {
  private var worker: Job? = null

  override fun onStartJob(params: JobParameters): Boolean {
    worker = CoroutineScope(Dispatchers.IO).launch {
      try {
        FolderWatch.run(applicationContext)
      } finally {
        if (!FolderWatch.again(applicationContext, params.jobId)) jobFinished(params, false)
      }
    }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    worker?.cancel()
    worker = null
    return false
  }
}
