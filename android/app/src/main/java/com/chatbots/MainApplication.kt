package com.chatbots

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import io.invertase.notifee.NotifeePackage
import com.zxcpoiu.incallmanager.InCallManagerPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(InCallManagerPackage())
          add(NotifeePackage())
          add(SpeechPackage())
          add(ScreenshotPreventPackage())
          add(PdfFileOpenerPackage())
          add(PrescriptionPrintPackage())
          add(ReverseGeocoderPackage())
          add(SplashOverlayPackage())
          add(KeyboardInsetsPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
