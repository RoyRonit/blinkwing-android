package com.blinkwing.game.blink

import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class BlinkwingModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  companion object {
    const val NAME = "Blinkwing"
  }

  private var recorder: WindowRecorder? = null

  override fun getName(): String = NAME

  // Required by NativeEventEmitter on the JS side.
  @ReactMethod fun addListener(eventName: String) {}

  @ReactMethod fun removeListeners(count: Double) {}

  @ReactMethod
  fun recordScreen(durationMs: Double, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "Blinkwing isn't in front")
      return
    }
    if (recorder != null) {
      promise.reject("busy", "Already recording")
      return
    }
    activity.runOnUiThread {
      try {
        val r =
            WindowRecorder(activity, durationMs.toLong()) { result ->
              recorder = null
              result.fold(
                  { v ->
                    val map = Arguments.createMap()
                    map.putString("uri", v.uri)
                    map.putString("name", v.name)
                    map.putDouble("bytes", v.bytes.toDouble())
                    promise.resolve(map)
                  },
                  { e -> promise.reject("record_failed", e.message ?: "Recording failed", e) })
            }
        recorder = r
        r.start()
      } catch (e: Exception) {
        recorder = null
        promise.reject("record_failed", e.message ?: "Recording failed", e)
      }
    }
  }

  @ReactMethod
  fun shareVideo(uri: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "Blinkwing isn't in front")
      return
    }
    try {
      val send =
          Intent(Intent.ACTION_SEND)
              .setType("video/mp4")
              .putExtra(Intent.EXTRA_STREAM, Uri.parse(uri))
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      activity.startActivity(Intent.createChooser(send, "Share your Blinkwing run"))
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("share_failed", e.message ?: "Share failed", e)
    }
  }

  @ReactMethod
  fun openVideo(uri: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "Blinkwing isn't in front")
      return
    }
    try {
      val view =
          Intent(Intent.ACTION_VIEW)
              .setDataAndType(Uri.parse(uri), "video/mp4")
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      activity.startActivity(view)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("open_failed", e.message ?: "No video player", e)
    }
  }
}
