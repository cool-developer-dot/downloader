package com.vidorax.media.security

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.util.Size
import android.view.Display
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withTimeout
import java.io.File

/**
 * The photos of #913 Intruder Selfie, in a folder only VidoraX can read (never in a backup, the Gallery, or a list other
 * features use). The oldest go when there are more than [MOST].
 */
class WrongPinPhotos(private val folder: File) {
  data class Photo(val file: File, val takenAt: Long)

  fun list(): List<Photo> = folder.listFiles().orEmpty()
    .mapNotNull { file -> file.name.removeSuffix(".jpg").toLongOrNull()?.takeIf { file.length() > 0 }?.let { Photo(file, it) } }
    .sortedByDescending { it.takenAt }

  fun save(jpeg: ByteArray, takenAt: Long) {
    folder.mkdirs()
    // Written aside first, so a photo is there whole or not at all.
    val part = File(folder, "$takenAt.part").apply { writeBytes(jpeg) }
    part.renameTo(File(folder, "$takenAt.jpg"))
    list().drop(MOST).forEach { it.file.delete() }
  }

  /** One photo, or all of them. */
  fun delete(takenAt: Long?) = list().filter { takenAt == null || it.takenAt == takenAt }.forEach { it.file.delete() }

  companion object {
    const val MOST = 30

    fun of(context: Context) = WrongPinPhotos(File(context.noBackupFilesDir, "wrong-pin"))
  }
}

/**
 * Takes one photo with the front camera, without a preview on the screen, while VidoraX is open. Android shows its own
 * camera sign meanwhile.
 */
internal object FrontCamera {
  private const val TAG = "VidoraFrontCamera"
  private const val LONGEST_MS = 8_000L
  private const val MOST_PIXELS_WIDE = 1600
  // Enough frames for the light to be measured, and not longer than this in the dark.
  private const val FIRST_FRAMES = 5
  private const val MOST_FRAMES = 40
  private val one = Mutex()
  // Never ended: a camera that opens after the time limit is closed by its callback, which needs this thread.
  private val handler by lazy { Handler(HandlerThread("front-camera").apply { start() }.looper) }

  /** The photo as a JPEG; null without a front camera, without the permission, or while one is already being taken. */
  suspend fun photo(context: Context): ByteArray? {
    if (!one.tryLock()) return null
    try {
      return withTimeout(LONGEST_MS) { take(context, handler) }
    } catch (e: Exception) {
      Log.w(TAG, "no photo: ${e.javaClass.simpleName}")
      return null
    } finally {
      one.unlock()
    }
  }

