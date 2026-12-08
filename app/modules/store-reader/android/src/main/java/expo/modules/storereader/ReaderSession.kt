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
  /** Колко оферти от сайта на веригата вече ги има: тогава брошурите (снимки) не се разлистват. */
  var web = 0
    private set
  var screens = JSONArray()
    private set
  private val seen = HashSet<String>()
  private val inList = HashSet<String>() // само в текущия списък: един продукт може да е в две категории
  private var last = ""

  /** Обхождане: прочетените места като път („брошура/напитки/вода“), за да продължи след „Стоп“. */
  val visited = HashSet<String>()
  val missed = LinkedHashSet<String>()
  /** Не се отвориха от първия път: път → (име, брой опити). Опитват се пак накрая. */
  val failed = LinkedHashMap<String, Pair<String, Int>>()
  private val trace = ArrayList<String>() // какво е правил четецът, за „Изпрати проба“
  val images = LinkedHashSet<String>() // само снимки, без текст
  val sections = HashSet<String>() // видените входове, и тези, които ги има само на началния екран
  var opens = 0
  private var cats = JSONArray()
  var complete = false
  var walked = false // приключило е (или няма познат раздел): „Чети“ вече чете само отворения екран

  val categories: Int
    get() = cats.length()

  val active: Boolean
    get() = pkg != null && SystemClock.elapsedRealtime() - armedAt < MAX_MS

  val lines: Int
    get() = seen.size

  fun arm(p: String, webOffers: Int) {
    pkg = p
    web = webOffers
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
    missed.clear()
    failed.clear()
    trace.clear()
    images.clear()
    sections.clear()
    opens = 0
    cats = JSONArray()
    complete = false
    walked = false
  }

  fun note(s: String) {
    if (trace.size < 400) trace.add("${(SystemClock.elapsedRealtime() - armedAt) / 1000}s ${s.take(400)}")
  }

  fun newList() = inList.clear()

  val linesInList: Int
    get() = inList.size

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
      .put("images", JSONArray(images.toList()))
      .put("complete", complete)
      .put("trace", JSONArray(trace))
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
