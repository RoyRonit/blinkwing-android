package com.blinkwing.game.blink

import android.annotation.SuppressLint
import android.util.Size
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.facebook.react.bridge.Arguments
import com.facebook.react.uimanager.ThemedReactContext
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetector
import com.google.mlkit.vision.face.FaceDetectorOptions
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Front camera preview (bottom half of the screen) + on-device blink detection.
 * Every analysed frame sends "BlinkwingEye" { face, score } to JS, where
 * score = 1 - average eye-open probability from ML Kit (0 = open, 1 = shut).
 * The preview uses a TextureView so the window recorder can capture it.
 */
@SuppressLint("ViewConstructor")
class BlinkCameraView(private val reactContext: ThemedReactContext) : FrameLayout(reactContext) {

  private val preview =
      PreviewView(reactContext).apply {
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        scaleType = PreviewView.ScaleType.FILL_CENTER
        layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      }
  private var provider: ProcessCameraProvider? = null
  private var executor: ExecutorService? = null
  private var detector: FaceDetector? = null
  private var started = false

  init {
    addView(preview)
  }

  // React Native lays out its own views only; native children need a manual pass.
  private val measureAndLayout = Runnable {
    measure(
        MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
        MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
    )
    layout(left, top, right, bottom)
  }

  override fun requestLayout() {
    super.requestLayout()
    post(measureAndLayout)
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    post(measureAndLayout)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    start()
  }

  override fun onDetachedFromWindow() {
    stop()
    super.onDetachedFromWindow()
  }

  private fun start() {
    if (started) return
    val owner = reactContext.currentActivity as? LifecycleOwner
    if (owner == null) {
      emitError("Blinkwing isn't in front")
      return
    }
    started = true
    val exec = Executors.newSingleThreadExecutor()
    executor = exec
    val det =
        FaceDetection.getClient(
            FaceDetectorOptions.Builder()
                .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
                .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_ALL)
                .setMinFaceSize(0.2f)
                .build())
    detector = det
    val future = ProcessCameraProvider.getInstance(reactContext)
    future.addListener(
        {
          try {
            if (!started) return@addListener
            val p = future.get()
            provider = p
            val previewUseCase =
                Preview.Builder().build().also { it.setSurfaceProvider(preview.surfaceProvider) }
            val analysis =
                ImageAnalysis.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setResolutionStrategy(
                                ResolutionStrategy(
                                    Size(640, 480),
                                    ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                            .build())
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
            analysis.setAnalyzer(exec) { proxy -> analyze(det, proxy) }
            p.unbindAll()
            p.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, previewUseCase, analysis)
          } catch (e: Exception) {
            emitError(e.message ?: "camera failed")
          }
        },
        ContextCompat.getMainExecutor(reactContext))
  }

  fun stop() {
    if (!started) return
    started = false
    try {
      provider?.unbindAll()
    } catch (_: Exception) {}
    provider = null
    executor?.shutdown()
    executor = null
    detector?.close()
    detector = null
  }

  @OptIn(ExperimentalGetImage::class)
  private fun analyze(det: FaceDetector, proxy: ImageProxy) {
    val media = proxy.image
    if (media == null || !started) {
      proxy.close()
      return
    }
    val input = InputImage.fromMediaImage(media, proxy.imageInfo.rotationDegrees)
    det.process(input)
        .addOnSuccessListener { faces ->
          val face = faces.maxByOrNull { it.boundingBox.width() * it.boundingBox.height() }
          val l = face?.leftEyeOpenProbability
          val r = face?.rightEyeOpenProbability
          val map = Arguments.createMap()
          if (l != null && r != null) {
            map.putBoolean("face", true)
            map.putDouble("score", 1.0 - (l + r) / 2.0)
          } else {
            map.putBoolean("face", false)
            map.putDouble("score", 0.0)
          }
          emit("BlinkwingEye", map)
        }
        .addOnCompleteListener { proxy.close() }
  }

  private fun emit(name: String, map: com.facebook.react.bridge.WritableMap) {
    try {
      reactContext.reactApplicationContext.emitDeviceEvent(name, map)
    } catch (_: Exception) {}
  }

  private fun emitError(msg: String) {
    val map = Arguments.createMap()
    map.putString("message", msg)
    emit("BlinkwingCameraError", map)
  }
}
