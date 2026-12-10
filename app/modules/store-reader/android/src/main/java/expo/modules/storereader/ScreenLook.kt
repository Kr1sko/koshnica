package expo.modules.storereader

import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Какво има на екрана: меню с плочки (категории, брошури), списък с цени или нещо друго — по подредбата, а не по
 * заучени имена, защото всяко приложение е различно.
 *
 * Четецът натиска само: разделите с имена от SECTIONS, плочките в менютата под тях (без DENY) и „назад“.
 */
object ScreenLook {
  /** Входовете към офертите. Името трябва да съвпада цяло. */
  private val SECTIONS = listOf(
    "Брошура", "Брошури", "Седмична брошура", "Актуални брошури", "Онлайн брошура", "Листовка", "Каталог", "Каталози",
    "Оферти", "Актуални оферти", "Всички оферти", "Седмични оферти", "Промоции", "Промо", "Намаления",
    "Offers", "All offers", "Leaflet", "Leaflets", "Brochure", "Brochures", "Flyer", "Flyers", "Catalogue", "Catalogues", "Promotions",
    "Купони", "Моите купони", "Ваучери", "Моите ваучери", "Coupons", "My coupons", "Vouchers", "My vouchers",
  ).map { key(it) }
  /** Там плочките са самите купони: само се четат, не се отварят — да не се активира или похарчи нещо. */
  private val READ_ONLY = Regex("купон|ваучер|coupon|voucher")
  /** Никога не се натискат, дори да изглеждат като категория. */
  private val DENY = Regex(
    "активир|ваучер|купон|купи|поръч|плати|плащ|изтри|изход|излез|профил|вход|влез|настройк|мисии|мисия|игра|точки|спечел|сподел|" +
      "добави|регистр|приемам|съглас|разреши|обади|контакт|помощ|кариери|магазини|моите любими|^любими$|списък|количка|портфейл|" +
      "activat|voucher|coupon|log ?out|log ?in|profile|account|setting|mission|shopping list|" +
      "\\b(?:buy|order|pay|delete|sign|game|points|share|add|register|accept|agree|allow|call|contact|help|careers?|stores?|favou?rites?|cart|wallet)\\b",
    RegexOption.IGNORE_CASE,
  )
  /** Категориите на Ф Клуб: ако приложението не казва кое се натиска, поне тях ги познаваме по име. */
  private val KNOWN = listOf(
    "Готови храни", "Замразени храни", "Месни продукти и риба", "Млечни продукти и яйца", "Напитки",
    "Козметика/лична грижа", "За дома и офиса", "Основни храни и консерви", "Плодове и зеленчуци",
    "Био и специализирани храни", "Хлебни изделия", "Храни за животни", "За бебето и детето", "Сладко и солено",
  ).map { key(it) }.toSet()

  /** Иконите горе („назад“, „затвори“): не са подкатегории, дори да са на един ред. */
  private val ICON = Regex("^(?:назад|navigate up|back|затвори|close|още опции|more options|търсене|търси|search|филтри?|филтрирай|сортирай|filter|sort)$", RegexOption.IGNORE_CASE)
  /** Отваря целия ред на подкатегория („Виж всички“ до заглавието ѝ). */
  private val SEE_ALL = Regex(
    """^(?:(?:виж|покажи|разгледай)\s+(?:всички|всичко|още)|(?:see|view|show)\s+all|всички\s*[›>→])[\s›>→]*(?:\(\d+\))?[\s›>→]*$""",
    RegexOption.IGNORE_CASE,
  )
  /** Бутонът в края на списъка, който зарежда още продукти. */
  private val MORE = Regex("""^(?:(?:зареди|покажи)\s+(?:още|повече)(?:\s+(?:продукти|оферти))?|(?:load|show)\s+more|още\s+(?:продукти|оферти))$""", RegexOption.IGNORE_CASE)

  // „03.12“ е и дата, затова число с точка се брои за цена само с валута до него.
  private val PRICE = Regex("""\d\s*(?:€|лв|eur)|€\s*\d|\d\s*%|^\d{1,3},\d{2}$|^(?:€|лв\.?)$""", RegexOption.IGNORE_CASE)
  /** „2-3 / 66“, „стр. 4 от 20“, „Page 5“: при страници-снимки само това се сменя. */
  private val PAGE = Regex(
    """^\s*(?:стр(?:аница|\.)?\s*|page\s*)?\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*(?:/|от|of)\s*\d{1,3}\s*$|(?:page|position is|страница|стр\.)\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?(?!\d)""",
    RegexOption.IGNORE_CASE,
  )
  /** Бутонът за разлистване, ако плъзгането не помага. Името трябва да съвпада цяло. */
  private val NEXT = setOf("nextpage", "следващастраница", "следваща")
  private val DATE = Regex("""\d{1,2}\s*\.\s*\d{1,2}""")
  private const val MAX_NODES = 4000