  @SuppressLint("MissingPermission")
  private suspend fun take(context: Context, handler: Handler): ByteArray? {
    val manager = context.getSystemService(CameraManager::class.java) ?: return null
    val id = manager.cameraIdList.firstOrNull {
      manager.getCameraCharacteristics(it)[CameraCharacteristics.LENS_FACING] == CameraCharacteristics.LENS_FACING_FRONT
    } ?: return null
    val about = manager.getCameraCharacteristics(id)
    val sizes = about[CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP] ?: return null
    val photoSize = pick(sizes.getOutputSizes(ImageFormat.JPEG).orEmpty().toList(), MOST_PIXELS_WIDE) ?: return null
    val lookSize = pick(sizes.getOutputSizes(ImageFormat.YUV_420_888).orEmpty().toList(), 640) ?: return null

    val jpeg = CompletableDeferred<ByteArray>()
    val photo = ImageReader.newInstance(photoSize.width, photoSize.height, ImageFormat.JPEG, 2)
    val look = ImageReader.newInstance(lookSize.width, lookSize.height, ImageFormat.YUV_420_888, 3)
    var camera: CameraDevice? = null
    try {
      photo.setOnImageAvailableListener({ reader ->
        reader.acquireLatestImage()?.use { image ->
          val buffer = image.planes[0].buffer
          jpeg.complete(ByteArray(buffer.remaining()).also(buffer::get))
        }
      }, handler)
      look.setOnImageAvailableListener({ it.acquireLatestImage()?.close() }, handler)
      val opened = open(manager, id, handler, jpeg).also { camera = it }
      val session = session(opened, listOf(photo.surface, look.surface), handler)
      measureLight(opened, session, look, handler)
      session.capture(
        opened.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
          addTarget(photo.surface)
          set(CaptureRequest.JPEG_QUALITY, 85.toByte())
          set(CaptureRequest.JPEG_ORIENTATION, upright(about[CameraCharacteristics.SENSOR_ORIENTATION] ?: 270, turned(context)))
        }.build(),
        null,
        handler,
      )
      return jpeg.await()
    } finally {
      runCatching { camera?.close() }
      photo.close()
      look.close()
    }
  }

  @SuppressLint("MissingPermission")
  private suspend fun open(manager: CameraManager, id: String, handler: Handler, photo: CompletableDeferred<ByteArray>): CameraDevice {
    val opened = CompletableDeferred<CameraDevice>()
    val callback = object : CameraDevice.StateCallback() {
      override fun onOpened(camera: CameraDevice) {
        if (!opened.complete(camera)) camera.close()
      }

      // Another app took the camera.
      override fun onDisconnected(camera: CameraDevice) = fail(camera, "disconnected")

      override fun onError(camera: CameraDevice, error: Int) = fail(camera, "error $error")

      private fun fail(camera: CameraDevice, why: String) {
        camera.close()
        opened.completeExceptionally(IllegalStateException(why))
        photo.completeExceptionally(IllegalStateException(why))
      }
    }
    try {
      manager.openCamera(id, callback, handler)
      return opened.await()
    } catch (e: Exception) {
      // Opened after all, once nobody waits for it: it must not stay on.
      opened.cancel()
      throw e
    }
  }

  @Suppress("DEPRECATION")
  private suspend fun session(camera: CameraDevice, surfaces: List<android.view.Surface>, handler: Handler): CameraCaptureSession {
    val ready = CompletableDeferred<CameraCaptureSession>()
    camera.createCaptureSession(surfaces, object : CameraCaptureSession.StateCallback() {
      override fun onConfigured(session: CameraCaptureSession) {
        ready.complete(session)
      }

      override fun onConfigureFailed(session: CameraCaptureSession) {
        ready.completeExceptionally(IllegalStateException("not configured"))
      }
    }, handler)
    return ready.await()
  }

  /** The first frames of a camera are dark: looks until it has measured the light. */
  private suspend fun measureLight(camera: CameraDevice, session: CameraCaptureSession, look: ImageReader, handler: Handler) {
    val measured = CompletableDeferred<Unit>()
    var frames = 0
    session.setRepeatingRequest(
      camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(look.surface) }.build(),
      object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(session: CameraCaptureSession, request: CaptureRequest, result: TotalCaptureResult) {
          frames += 1
          val state = result[CaptureResult.CONTROL_AE_STATE]
          val settled = state == null || state == CaptureResult.CONTROL_AE_STATE_CONVERGED || state == CaptureResult.CONTROL_AE_STATE_FLASH_REQUIRED
          if ((settled && frames >= FIRST_FRAMES) || frames >= MOST_FRAMES) measured.complete(Unit)
        }
      },
      handler,
    )
    measured.await()
    session.stopRepeating()
  }

  /** The largest size up to [most] wide in a photo's usual 4:3 shape, else in any shape; else the smallest there is. */
  private fun pick(sizes: List<Size>, most: Int): Size? {
    val fit = sizes.filter { maxOf(it.width, it.height) <= most }
    val usual = fit.filter { it.width * 3 == it.height * 4 }
    return usual.ifEmpty { fit }.maxByOrNull { it.width.toLong() * it.height } ?: sizes.minByOrNull { it.width.toLong() * it.height }
  }

  private fun turned(context: Context): Int =
    (context.getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)?.rotation ?: 0) * 90

  /** A front camera sees the world mirrored, so the screen's turn is added, not taken away. */
  internal fun upright(sensor: Int, screen: Int): Int = (sensor + screen) % 360
}
