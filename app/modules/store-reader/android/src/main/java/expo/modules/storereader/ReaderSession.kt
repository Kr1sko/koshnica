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
  const val MAX_MS = 60 * 60_000L // всички категории на Ф Клуб са стотици оферти

  var pkg: String? = null
    private set
  private var armedAt = 0L
  var screens = JSONArray()
    private set
  private val seen = HashSet<String>()
  private val inList = HashSet<String>() // само в текущия списък: един продукт може да е в две категории
  private var last = ""

  /** Обхождане на категориите. */
  val visited = HashSet<String>()
  val menu = HashSet<String>()
  val missed = LinkedHashSet<String>()
  private var cats = JSONArray()
  var complete = false
  var walked = false // приключило е (или менюто не се намери): „Чети“ вече чете само отворения екран

  val categories: Int
    get() = cats.length()

  val active: Boolean
    get() = pkg != null && SystemClock.elapsedRealtime() - armedAt < MAX_MS

  val lines: Int
    get() = seen.size

  fun arm(p: String) {
    pkg = p
    armedAt = SystemClock.elapsedRealtime()
    clear()
  }

  fun end() {
    pkg = null
    clear()
  }

  private fun clear() {
    screens = JSONArray()
    seen.clear()
    inList.clear()
    last = ""
    visited.clear()
    menu.clear()
    missed.clear()
    cats = JSONArray()
    complete = false
    walked = false
  }

  fun newList() = inList.clear()

  fun addCategory(name: String, steps: Int) {
    cats.put(JSONObject().put("t", name).put("lines", inList.size).put("steps", steps))
  }

  /** Добавя екрана, ако на него има нещо ново. Връща броя на новите надписи. */
  fun add(tree: JSONObject, texts: List<String>): Int {
    var fresh = 0
    for (t in texts) {
      // Без цифрите: иначе брояч „остават 03:22:11“ би изглеждал като ново съдържание до безкрай.
      val key = t.lowercase().filter { it.isLetter() }
      if (key.length < 3) continue
      seen.add(key)
      if (inList.add(key)) fresh++
    }
    // Записваме и екраните без нови имена: там може да се вижда цяла карта, която преди е била отрязана.
    val s = tree.toString()
    if (s != last) screens.put(tree)
    last = s
    return fresh
  }

  fun save(context: Context) {
    val p = pkg ?: return
    val out = JSONObject()
      .put("pkg", p)
      .put("at", System.currentTimeMillis())
      .put("lines", seen.size)
      .put("cats", cats)
      .put("missed", JSONArray(missed.toList()))
      .put("complete", complete)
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
