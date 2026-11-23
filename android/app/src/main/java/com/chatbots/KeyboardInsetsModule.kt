package com.chatbots

import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewTreeObserver
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlin.math.abs

// Where the soft keyboard really is, for the chat composers.
//
// React Native sends keyboardDidShow once, at the moment the keyboard becomes
// visible. On slow phones (and the first open after launch) that moment falls
// while the keyboard is still sliding in, so the reported size is a few dp,
// and RN never sends the final one; it also never reports a height change
// while the keyboard stays open (emoji / clipboard panel). Screens then had to
// guess, and a wrong guess left the input under the keyboard or floating
// above it.
//
// This module reads the window's IME inset on every layout pass and again a
// little after each change, so it always ends on the settled value, and emits
// "keyboardInsets" { visible, top, height } in dp. `top` is the keyboard's top
// edge in screen coordinates (the window's own screen position is included,
// for phones whose window starts below the status bar).
class KeyboardInsetsModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

  private val handler = Handler(Looper.getMainLooper())
  private var attachedView: View? = null
  private var layoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null
  private var lastVisible: Boolean? = null
  private var lastTopPx = Int.MIN_VALUE
  private var lastHeightPx = Int.MIN_VALUE
  private val recheck = Runnable { check() }

  init {
    reactContext.addLifecycleEventListener(this)
  }

  override fun getName(): String = "KeyboardInsets"

  @ReactMethod
  fun start() {
    handler.post { attach() }
  }

  @ReactMethod
  fun getCurrent(promise: Promise) {
    handler.post {
      attach()
      val frame = measure()
      if (frame == null) promise.resolve(null) else promise.resolve(toMap(frame))
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Int) {}

  override fun onHostResume() {
    handler.post { attach() }
  }

  override fun onHostPause() {}

  override fun onHostDestroy() {
    handler.post { detach() }
  }

  override fun invalidate() {
    handler.post { detach() }
    reactContext.removeLifecycleEventListener(this)
    super.invalidate()
  }

  private fun attach() {
    val decor = reactContext.currentActivity?.window?.decorView ?: return
    if (attachedView === decor) return
    detach()
    val listener = ViewTreeObserver.OnGlobalLayoutListener { check() }
    decor.viewTreeObserver.addOnGlobalLayoutListener(listener)
    attachedView = decor
    layoutListener = listener
    lastVisible = null
    check()
  }

  private fun detach() {
    handler.removeCallbacks(recheck)
    val view = attachedView
    val listener = layoutListener
    if (view != null && listener != null && view.viewTreeObserver.isAlive) {
      view.viewTreeObserver.removeOnGlobalLayoutListener(listener)
    }
    attachedView = null
    layoutListener = null
  }

  private data class Frame(val visible: Boolean, val topPx: Int, val heightPx: Int)

  private fun measure(): Frame? {
    val decor = attachedView ?: return null
    val insets = ViewCompat.getRootWindowInsets(decor) ?: return null
    val visible = insets.isVisible(WindowInsetsCompat.Type.ime())
    val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
    val location = IntArray(2)
    decor.getLocationOnScreen(location)
    val windowBottom = location[1] + decor.height
    return Frame(visible, windowBottom - imeBottom, imeBottom)
  }

  private fun check() {
    val frame = measure() ?: return
    val changed = frame.visible != lastVisible ||
      abs(frame.topPx - lastTopPx) > 1 ||
      abs(frame.heightPx - lastHeightPx) > 1
    if (!changed) return
    lastVisible = frame.visible
    lastTopPx = frame.topPx
    lastHeightPx = frame.heightPx
    emit(frame)
    // The inset can keep moving while the keyboard slides in without another
    // layout pass; look again so the last value sent is the settled one.
    handler.removeCallbacks(recheck)
    handler.postDelayed(recheck, 150)
    handler.postDelayed(recheck, 400)
    handler.postDelayed(recheck, 900)
  }

  private fun toMap(frame: Frame): WritableMap {
    val density = reactContext.resources.displayMetrics.density
    return Arguments.createMap().apply {
      putBoolean("visible", frame.visible)
      putDouble("top", (frame.topPx / density).toDouble())
      putDouble("height", (frame.heightPx / density).toDouble())
    }
  }

  private fun emit(frame: Frame) {
    if (!reactContext.hasActiveReactInstance()) return
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("keyboardInsets", toMap(frame))
  }
}
