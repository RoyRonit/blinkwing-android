package com.blinkwing.game.blink

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext

class BlinkCameraViewManager : SimpleViewManager<BlinkCameraView>() {
  override fun getName(): String = "BlinkCameraView"

  override fun createViewInstance(reactContext: ThemedReactContext): BlinkCameraView =
      BlinkCameraView(reactContext)

  override fun onDropViewInstance(view: BlinkCameraView) {
    view.stop()
    super.onDropViewInstance(view)
  }
}