  fun key(s: String) = s.lowercase().filter { it.isLetter() }

  private val BROCHURE = Regex("брошур|листовк|катало[гз]|leaflet|brochure|flyer|catalog")
  fun brochure(label: String) = BROCHURE.containsMatchIn(label.lowercase())

  fun readOnly(label: String) = READ_ONLY.containsMatchIn(label.lowercase())

  class Tile(val label: String, val box: Rect, val clickable: AccessibilityNodeInfo?) {
    // С датите: „Брошура 03.12“ и „Брошура 10.12“ са различни.
    val key = key(label) + label.filter { it.isDigit() }
  }

  /** Лента с продукти, която се плъзга настрани (подкатегория в категорията). */
  class Carousel(val node: AccessibilityNodeInfo, val id: String)

  class Look(
    val sections: List<Tile>,
    /** Плочките на менюто; null, ако екранът не е меню. */
    val tiles: List<Tile>?,
    val priced: Boolean,
    /** Има голяма част, която се плъзга настрани. */
    val pager: Boolean,
    /** Надписите без цифрите — за да се познае, че екранът се е сменил. */
    val sig: Set<String>,
    /** Голяма снимка или вградена страница — брошура без текст. */
    val picture: Boolean,
    /** Надписите в горната част: там стои заглавието на отворената категория. */
    val top: Set<String>,
    val next: Tile?,
    /** Къде започва долното меню на приложението. */
    val navTop: Int,
    page: List<String>,
    /** Подкатегориите над списъка (табове, бутони в ред); null, ако няма. */
    val tabs: List<Tile>?,
    /** Лентата с табовете, ако се плъзга настрани. */
    val tabScroll: AccessibilityNodeInfo?,
    /** „Виж всички“ до заглавията на подкатегориите; надписът на плочката е заглавието. */
    val links: List<Tile>,
    /** „Зареди още“ в края на списъка. */
    val more: Tile?,
    val carousels: List<Carousel>,
    /** Основният списък, който се превърта нагоре-надолу. */
    val list: AccessibilityNodeInfo?,
  ) {
    /** Надписите и номерът на страницата: сменят се при разлистване. */
    val face: Set<String> = sig + page
  }

  private class Entry(val text: String, val box: Rect, val order: Int, val click: Click?)

  /** Нещо, което се натиска, с надписите в него. */
  private class Click(val node: AccessibilityNodeInfo, val box: Rect, val order: Int, val row: AccessibilityNodeInfo?) {
    val texts = ArrayList<String>()
    val label: String get() = texts.distinct().joinToString(" ").take(100)
    val priced: Boolean get() = texts.any { PRICE.containsMatchIn(it) }
  }

