package expo.modules.storereader

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Връзката между екрана „Моите приложения“ (JS) и четеца (StoreReaderService). */
class StoreReaderModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "Няма контекст" }

  override fun definition() = ModuleDefinition {
    Name("StoreReader")

    /** Разрешил ли е потребителят четеца в Настройки → Достъпност. */
    Function("isEnabled") {
      val me = ComponentName(context, StoreReaderService::class.java)
      val on = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
      on.split(':').any { ComponentName.unflattenFromString(it) == me }
    }

    /** Кои от позволените приложения са инсталирани. */
    Function("installed") {
      StoreReaderService.ALLOWED.filter { context.packageManager.getLaunchIntentForPackage(it) != null }
    }

    Function("openAccessibilitySettings") {
      open(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
    }

    /** Там се разрешават „ограничените настройки“ за приложения, които не са от Google Play. */
    Function("openAppInfo") {
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    }

    /** Отваря приложението на магазина и показва лентата „Чети“. */
    Function("start") { pkg: String, web: Int ->
      val launch = if (pkg in StoreReaderService.ALLOWED) context.packageManager.getLaunchIntentForPackage(pkg) else null
      if (launch == null) {
        false
      } else {
        ReaderSession.arm(pkg, web)
        StoreReaderService.instance?.sessionStarted()
        open(launch)
        true
      }
    }

    /** Приложенията, от които има прочетено, но още необработено. */
    Function("pending") {
      StoreReaderService.ALLOWED.filter { ReaderSession.file(context, it).exists() }
    }

    AsyncFunction("read") { pkg: String ->
      if (pkg !in StoreReaderService.ALLOWED) return@AsyncFunction null
      val f = ReaderSession.file(context, pkg)
      if (f.exists()) f.readText() else null
    }

    Function("clear") { pkg: String ->
      if (pkg in StoreReaderService.ALLOWED) ReaderSession.file(context, pkg).delete() else false
    }
  }

  private fun open(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
