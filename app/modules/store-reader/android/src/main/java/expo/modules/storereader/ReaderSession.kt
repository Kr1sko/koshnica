package expo.modules.storereader

import android.content.Context
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Едно четене: от „Обнови“ в Инфлаченко до „Готово“. Извън него четецът не прави нищо.
 * Пази се извън услугата, защото системата може да я спре и пусне отново.
 */
object ReaderSession {
  const val MAX_MS = 15 * 60_000L

  var pkg: String? = null
    private set
  private var armedAt = 0L
  var screens = JSONArray()
    private set
  private val seen = HashSet<String>()

  val active: Boolean
    get() = pkg != null && SystemClock.elapsedRealtime() - armedAt < MAX_MS

  val lines: Int
    get() = seen.size

  fun arm(p: String) {
    pkg = p
    armedAt = SystemClock.elapsedRealtime()
    screens = JSONArray()
    seen.clear()
  }

  fun end() {
    pkg = null
    screens = JSONArray()
    seen.clear()
  }

  /** Добавя екрана, ако на него има нещо ново. Връща броя на новите надписи. */
  fun add(tree: JSONObject, texts: List<String>): Int {
    var fresh = 0
    for (t in texts) {
      // Без цифрите: иначе брояч „остават 03:22:11“ би изглеждал като ново съдържание до безкрай.
      val key = t.lowercase().filter { it.isLetter() }
      if (key.length >= 3 && seen.add(key)) fresh++
    }
    // Записваме и екраните без нови имена: там може да се вижда цяла карта, която преди е била отрязана.
    screens.put(tree)
    return fresh
  }

  fun save(context: Context) {
    val p = pkg ?: return
    val out = JSONObject()
      .put("pkg", p)
      .put("at", System.currentTimeMillis())
      .put("lines", seen.size)
      .put("screens", screens)
    val f = file(context, p)
    f.parentFile?.mkdirs()
    val tmp = File(f.path + ".tmp")
    tmp.writeText(out.toString())
    f.delete()
    tmp.renameTo(f)
  }

  fun file(context: Context, p: String) = File(File(context.filesDir, "storereader"), "$p.json")
}