  fun look(root: AccessibilityNodeInfo, screenHeight: Int): Look {
    val screen = Rect().also { root.getBoundsInScreen(it) }
    val all = ArrayList<Entry>()
    val clicks = ArrayList<Click>()
    var nodes = 0
    var order = 0
    var pager = false
    var picture = false
    val rows = ArrayList<Pair<AccessibilityNodeInfo, Rect>>() // плъзгат се настрани
    var list: AccessibilityNodeInfo? = null
    var listArea = 0

    // Дали е на екрана смятаме сами: последният ред на менюто може да е зад нашата лента, а пак трябва да се види.
    fun visit(n: AccessibilityNodeInfo, depth: Int, clip: Rect, inside: Click?, row: AccessibilityNodeInfo?) {
      if (++nodes > MAX_NODES || depth > 60 || n.isPassword || n.isEditable) return
      val box = Rect().also { n.getBoundsInScreen(it) }
      val shown = !box.isEmpty && Rect.intersects(box, clip)
      if (shown && box.width() > screen.width() * 0.6 && box.height() > screenHeight * 0.35) {
        val c = n.className?.toString().orEmpty()
        if (c.contains("Image") || c.contains("WebView")) picture = true
      }
      var click = inside
      if (click == null && shown && n.isClickable && !n.isScrollable && !n.isCheckable && box.height() < screenHeight * 0.6) {
        click = Click(n, box, order, row)
        clicks.add(click)
      }
      val s = (n.text?.toString()?.trim()).orEmpty().ifEmpty { n.contentDescription?.toString()?.trim().orEmpty() }
      if (s.isNotEmpty() && shown) {
        all.add(Entry(s, box, order++, click))
        click?.texts?.add(s)
      }
      var inner = clip
      var inRow = row
      if (n.isScrollable) {
        inner = Rect(clip).also { if (!it.intersect(box)) it.setEmpty() }
        val sideways = n.actionList.any {
          it.id == AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_RIGHT.id || it.id == AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_LEFT.id
        }
        val big = box.width() > screen.width() * 0.8 && box.height() > screenHeight * 0.45
        if (sideways && big) pager = true
        val across = n.className?.toString()?.contains("HorizontalScrollView") == true || sideways || box.width() > box.height() * 1.8
        if (shown && across && !big) {
          rows.add(n to box)
          inRow = n
        } else if (shown && !across && box.width() * box.height() > listArea) {
          list = n
          listArea = box.width() * box.height()
        }
      }
      for (i in 0 until n.childCount) n.getChild(i)?.let { visit(it, depth + 1, inner, click, inRow) }
    }
    visit(root, 0, screen, null, null)

    val menu = grid(clicks, screenHeight, all.any { PRICE.containsMatchIn(it.text) }) ?: knownLabels(all)
    // Предишният екран може да стои отдолу. По-късните надписи са отгоре: цени след плочките = списък с оферти.
    val last = menu?.maxOfOrNull { it.second } ?: -1
    val after = all.count { it.order > last && PRICE.containsMatchIn(it.text) }
    val isMenu = menu != null && after < 2
    val priced = !isMenu && all.any { PRICE.containsMatchIn(it.text) }
    val navTop = clicks.filter { it.box.centerY() > screenHeight * 0.88 && isNav(it, clicks) }.minOfOrNull { it.box.top } ?: screenHeight
    val tabs = if (priced) tabRow(clicks, all, screenHeight) else null
    val carousels = rows.mapNotNull { (n, box) ->
      val inside = all.filter { box.contains(it.box.centerX(), it.box.centerY()) }
      if (inside.none { PRICE.containsMatchIn(it.text) }) null else Carousel(n, "${n.hashCode()}|${key(inside.first().text)}")
    }
    return Look(
      sections(all, screenHeight),
      if (isMenu) menu!!.map { it.first }.filter { !DENY.containsMatchIn(it.label) }.distinctBy { it.key }.sortedWith(compareBy({ it.box.top }, { it.box.left })) else null,
      priced, pager, all.map { key(it.text) }.toSet(), picture,
      all.filter { it.box.centerY() < screenHeight * 0.25 }.map { key(it.text) }.toSet(),
      all.firstOrNull { key(it.text) in NEXT && it.click != null }?.let { Tile(it.text, it.box, it.click?.node) },
      navTop,
      all.filter { PAGE.containsMatchIn(it.text) }.map { "#" + it.text },
      tabs,
      tabs?.let { t -> clicks.firstOrNull { it.node == t.first().clickable }?.row },
      if (isMenu) emptyList() else links(clicks, all, navTop),
      clicks.firstOrNull { c -> key(c.label).length <= 22 && c.box.centerY() < navTop && c.texts.any { MORE.matches(it.trim()) } }
        ?.let { Tile(it.label, it.box, it.node) },
      carousels, list,
    )
  }

  private fun plain(c: Click): Boolean {
    val l = c.label.trim()
    return !DENY.containsMatchIn(l) && !ICON.matches(l) && c.texts.none { SEE_ALL.matches(it.trim()) || MORE.matches(it.trim()) }
  }

