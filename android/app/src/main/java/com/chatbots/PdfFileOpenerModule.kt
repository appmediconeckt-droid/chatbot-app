package com.chatbots

import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.Base64
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream

class PdfFileOpenerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "PdfFileOpener"

  @ReactMethod
  fun open(filePath: String, promise: Promise) {
    try {
      val file = File(filePath.removePrefix("file://"))
      if (!file.exists()) {
        promise.reject("PDF_NOT_FOUND", "Prescription file was not found.")
        return
      }

      val uri = FileProvider.getUriForFile(
        reactContext,
        "${reactContext.packageName}.fileprovider",
        file,
      )

      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/pdf")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      reactContext.startActivity(Intent.createChooser(intent, "Open prescription").apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      })
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("PDF_OPEN_FAILED", error.message, error)
    }
  }

  // Opens any file this app stored (staff documents: PDF, images, Word) in
  // the user's viewer app, e.g. openFile("/data/.../files/x.jpg", "image/jpeg").
  @ReactMethod
  fun openFile(filePath: String, mimeType: String?, promise: Promise) {
    try {
      val file = File(filePath.removePrefix("file://"))
      if (!file.exists()) {
        promise.reject("FILE_NOT_FOUND", "The file was not found on this device.")
        return
      }

      val uri = FileProvider.getUriForFile(
        reactContext,
        "${reactContext.packageName}.fileprovider",
        file,
      )

      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, if (mimeType.isNullOrBlank()) "*/*" else mimeType)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      reactContext.startActivity(Intent.createChooser(intent, "Open document").apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      })
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("FILE_OPEN_FAILED", error.message, error)
    }
  }

  // Saves a PNG directly into the public Downloads collection. MediaStore is
  // required on Android 10+; writing RNFS.DownloadDirectoryPath directly is
  // rejected by scoped storage on some devices, including newer ColorOS builds.
  @ReactMethod
  fun saveImageToDownloads(base64: String, fileName: String, promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      promise.reject("DOWNLOAD_UNSUPPORTED", "Use the legacy storage path on this Android version.")
      return
    }

    var uri: android.net.Uri? = null
    try {
      val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "-").ifBlank { "qr-code.png" }
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
        put(MediaStore.Downloads.MIME_TYPE, "image/png")
        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val resolver = reactContext.contentResolver
      uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        ?: throw IllegalStateException("Could not create a Downloads file.")
      val bytes = Base64.decode(base64, Base64.DEFAULT)
      resolver.openOutputStream(uri)?.use { it.write(bytes) }
        ?: throw IllegalStateException("Could not open the Downloads file.")
      val ready = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
      resolver.update(uri, ready, null, null)
      promise.resolve(uri.toString())
    } catch (error: Exception) {
      uri?.let { reactContext.contentResolver.delete(it, null, null) }
      promise.reject("DOWNLOAD_SAVE_FAILED", error.message, error)
    }
  }

  private fun opt(map: ReadableMap, key: String): String =
    if (map.hasKey(key) && !map.isNull(key)) map.getString(key) ?: "" else ""

  private fun parseColor(value: String, fallback: Int): Int =
    try { if (value.isBlank()) fallback else Color.parseColor(value) } catch (_: Exception) { fallback }

  // Centred, wrapped text block; returns its height.
  private fun drawCentered(canvas: Canvas, text: String, paint: TextPaint, width: Int, top: Float, maxLines: Int): Float {
    if (text.isBlank()) return 0f
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(Layout.Alignment.ALIGN_CENTER)
      .setMaxLines(maxLines)
      .setEllipsize(TextUtils.TruncateAt.END)
      .build()
    canvas.save()
    canvas.translate((canvas.width - width) / 2f, top)
    layout.draw(canvas)
    canvas.restore()
    return layout.height.toFloat()
  }

  private fun createQrCardFile(options: ReadableMap): File {
    val qrFile = File(opt(options, "qrPath").removePrefix("file://"))
    val qr = BitmapFactory.decodeFile(qrFile.absolutePath)
    if (qr == null) throw IllegalStateException("The QR image could not be read.")
    try {
      val from = parseColor(opt(options, "gradientFrom"), Color.parseColor("#0F766E"))
      val to = parseColor(opt(options, "gradientTo"), Color.parseColor("#14B8A6"))
      val accent = from
      val ink = Color.parseColor("#0F172A")
      val muted = Color.parseColor("#64748B")

      val w = 1080
      val h = 1600
      val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      canvas.drawColor(Color.parseColor("#F1F5F9"))

      // Header
      val headerH = 548f
      val header = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(0f, 0f, w.toFloat(), 0f, from, to, Shader.TileMode.CLAMP)
      }
      canvas.drawRect(0f, 0f, w.toFloat(), headerH, header)

      val logoFile = File(opt(options, "logoPath").removePrefix("file://"))
      val logo = if (logoFile.isFile) BitmapFactory.decodeFile(logoFile.absolutePath) else null
      if (logo != null) {
        val logoWidth = 216f
        val logoHeight = 160f
        val logoTop = 36f
        val logoRect = RectF((w - logoWidth) / 2f, logoTop, (w + logoWidth) / 2f, logoTop + logoHeight)
        val logoBackground = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
        canvas.drawRoundRect(logoRect, 24f, 24f, logoBackground)
        val scale = minOf((logoWidth - 20f) / logo.width, (logoHeight - 20f) / logo.height)
        val scaledWidth = logo.width * scale
        val scaledHeight = logo.height * scale
        val destination = RectF(
          (w - scaledWidth) / 2f,
          logoTop + (logoHeight - scaledHeight) / 2f,
          (w + scaledWidth) / 2f,
          logoTop + (logoHeight + scaledHeight) / 2f,
        )
        canvas.drawBitmap(logo, null, destination, Paint(Paint.ANTI_ALIAS_FLAG).apply { isFilterBitmap = true })
      }
      val title = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE; textSize = 62f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      }
      var y = 220f
      y += drawCentered(canvas, opt(options, "clinicName"), title, w - 140, y, 2) + 14f
      val sub = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; alpha = 230; textSize = 38f }
      drawCentered(canvas, opt(options, "doctorName"), sub, w - 140, 314f, 1)

      // QR box overlapping the header, with a soft shadow.
      val box = 800f
      val boxLeft = (w - box) / 2f
      val boxTop = 402f
      val boxRect = RectF(boxLeft, boxTop, boxLeft + box, boxTop + box)
      val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        setShadowLayer(28f, 0f, 10f, Color.argb(60, 15, 23, 42))
      }
      canvas.drawRoundRect(boxRect, 44f, 44f, shadow)
      val frame = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = 6f; color = accent
      }
      canvas.drawRoundRect(RectF(boxRect.left + 26f, boxRect.top + 26f, boxRect.right - 26f, boxRect.bottom - 26f), 30f, 30f, frame)
      val qrSize = 680
      // Nearest-neighbour scaling keeps the modules sharp for scanners.
      val scaled = Bitmap.createScaledBitmap(qr, qrSize, qrSize, false)
      canvas.drawBitmap(scaled, boxLeft + (box - qrSize) / 2f, boxTop + (box - qrSize) / 2f, null)

      // Room pill
      y = boxRect.bottom + 48f
      val room = opt(options, "room")
      if (room.isNotBlank()) {
        val pillText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
          color = accent; textSize = 36f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val label = "Room $room"
        val tw = pillText.measureText(label)
        val pill = RectF((w - tw) / 2f - 34f, y, (w + tw) / 2f + 34f, y + 64f)
        val pillBg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(28, Color.red(accent), Color.green(accent), Color.blue(accent)) }
        canvas.drawRoundRect(pill, 32f, 32f, pillBg)
        canvas.drawText(label, (w - tw) / 2f, y + 45f, pillText)
        y += 64f + 34f
      }

      val caption = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = ink; textSize = 48f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      }
      y += drawCentered(canvas, opt(options, "caption"), caption, w - 140, y, 2) + 14f
      val hint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = muted; textSize = 34f }
      drawCentered(canvas, opt(options, "hint"), hint, w - 160, y, 2)

      // Footer
      val footerTop = h - 80f
      val line = Paint().apply { color = Color.parseColor("#E2E8F0"); strokeWidth = 2f }
      canvas.drawLine(80f, footerTop, w - 80f, footerTop, line)
      val footer = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = muted; textSize = 30f }
      drawCentered(canvas, opt(options, "footer"), footer, w - 160, footerTop + 28f, 1)

      val dir = File(reactContext.cacheDir, "shared").apply { mkdirs() }
      val name = opt(options, "fileName").ifBlank { "clinic-qr" }.replace(Regex("[^A-Za-z0-9_-]+"), "-")
      val out = File(dir, "$name.png")
      FileOutputStream(out).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
      if (scaled !== qr) scaled.recycle()
      logo?.recycle()
      qr.recycle()
      bitmap.recycle()

      return out
    } catch (error: Exception) {
      qr.recycle()
      throw error
    }
  }

  @ReactMethod
  fun createQrCard(options: ReadableMap, promise: Promise) {
    try {
      promise.resolve(createQrCardFile(options).absolutePath)
    } catch (error: Exception) {
      promise.reject("QR_CARD_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun shareQrCard(options: ReadableMap, promise: Promise) {
    try {
      val out = createQrCardFile(options)

      val uri = FileProvider.getUriForFile(reactContext, "${reactContext.packageName}.fileprovider", out)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "image/png"
        putExtra(Intent.EXTRA_STREAM, uri)
        val message = opt(options, "message")
        if (message.isNotBlank()) putExtra(Intent.EXTRA_TEXT, message)
        clipData = ClipData.newRawUri("", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      // targetPackage/targetClass come from the in-app share sheet
      // (getShareTargets): open that app directly. Apps picked in the system
      // share sheet open as a half-screen floating window on ColorOS; a direct
      // launch opens them full screen. Without a target → system share sheet.
      val targetPackage = opt(options, "targetPackage")
      val targetClass = opt(options, "targetClass")
      val launch = if (targetPackage.isNotBlank() && targetClass.isNotBlank()) {
        send.setClassName(targetPackage, targetClass)
      } else {
        Intent.createChooser(send, opt(options, "title").ifBlank { "Share QR" }).apply {
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      }
      // Launch from the current Activity (like RN's Share.share), not the app
      // context with NEW_TASK.
      val activity = reactContext.currentActivity
      if (activity != null) {
        activity.startActivity(launch)
      } else {
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactContext.startActivity(launch)
      }
      promise.resolve(out.absolutePath)
    } catch (error: Exception) {
      promise.reject("QR_SHARE_FAILED", error.message, error)
    }
  }

  // Shares plain text (a link with a line about it). Same launch rule as
  // shareQrCard: a target picked in the in-app share sheet opens directly,
  // full screen (ColorOS opens apps picked in the system sheet as a small
  // floating window); without a target → the system share sheet.
  @ReactMethod
  fun shareText(options: ReadableMap, promise: Promise) {
    try {
      val title = opt(options, "title")
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, opt(options, "message"))
        if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
      }
      val targetPackage = opt(options, "targetPackage")
      val targetClass = opt(options, "targetClass")
      val launch = if (targetPackage.isNotBlank() && targetClass.isNotBlank()) {
        send.setClassName(targetPackage, targetClass)
      } else {
        Intent.createChooser(send, title.ifBlank { "Share" })
      }
      val activity = reactContext.currentActivity
      if (activity != null) {
        activity.startActivity(launch)
      } else {
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactContext.startActivity(launch)
      }
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("TEXT_SHARE_FAILED", error.message, error)
    }
  }

  // Apps that accept a shared image, for the in-app share sheet: label, the
  // app's name, package/class to launch, and the icon as a PNG data URL.
  // Common chat apps first, the rest alphabetically.
  @ReactMethod
  fun getShareTargets(mimeType: String, promise: Promise) {
    try {
      val pm = reactContext.packageManager
      val intent = Intent(Intent.ACTION_SEND).apply { type = mimeType.ifBlank { "image/png" } }
      val found: List<ResolveInfo> = if (Build.VERSION.SDK_INT >= 33) {
        pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0L))
      } else {
        @Suppress("DEPRECATION")
        pm.queryIntentActivities(intent, 0)
      }
      val priority = listOf(
        "com.whatsapp", "com.whatsapp.w4b", "com.instagram.android", "org.telegram.messenger",
        "com.facebook.orca", "com.facebook.katana", "com.google.android.gm", "com.google.android.apps.messaging",
      )
      val rank = { info: ResolveInfo -> priority.indexOf(info.activityInfo.packageName).let { if (it < 0) Int.MAX_VALUE else it } }
      val sorted = found
        .filter { it.activityInfo.packageName != reactContext.packageName }
        .sortedWith(compareBy<ResolveInfo>({ rank(it) }, { it.loadLabel(pm).toString().lowercase() }))
      val result = Arguments.createArray()
      for (info in sorted) {
        val item = Arguments.createMap()
        item.putString("label", info.loadLabel(pm).toString())
        item.putString("appLabel", info.activityInfo.applicationInfo.loadLabel(pm).toString())
        item.putString("packageName", info.activityInfo.packageName)
        item.putString("className", info.activityInfo.name)
        item.putString("icon", drawableToDataUrl(info.loadIcon(pm)))
        result.pushMap(item)
      }
      promise.resolve(result)
    } catch (error: Exception) {
      promise.reject("SHARE_TARGETS_FAILED", error.message, error)
    }
  }

  private fun drawableToDataUrl(drawable: Drawable): String {
    val size = 96
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, size, size)
    drawable.draw(Canvas(bitmap))
    val out = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
    bitmap.recycle()
    return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  }
}
