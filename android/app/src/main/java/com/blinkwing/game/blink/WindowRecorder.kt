package com.blinkwing.game.blink

import android.app.Activity
import android.content.ContentValues
import android.graphics.Bitmap
import android.media.MediaRecorder
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import android.view.PixelCopy
import android.view.Surface
import java.io.File
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class SavedVideo(val uri: String, val name: String, val bytes: Long)

/**
 * Records this app's own window (game half + camera half) to an H.264 MP4.
 * PixelCopy grabs the window ~30x a second and draws it into MediaRecorder's
 * input surface. No screen-capture permission prompt is needed because only
 * Blinkwing's window is copied. The file is saved to Movies/Blinkwing.
 */
class WindowRecorder(
    private val activity: Activity,
    private val durationMs: Long,
    private val done: (Result<SavedVideo>) -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val thread = HandlerThread("blinkwing-recorder").apply { start() }
  private val worker = Handler(thread.looper)
  private lateinit var recorder: MediaRecorder
  private lateinit var surface: Surface
  private lateinit var bitmap: Bitmap
  private lateinit var tmp: File
  @Volatile private var running = false
  @Volatile private var busy = false
  private var frames = 0
  private var startAt = 0L

  /** Call on the main thread. */
  fun start() {
    val decor = activity.window.decorView
    if (decor.width <= 0 || decor.height <= 0) throw IllegalStateException("Window not ready")
    val w = 720
    val h = ((decor.height.toLong() * w / decor.width).toInt() / 16) * 16
    tmp = File(activity.cacheDir, "blinkwing-${System.currentTimeMillis()}.mp4")
    recorder =
        if (Build.VERSION.SDK_INT >= 31) MediaRecorder(activity)
        else @Suppress("DEPRECATION") MediaRecorder()
    recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE)
    recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
    recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
    recorder.setVideoSize(w, h)
    recorder.setVideoFrameRate(30)
    recorder.setVideoEncodingBitRate(6_000_000)
    recorder.setOutputFile(tmp.absolutePath)
    recorder.prepare()
    surface = recorder.surface
    recorder.start()
    bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    running = true
    // Short delay so the Record button has disappeared before the first frame.
    startAt = SystemClock.uptimeMillis() + 120
    main.postDelayed(tick, 120)
  }

  private val tick =
      object : Runnable {
        override fun run() {
          if (!running) return
          if (SystemClock.uptimeMillis() - startAt >= durationMs) {
            finish()
            return
          }
          if (!busy) {
            busy = true
            try {
              PixelCopy.request(
                  activity.window,
                  bitmap,
                  { result ->
                    if (result == PixelCopy.SUCCESS && running) drawFrame()
                    busy = false
                  },
                  worker)
            } catch (e: Exception) {
              busy = false
            }
          }
          main.postDelayed(this, 33)
        }
      }

  // Runs on the worker thread.
  private fun drawFrame() {
    try {
      val canvas = surface.lockHardwareCanvas()
      canvas.drawBitmap(bitmap, 0f, 0f, null)
      surface.unlockCanvasAndPost(canvas)
      frames++
    } catch (_: Exception) {}
  }

  private fun finish() {
    running = false
    main.removeCallbacks(tick)
    worker.post { stopAndSave() }
  }

  // Runs on the worker thread, after any in-flight frame.
  private fun stopAndSave() {
    try {
      try {
        recorder.stop()
      } finally {
        recorder.release()
        surface.release()
        bitmap.recycle()
      }
      if (frames == 0) throw IOException("No frames were captured")
      val name =
          "blinkwing-" + SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date()) + ".mp4"
      val bytes = tmp.length()
      if (Build.VERSION.SDK_INT >= 29) {
        val resolver = activity.contentResolver
        val values =
            ContentValues().apply {
              put(MediaStore.MediaColumns.DISPLAY_NAME, name)
              put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4")
              put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Blinkwing")
              put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
        val uri =
            resolver.insert(
                MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
                ?: throw IOException("Gallery refused the file")
        resolver.openOutputStream(uri).use { out ->
          if (out == null) throw IOException("Gallery refused the file")
          tmp.inputStream().use { it.copyTo(out) }
        }
        values.clear()
        values.put(MediaStore.MediaColumns.IS_PENDING, 0)
        resolver.update(uri, values, null, null)
        tmp.delete()
        complete(Result.success(SavedVideo(uri.toString(), name, bytes)))
      } else {
        @Suppress("DEPRECATION")
        val dir =
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "Blinkwing")
        dir.mkdirs()
        val dest = File(dir, name)
        tmp.copyTo(dest, overwrite = true)
        tmp.delete()
        MediaScannerConnection.scanFile(activity, arrayOf(dest.absolutePath), arrayOf("video/mp4")) {
            _,
            uri: Uri? ->
          complete(Result.success(SavedVideo((uri ?: Uri.fromFile(dest)).toString(), name, bytes)))
        }
      }
    } catch (e: Exception) {
      tmp.delete()
      complete(Result.failure(e))
    }
  }

  private fun complete(r: Result<SavedVideo>) {
    done(r)
    thread.quitSafely()
  }
}