  /**
   * Ред от кратки бутони без цени над продуктите: подкатегориите („Сирена“, „Кашкавали“…). Ако са табове, само
   * сменят списъка под тях.
   */
  private fun tabRow(clicks: List<Click>, all: List<Entry>, screenHeight: Int): List<Tile>? {
    val firstPrice = all.filter { PRICE.containsMatchIn(it.text) }.minOfOrNull { it.box.top } ?: return null
    val cand = clicks.filter { c ->
      val k = key(c.label)
      k.length in 2..30 && c.label.trim().split(Regex("\\s+")).size <= 4 && !c.priced && plain(c) &&
        c.box.bottom <= firstPrice + 4 && c.box.height() < screenHeight * 0.12 && c.box.centerY() < screenHeight * 0.75
    }
    val row = cand.map { a -> cand.filter { b -> Math.abs(a.box.centerY() - b.box.centerY()) < maxOf(a.box.height(), 1) / 2 } }
      // Имената на продуктите от първия ред също са над първата цена: те имат грамаж, табовете — не.
      // Два бутона са табове само в лента, която се плъзга.
      .filter { r ->
        val n = r.distinctBy { key(it.label) }.size
        (n >= 3 || (n == 2 && r.first().row != null)) && r.count { c -> c.label.any { it.isDigit() } } * 3 <= n
      }
      .maxWithOrNull(compareBy({ it.size }, { it.first().box.top })) ?: return null
    return row.distinctBy { key(it.label) }.sortedBy { it.box.left }.map { Tile(it.label, it.box, it.node) }
  }

  /** „Виж всички“: плочката носи името на реда (заглавието вляво от бутона или над него). */
  private fun links(clicks: List<Click>, all: List<Entry>, navTop: Int): List<Tile> =
    clicks.filter { c -> key(c.label).length <= 22 && c.box.centerY() < navTop && c.texts.any { SEE_ALL.matches(it.trim()) } }
      .map { c ->
        val names = all.filter { it.click !== c && !PRICE.containsMatchIn(it.text) && key(it.text).length >= 3 && !SEE_ALL.matches(it.text.trim()) }
        val head = names.filter { it.box.right <= c.box.left + 8 && Math.abs(it.box.centerY() - c.box.centerY()) < maxOf(c.box.height(), it.box.height()) }
          .maxByOrNull { it.box.right }
          ?: names.filter { it.box.bottom <= c.box.top + 8 && c.box.top - it.box.bottom < c.box.height() * 3 }.maxByOrNull { it.box.bottom }
        Tile(head?.text ?: c.label, c.box, c.node)
      }
      .distinctBy { it.key }

  private fun sections(all: List<Entry>, screenHeight: Int): List<Tile> =
    all.filter { key(it.text) in SECTIONS && it.text.none { c -> c.isDigit() } }
      // Заглавието „Брошура“ горе не е бутон; надписите в долното меню са, дори приложението да не го казва.
      .filter { (it.click != null && it.click.box.height() < screenHeight * 0.35) || it.box.centerY() > screenHeight * 0.85 }
      .sortedByDescending { it.box.centerY() }
      .map { Tile(it.text, it.box, it.click?.node) }
      .distinctBy { it.key }
      .sortedBy { SECTIONS.indexOf(it.key) }

  /** Най-голямата група еднакво широки плочки с надписи и без цени в тях. Второто число: къде е сред надписите. */
  private fun grid(clicks: List<Click>, screenHeight: Int, anyPrice: Boolean): List<Pair<Tile, Int>>? {
    // Долното меню на приложението не е част от съдържанието.
    val body = clicks.filter {
      key(it.label).length >= 3 && it.box.height() >= screenHeight * 0.03 && plain(it) &&
        !(it.box.centerY() > screenHeight * 0.88 && key(it.label).length < 14 && isNav(it, clicks))
    }
    val groups = body.map { a -> body.filter { b -> Math.abs(a.box.width() - b.box.width()) <= a.box.width() * 0.06 } }
    val best = groups.maxByOrNull { g -> g.size * 1000L + g.first().box.width() } ?: return null
    if (best.count { it.priced } > best.size * 0.3) return null // това са самите продукти
    // Две-три плочки са меню, ако са брошури (с име на брошура или срок) или ако на екрана няма нито една цена
    // (подкатегориите в категория). Една плочка не е меню.
    val covers = best.count { DATE.containsMatchIn(it.label) || SECTIONS.any { s -> s.length > 4 && key(it.label).contains(s) } }
    if (best.size < 2 || (best.size < 4 && covers < 1 && anyPrice)) return null
    return best.filter { !it.priced }.map { Tile(it.label, it.box, it.node) to it.order + it.texts.size }
  }

  /** Поне три бутона на същия ред в дъното. */
  private fun isNav(c: Click, all: List<Click>) = all.count { Math.abs(it.box.centerY() - c.box.centerY()) < c.box.height() / 2 } >= 3

  private fun knownLabels(all: List<Entry>): List<Pair<Tile, Int>>? {
    val k = all.filter { key(it.text) in KNOWN }
    return if (k.distinctBy { key(it.text) }.size >= 4) k.map { Tile(it.text, it.box, it.click?.node) to it.order } else null
  }
}
