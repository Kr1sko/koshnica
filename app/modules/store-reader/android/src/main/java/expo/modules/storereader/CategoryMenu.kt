package expo.modules.storereader

import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Екранът „Брошура“ на Ф Клуб е меню с категории, а офертите са вътре във всяка. Тук се разпознава менюто
 * и кои надписи в него са категории. Четецът натиска само тях, таба „Брошура“ и „назад“ — нищо друго.
 */
object CategoryMenu {
  private val APPS = setOf("com.fantastico.fclub", "bg.koshnica.testshop")
  private val KNOWN = listOf(
    "Готови храни", "Замразени храни", "Месни продукти и риба", "Млечни продукти и яйца", "Напитки",
    "Козметика/лична грижа", "За дома и офиса", "Основни храни и консерви", "Плодове и зеленчуци",
    "Био и специализирани храни", "Хлебни изделия", "Храни за животни", "За бебето и детето", "Сладко и солено",
  ).map { key(it) }.toSet()
  private val TAB = key("Брошура")
  private const val MIN_KNOWN = 4
  private const val MAX_NODES = 4000

  private val PRICE = Regex("""\d\s?[.,]\s?\d{2}(?!\d)|\d\s*(?:€|лв)|€\s*\d|\d\s*%""")
  /** Никога не се натискат, дори да изглеждат като категория. */
  private val DENY = Regex("активир|ваучер|купи|поръч|плати|плащ|изтри|изход|профил|вход|настройк|мисии|начало|брошур|сподел|добави|регистр|приемам|съглас", RegexOption.IGNORE_CASE)

  fun supports(pkg: String?) = pkg in APPS

  fun key(s: String) = s.lowercase().filter { it.isLetter() }

  class Tile(val label: String, val box: Rect, val clickable: AccessibilityNodeInfo?) {
    val key = key(label)
  }

  class Look(
    /** Категориите на екрана; null, ако отпред не е менюто. */
    val tiles: List<Tile>?,
    val priced: Boolean,
    /** Надписите без цифрите — за да се познае, че екранът се е сменил. */
    val sig: Set<String>,
    val tab: Tile?,
    /** За дневника: надписите, които не са приети за категории. */
    val others: List<String>,
  )

  private class Entry(val text: String, val node: AccessibilityNodeInfo, val box: Rect, val order: Int) {
    val key = key(text)
  }

  /** @param learned категории, видени по-рано в същото четене (менюто може да има и непознати нам). */
  fun look(root: AccessibilityNodeInfo, screenHeight: Int, learned: Set<String>): Look {
    val all = ArrayList<Entry>()
    var nodes = 0
    // Дали е на екрана смятаме сами: за Android надпис зад нашата лента може да е „невидим“, а последният ред на менюто е точно там.
    fun visit(n: AccessibilityNodeInfo, depth: Int, clip: Rect) {
      if (++nodes > MAX_NODES || depth > 60 || n.isPassword || n.isEditable) return
      val s = (n.text?.toString()?.trim()).orEmpty().ifEmpty { n.contentDescription?.toString()?.trim().orEmpty() }
      val box = Rect().also { n.getBoundsInScreen(it) }
      if (s.isNotEmpty() && !box.isEmpty && Rect.intersects(box, clip)) all.add(Entry(s, n, box, all.size))
      val inner = if (n.isScrollable) Rect(clip).also { if (!it.intersect(box)) it.setEmpty() } else clip
      for (i in 0 until n.childCount) n.getChild(i)?.let { visit(it, depth + 1, inner) }
    }
    visit(root, 0, Rect().also { root.getBoundsInScreen(it) })

    val known = all.filter { it.key in KNOWN || it.key in learned }
    val last = known.maxOfOrNull { it.order } ?: -1
    // Предишният екран може да стои отдолу. По-късните надписи са отгоре: цена след категориите = списък с оферти.
    val priced = all.any { it.order > last && PRICE.containsMatchIn(it.text) }
    val isMenu = !priced && known.distinctBy { it.key }.size >= MIN_KNOWN
    val tab = all.lastOrNull { it.key == TAB && it.box.centerY() > screenHeight * 0.75 }
      ?.let { Tile(it.text, it.box, clickable(it.node, screenHeight)) }
    val tiles = if (isMenu) tiles(all, known, screenHeight) else null
    val taken = tiles.orEmpty().map { it.key }.toSet()
    val others = all.filter { it.key !in taken }.map { e ->
      "${e.text.take(30)}@${e.box.left},${e.box.top} ${clickable(e.node, screenHeight)?.let { width(it) }}"
    }
    return Look(tiles, priced, all.map { it.key }.toSet(), tab, others)
  }

  /** Познатите категории и съседите им със същата форма и подравняване. */
  private fun tiles(all: List<Entry>, known: List<Entry>, screenHeight: Int): List<Tile> {
    val widths = known.mapNotNull { e -> clickable(e.node, screenHeight)?.let { width(it) } }
    val out = LinkedHashMap<String, Tile>()
    for (e in all) {
      if (e.key.length < 3 || e.text.length > 60 || e.text.any { it.isDigit() } || DENY.containsMatchIn(e.text)) continue
      val click = clickable(e.node, screenHeight)
      val sure = known.any { it.key == e.key }
      val aligned = known.any { Math.abs(it.box.left - e.box.left) <= 12 && e.box.height() <= it.box.height() * 2.5 }
      val sameTile = if (widths.isEmpty()) click == null else click != null && widths.any { Math.abs(it - width(click)) <= it * 0.06 }
      if (!sure && !(aligned && sameTile)) continue
      if (e.key !in out) out[e.key] = Tile(e.text, e.box, click)
    }
    return out.values.sortedWith(compareBy({ it.box.top }, { it.box.left }))
  }

  private fun width(n: AccessibilityNodeInfo) = Rect().also { n.getBoundsInScreen(it) }.width()

  private fun clickable(node: AccessibilityNodeInfo, screenHeight: Int): AccessibilityNodeInfo? {
    var n: AccessibilityNodeInfo? = node
    repeat(6) {
      val c = n ?: return null
      if (c.isScrollable) return null
      if (c.isClickable) {
        val h = Rect().also { c.getBoundsInScreen(it) }.height()
        return if (h < screenHeight * 0.35) c else null
      }
      n = c.parent
    }
    return null
  }
}
