package expo.modules.storereader

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * Чете офертите от приложението на магазина така, както ги вижда потребителят: превърта списъка и записва
 * надписите от екрана. Не говори със сървърите на магазина и не пише в полета.
 *
 * Ориентира се сам (ScreenLook): отваря разделите с оферти, в тях — плочките на менютата една по една, превърта
 * списъците докрай и разлиства страниците. Други бутони не натиска; купоните и ваучерите само ги чете.
 *
 * Работи само докато има започнато четене (ReaderSession) и само върху приложението, за което е започнато.
 */
class StoreReaderService : AccessibilityService() {
  companion object {
    val ALLOWED = listOf(
      "com.fantastico.fclub", "bg.billa.app", "com.kaufland.Kaufland", "com.lidl.eci.lidlplus",
      "bg.koshnica.testshop", // тестовото приложение от app/e2e, само за проверките на емулатор
    )
    private const val TAG = "StoreReader"
    private const val MAX_STEPS = 600
    private const val QUIET_STEPS = 6 // толкова превъртания без нищо ново = край на списъка
    private const val MAX_NODES = 4000
    private const val MAX_DEPTH = 6 // раздел → категория → подкатегория → таб → „Виж всички“…
    private const val MAX_OPENS = 400
    private const val MAX_DRAINS = 80 // ленти настрани в едно място
    private const val MAX_PAGES = 150

    var instance: StoreReaderService? = null
      private set
  }

  private enum class State { READY, READING, DONE }

  private val main = Handler(Looper.getMainLooper())
  private var state = State.READY
  private var steps = 0
  private var quiet = 0
  private var cancels = 0
  private var awaySince = 0L
  private var before: Map<String, Int> = emptyMap() // надпис → височина на предишния екран
  private var tops = HashMap<String, Int>()
  private var wentBack = false

  // обхождане
  private var walking = false
  private var round = 0 // номер на четенето: закъснели проверки от спряно четене не правят нищо
  private var readyTicks = 0
  private var tapping = false
  private var opening = false // докато чакаме екран: плочката може да отвори друго приложение
  private var section: ScreenLook.Tile? = null
  private val stack = ArrayList<Menu>()
  private var place = "" // пътят до екрана, който се чете
  private var placeLabel = ""
  private var lost = 0

  // страници
  private var moved = false // списъкът се е превъртал надолу
  private var flips = 0
  private var flipQuiet = 0
  private var flat = false // страниците не се превъртат надолу, само настрани
  private var anyPrice = false
  private var pages = 0
  private var pricedPages = 0
  private var unpriced = 0 // поред
  private var fromSite = false // последно отворената е брошура, която идва от сайта
  private val drained = HashSet<String>() // прочетените ленти настрани
  private var drains = 0
  private var mores = 0 // натиснати „Зареди още“
  private var moreAt = -1 // колко надписа имаше при последното „Зареди още“

  /**
   * Как се стига до подкатегориите: плочки (нов екран, обратно с „назад“), табове над списъка (само сменят
   * списъка) или „Виж всички“ до заглавие на ред (нов екран).
   */
  private enum class Kind(val word: String) { TILES("меню"), TABS("табове"), LINKS("редове") }

  /** Отворено меню, в което ще се връщаме. */
  private class Menu(val path: String, val label: String, val kind: Kind = Kind.TILES) {
    val keys = HashSet<String>()
    var sig: List<String> = emptyList()
    var quiet = 0
    var retry = false // втори опит за неотворените, отдолу нагоре
  }

  private fun note(s: String) {
    Log.i(TAG, s)
    ReaderSession.note(s)
  }

  private var bar: LinearLayout? = null
  private var label: TextView? = null
  private var go: TextView? = null
  private var stop: TextView? = null

  override fun onServiceConnected() {
    instance = this
    if (ReaderSession.active) sessionStarted()
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {}

  override fun onInterrupt() {}

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    removeBar()
    if (instance === this) instance = null
    super.onDestroy()
  }

  // ------------------------------------------------------------ ход на четенето

  fun sessionStarted() {
    main.post {
      main.removeCallbacksAndMessages(null)
      awaySince = 0
      readyTicks = 0
      tapping = false
      opening = false
      walking = false
      stack.clear()
      placeLabel = ""
      round++
      setState(State.READY)
      main.postDelayed(watch, 1000)
    }
  }

  /** Показва лентата само върху приложението на магазина и прекратява забравено четене. */
  private val watch = object : Runnable {
    override fun run() {
      if (!ReaderSession.active) {
        closeSession(openApp = false)
        return
      }
      val front = rootInActiveWindow?.packageName?.toString()
      val here = front == ReaderSession.pkg
      val now = System.currentTimeMillis()
      if (here) {
        awaySince = 0
        if (!tapping) showBar()
        // Щом се появи раздел с оферти, тръгваме сами — без „Чети“.
        if (state == State.READY && !ReaderSession.walked) {
          readyTicks = if (look()?.sections?.isNotEmpty() == true) readyTicks + 1 else 0
          if (readyTicks >= 3) startReading()
        }
      } else if (front != packageName) {
        // Чуждите приложения за нас са празен прозорец; за миг е празен и нашият, докато сменя екрана.
        if (awaySince == 0L) awaySince = now
        if (front != null || now - awaySince > 4000) {
          bar?.visibility = View.GONE
          if (state == State.READING && !opening) finishReading()
        }
        if (now - awaySince > 60_000) {
          closeSession(openApp = false)
          return
        }
      }
      main.postDelayed(this, 1500)
    }
  }

  private fun startReading() {
    main.removeCallbacks(autoClose)
    main.removeCallbacks(step)
    round++
    opening = false
    fromSite = false
    stack.clear()
    section = null
    placeLabel = ""
    lost = 0
    setState(State.READING)
    walking = !ReaderSession.walked
    if (walking) return nextSection(0)
    // Потребителят сам е отворил категория, която не успяхме да отворим.
    val l = look()
    l?.top?.let { top -> ReaderSession.missed.removeAll { ScreenLook.key(it) in top } }
    if (l != null && ReaderSession.web > 0 && !l.priced && l.top.any { ScreenLook.brochure(it) }) {
      note("отворена е брошура, която вече я има от сайта")
      capture()
      fromSite = true
      ReaderSession.images.add("отворената брошура")
      return finishReading()
    }
    startPlace()
  }

  private val step = object : Runnable {
    override fun run() {
      if (state != State.READING) return
      if (!ReaderSession.active) return finishReading()
      val fresh = capture()
      if (fresh == null) {
        // Прозорецът се сменя или отпред е друго приложение: там не пипаме нищо.
        return inApp { main.post(this) }
      } else if (fresh > 0) {
        quiet = 0
      } else {
        quiet++
      }
      label?.text = when {
        placeLabel.isEmpty() -> "Чета… ${ReaderSession.lines} надписа"
        flips > 0 -> "${placeLabel.take(30)}, стр. ${flips + 1}… не пипай екрана"
        else -> "${placeLabel.take(30)}… не пипай екрана"
      }
      steps++
      // Нищо не е помръднало: вероятно е краят на списъка, не чакаме толкова.
      if (fresh != null && before.isNotEmpty() && before == tops) quiet++
      if (fresh != null && shifted()) moved = true
      // Списъкът се е плъзнал с инерция и нищо от предишния екран не се вижда: връщаме се малко назад.
      val jumped = fresh != null && !wentBack && skipped()
      wentBack = jumped
      if (fresh != null) before = HashMap(tops)
      if (jumped) note("прескочено, връщам назад")
      val self = this
      val l = if (fresh != null) look() else null
      // Ленти с продукти настрани: всяка се плъзга докрай, преди да продължим надолу.
      val row = if (drains < MAX_DRAINS) l?.carousels?.firstOrNull { it.id !in drained } else null
      if (row != null) {
        drained.add(row.id)
        drains++
        return drain(row, 0, 0, 0) { found ->
          if (found > 0) quiet = 0
          look()?.carousels?.forEach { if (it.node == row.node) drained.add(it.id) }
          main.post(self)
        }
      }
      // Краят на списъка: „Зареди още“, докато носи нещо ново.
      val more = l?.more
      if (quiet >= QUIET_STEPS && more != null && mores < 40 && ReaderSession.linesInList != moreAt) {
        mores++
        moreAt = ReaderSession.linesInList
        quiet = 0
        note("още: ${more.label}")
        press(more, byTouch = more.clickable == null)
        return later(1800) { main.post(self) }
      }
      if (quiet >= QUIET_STEPS || steps >= MAX_STEPS) pageEnded() else swipe(back = jumped) { next(it) }
    }
  }

  /** Плъзга лентата настрани, докато спрат да излизат нови надписи. */
  private fun drain(row: ScreenLook.Carousel, n: Int, still: Int, found: Int, then: (Int) -> Unit) {
    if (n >= 40 || still >= 2) return then(found)
    row.node.refresh()
    if (!row.node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return then(found)
    later(600) {
      val f = capture()
      if (f == null) inApp { then(found) } else drain(row, n + 1, if (f > 0) 0 else still + 1, found + f, then)
    }
  }

  /** Има ли надписи, които са се сменили, без нито един от старите да се е преместил на новия екран. */
  private fun skipped(): Boolean {
    val moving = before.filter { (k, top) -> tops[k] != top }
    if (moving.size < 2) return false
    return moving.keys.none { it in tops }
  }

  /** Поне два надписа от предишния екран са се преместили нагоре. */
  private fun shifted() = before.count { (k, top) -> (tops[k] ?: top) < top } >= 2

  private fun next(scrolled: Boolean) {
    if (state != State.READING) return
    if (scrolled) cancels = 0 else cancels++
    if (cancels >= 5) return pageEnded()
    // В края на заредения списък даваме повече време — следващата страница може да идва от интернет.
    main.removeCallbacks(step)
    main.postDelayed(step, if (quiet == 0) 550L else 1400L)
  }

  private fun finishReading() {
    main.removeCallbacks(step)
    round++
    opening = false
    val all = walking && ReaderSession.complete
    walking = false
    stack.clear()
    note("край: места=${ReaderSession.categories} пропуснати=${ReaderSession.missed} снимки=${ReaderSession.images} цяло=${ReaderSession.complete} надписи=${ReaderSession.lines}")
    setState(State.DONE)
    // Ако има неотворени, оставяме време да се отворят на ръка.
    main.postDelayed(autoClose, if (ReaderSession.missed.isNotEmpty()) 120_000 else if (all) 20_000 else 25_000)
  }

  // ------------------------------------------------------------ ориентиране

  private fun look(): ScreenLook.Look? {
    // Android пази копие на екрана и след превъртане то може да е старо.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) clearCache()
    val root = rootInActiveWindow ?: return null
    if (root.packageName?.toString() != ReaderSession.pkg) return null
    return ScreenLook.look(root, resources.displayMetrics.heightPixels)
  }

  /** Проверява на всеки 400 ms, докато стане или изтече времето. */
  private fun poll(ms: Long, test: () -> Boolean, then: (Boolean) -> Unit) {
    val mine = round
    val end = SystemClock.elapsedRealtime() + ms
    main.postDelayed(object : Runnable {
      override fun run() {
        if (state != State.READING || round != mine) return
        if (!ReaderSession.active) return finishReading()
        if (test()) then(true) else if (SystemClock.elapsedRealtime() >= end) then(false) else main.postDelayed(this, 400)
      }
    }, 400)
  }

  /** Продължава само ако отпред е приложението на магазина; иначе спира. Без това „назад“ и плъзгането може да отидат другаде. */
  private fun inApp(then: () -> Unit) = poll(5000, { look() != null }) { ok ->
    if (ok) {
      then()
    } else {
      note("приложението вече не е отпред")
      finishReading()
    }
  }

  private fun later(ms: Long, then: () -> Unit) {
    val mine = round
    main.postDelayed({ if (state == State.READING && round == mine) then() }, ms)
  }

  /** Следващият непрочетен раздел („Брошура“, „Оферти“, „Ваучери“…); ако не се вижда, едно-две „назад“. */
  private fun nextSection(backs: Int) {
    stack.clear()
    placeLabel = ""
    val l = look()
    if (l == null) return inApp { nextSection(backs) }
    val found = l.sections.filter { !known(it) }
    val next = found.firstOrNull { it.key !in ReaderSession.visited }
    ReaderSession.sections.addAll(found.map { it.key })
    val hidden = ReaderSession.sections.any { it !in ReaderSession.visited }
    when {
      next != null -> {
        section = next
        lost = 0
        note("раздел ${next.label}")
        press(next, byTouch = next.clickable == null)
        later(1500) { explore(next.key, next.label) }
      }
      (found.isEmpty() || hidden) && backs < 3 && ReaderSession.categories > 0 -> goHome(backs)
      ReaderSession.sections.isNotEmpty() -> {
        ReaderSession.complete = !hidden
        ReaderSession.walked = true
        finishReading()
      }
      else -> {
        // Не намираме раздел с оферти: остава ръчното „Чети“ за отворения екран.
        note("няма познат раздел")
        ReaderSession.walked = true
        walking = false
        round++
        setState(State.READY)
      }
    }
  }

  /** Брошура, която вече я имаме от сайта на веригата. */
  private fun known(t: ScreenLook.Tile) = ReaderSession.web > 0 && ScreenLook.brochure(t.label)

  /** „Назад“ към екрана с разделите. Ако от него излезем от приложението, го отваряме пак — започва от началото. */
  private fun goHome(backs: Int) {
    if (look() == null) return inApp { goHome(backs) }
    opening = true
    performGlobalAction(GLOBAL_ACTION_BACK)
    later(1800) {
      val pkg = ReaderSession.pkg
      if (pkg != null && rootInActiveWindow?.packageName?.toString() != pkg) {
        packageManager.getLaunchIntentForPackage(pkg)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        poll(12_000, { look()?.sections?.isNotEmpty() == true }) { ok ->
          opening = false
          if (ok) nextSection(backs + 1) else finishReading()
        }
      } else {
        opening = false
        nextSection(backs + 1)
      }
    }
  }

  /** Отворен е нов екран: меню ли е, списък ли е, или страници. */
  private fun explore(path: String, name: String) {
    place = path
    placeLabel = name
    val readOnly = section?.let { ScreenLook.readOnly(it.label) } == true
    poll(8000, { look()?.let { it.priced || (it.tiles?.size ?: 0) > 0 } == true }) {
      // Две-три плочки може да са бутони, докато се заредят продуктите: поглеждаме пак след малко.
      if ((look()?.tiles?.size ?: 0) in 1..3) later(2000) { decide(path, name, readOnly) } else decide(path, name, readOnly)
    }
  }

  /** Подкатегории ли има (плочки, табове, „Виж всички“) или направо продукти. */
  private fun decide(path: String, name: String, readOnly: Boolean) {
    val l = look() ?: return inApp { decide(path, name, readOnly) }
    val deep = !readOnly && stack.size < MAX_DEPTH
    val tabs = l.tabs.orEmpty()
    // Същите табове като на менюто, от което сме дошли: това е съдържанието на таба, не нови подкатегории.
    // (В празен таб без цени табовете изглеждат като плочки.)
    val parents = stack.filter { it.kind == Kind.TABS }
    fun same(t: List<ScreenLook.Tile>) = parents.any { m -> t.count { it.key in m.keys } * 2 >= t.size }
    val kind = when {
      deep && !l.tiles.isNullOrEmpty() && !same(l.tiles) -> Kind.TILES
      deep && tabs.size >= 2 && !same(tabs) -> Kind.TABS
      deep && l.links.isNotEmpty() -> Kind.LINKS
      else -> null
    }
    if (kind == null) return startPlace()
    val m = Menu(path, name, kind)
    stack.add(m)
    capture()
    note("${kind.word} $name: ${items(l, m)?.map { it.label }}")
    scanMenu(m)
  }

  private fun items(l: ScreenLook.Look?, m: Menu) = when (m.kind) {
    Kind.TILES -> l?.tiles
    Kind.TABS -> l?.tabs ?: l?.tiles // в празен таб няма цени и табовете се виждат като плочки
    Kind.LINKS -> l?.links
  }

  /** Отворено ли е пак същото меню (може да е превъртяно). */
  private fun isAt(m: Menu): Boolean {
    val t = items(look(), m) ?: return false
    return t.isNotEmpty() && t.count { it.key in m.keys } * 2 >= t.size
  }

  /** Отваря първата непрочетена плочка; ако всички на екрана са прочетени, превърта менюто. */
  private fun scanMenu(m: Menu) {
    val l = look()
    val tiles = items(l, m) ?: return restore(m)
    m.keys.addAll(tiles.map { it.key })
    val next = tiles.firstOrNull {
      val p = "${m.path}/${it.key}"
      !known(it) && p !in ReaderSession.visited && (m.retry || p !in ReaderSession.failed)
    }
    if (next != null && ReaderSession.opens < MAX_OPENS) return open(m, next, byTouch = next.clickable == null || m.retry)
    val sig = tiles.map { "${it.key}@${it.box.top}" }
    m.quiet = if (sig == m.sig) m.quiet + 1 else 0
    m.sig = sig
    if (m.quiet >= 2 || ReaderSession.opens >= MAX_OPENS) {
      val left = ReaderSession.failed.filterKeys { it.substringBeforeLast('/') == m.path && it !in ReaderSession.visited }
      if (left.isNotEmpty() && !m.retry && ReaderSession.opens < MAX_OPENS) {
        note("пак: ${left.values.map { it.first }}")
        m.retry = true
        m.quiet = 0
        m.sig = emptyList()
        return later(600) { scanMenu(m) }
      }
      for ((p, v) in left) {
        ReaderSession.visited.add(p)
        ReaderSession.missed.add(v.first)
      }
      note("край на менюто ${m.label}: ${m.keys.size} плочки")
      ReaderSession.visited.add(m.path)
      stack.remove(m)
      if (m.kind == Kind.LINKS) {
        // Редовете без „Виж всички“ ги има само тук: четем и самия екран, с лентите настрани.
        place = m.path
        placeLabel = m.label
        return toTop { startPlace() }
      }
      return goUp()
    }
    if (m.kind == Kind.TABS) {
      // Следващите табове са вдясно: плъзгаме лентата с табовете.
      val row = l?.tabScroll
      if (row != null && row.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return later(700) { scanMenu(m) }
      val y = tiles.firstOrNull()?.box?.exactCenterY() ?: return later(300) { scanMenu(m) }
      return swipeRow(y) { later(700) { scanMenu(m) } }
    }
    swipe(back = m.retry) { later(600) { scanMenu(m) } }
  }

  private fun open(m: Menu, tile: ScreenLook.Tile, byTouch: Boolean) {
    m.sig = emptyList()
    m.quiet = 0
    val path = "${m.path}/${tile.key}"
    if (!byTouch || tile.clickable == null) ReaderSession.opens++
    label?.text = "${tile.label.take(40)}…"
    val old = look()
    val was = old?.sig
    val title = ScreenLook.key(tile.label)
    opening = true
    press(tile, byTouch, old?.navTop)
    var away = 0
    poll(if (m.retry) 12_000 else if (m.kind == Kind.TABS) 3000 else 6000, {
      // Чужд прозорец за нас е празен (четецът вижда само магазините); няколко секунди така = излезли сме от приложението.
      val l = look()
      if (l == null) away++ else away = 0
      // Същите плочки със сменен надпис (въртяща се реклама) още не са нов екран.
      // Табовете остават на екрана: там стига да се смени списъкът.
      away >= 8 || (l != null && l.sig != was && (m.kind == Kind.TABS || !isAt(m)))
    }) { ok ->
      // Старото меню може да стои под новия екран: тогава гледаме дали са се сменили поне три надписа.
      // Или заглавието горе вече е името на плочката (празна категория няма други надписи).
      val now = look()
      val sig = now?.sig.orEmpty()
      val changed = ok || (was != null && sig.isNotEmpty() && (sig - was).size + (was - sig).size >= 3) ||
        (old != null && now != null && title in now.top && title !in old.top)
      if (away >= 8 || look() == null) {
        // Отвори сайт или друго приложение: там не четем, връщаме се.
        note("извън приложението: ${tile.label}")
        ReaderSession.visited.add(path)
        performGlobalAction(GLOBAL_ACTION_BACK)
        poll(6000, { look() != null }) { home ->
          opening = false
          if (home) restore(m) else finishReading()
        }
      } else {
        opening = false
        val again = if (changed || byTouch) null else look()?.tiles?.firstOrNull { it.key == tile.key }
        when {
          // Вече избраният таб не сменя нищо, но и него го четем.
          changed || m.kind == Kind.TABS -> explore(path, tile.label)
          // Не реагира на натискането: още един опит с докосване, на новото място на плочката.
          again != null -> open(m, again, byTouch = true)
          else -> {
            val times = (ReaderSession.failed[path]?.second ?: 0) + 1
            note("не се отвори ($times): ${tile.label} ${tile.box.toShortString()} натиска се=${tile.clickable != null}")
            capture(problem = tile.label)
            ReaderSession.failed[path] = tile.label to times
            if (times > 1) {
              ReaderSession.visited.add(path)
              ReaderSession.missed.add(tile.label)
            }
            restore(m)
          }
        }
      }
    }
  }

  /** Обратно в менюто над прочетеното място или към следващия раздел. */
  private fun goUp() {
    placeLabel = ""
    if (look() == null) return inApp { goUp() }
    val m = stack.lastOrNull() ?: return nextSection(0)
    // Табовете са на същия екран: не „назад“, а нагоре до тях.
    if (m.kind == Kind.TABS) {
      if (isAt(m)) return scanMenu(m)
      // Нагоре до табовете; ако ги няма, табът е отворил нов екран — тогава „назад“.
      return toTop {
        if (isAt(m)) {
          scanMenu(m)
        } else {
          performGlobalAction(GLOBAL_ACTION_BACK)
          poll(4000, { isAt(m) }) { ok -> if (ok) scanMenu(m) else restore(m) }
        }
      }
    }
    performGlobalAction(GLOBAL_ACTION_BACK)
    poll(4000, { isAt(m) }) { ok -> if (ok) scanMenu(m) else restore(m) }
  }

  /** Превърта екрана до горе: докато спре да се мени. */
  private fun toTop(n: Int = 0, then: () -> Unit) {
    val l = look() ?: return inApp { toTop(n, then) }
    if (n >= 40) return then()
    val sig = l.sig
    val check = { later(500) { if (look()?.sig == sig) then() else toTop(n + 1, then) } }
    if (l.list?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) == true) check() else swipe(back = true) { check() }
  }

  /** Плъзга настрани реда на височина y (лентата с табове). */
  private fun swipeRow(y: Float, then: () -> Unit) {
    val w = resources.displayMetrics.widthPixels
    val p = Path().apply { moveTo(w * 0.8f, y); lineTo(w * 0.3f, y) }
    val done = object : GestureResultCallback() {
      override fun onCompleted(g: GestureDescription?) = then()
      override fun onCancelled(g: GestureDescription?) = then()
    }
    if (!dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(p, 0, 400)).build(), done, main)) then()
  }

  /** Менюто се е изгубило: още едно „назад“, после отначало през раздела. Прочетеното не се чете пак. */
  private fun restore(m: Menu) {
    if (look() == null) return inApp { restore(m) }
    if (isAt(m)) return scanMenu(m)
    if (++lost > 8) {
      note("изгубих се в ${m.label}")
      section?.let {
        ReaderSession.missed.add(it.label)
        ReaderSession.visited.add(it.key)
      }
      return nextSection(0)
    }
    val tab = look()?.sections?.firstOrNull { it.key == section?.key }
    if (tab != null) {
      stack.clear()
      press(tab, byTouch = tab.clickable == null)
      return later(1500) { explore(tab.key, tab.label) }
    }
    performGlobalAction(GLOBAL_ACTION_BACK)
    poll(3000, { isAt(m) || look()?.sections?.any { it.key == section?.key } == true }) { restore(m) }
  }

  // ------------------------------------------------------------ списъци и страници

  private fun startPlace() {
    flips = 0
    flipQuiet = 0
    flat = false
    anyPrice = false
    pages = 0
    pricedPages = 0
    unpriced = 0
    drained.clear()
    drains = 0
    mores = 0
    moreAt = -1
    ReaderSession.newList()
    startPage()
  }

  private fun startPage() {
    steps = 0
    quiet = 0
    cancels = 0
    moved = false
    before = emptyMap()
    wentBack = false
    main.removeCallbacks(step)
    main.postDelayed(step, 700)
  }

  /** Страницата е прочетена докрай. Ако има следваща настрани (разлистване или раздели с плъзгане) — към нея. */
  private fun pageEnded() {
    val l = look() ?: return inApp { pageEnded() }
    if (l.priced) anyPrice = true
    if (flips == 0 && !moved) flat = true
    countPage(l.priced || moved)
    if (l.pager || flat || flips > 0) flip(l) else placeEnded()
  }

  private fun countPage(priced: Boolean) {
    pages++
    if (priced) pricedPages++
    unpriced = if (priced) 0 else unpriced + 1
  }

  /** Чака надписите на новата страница: вградените брошури ги зареждат след разлистването. */
  private fun settle(then: () -> Unit) {
    var prev: Set<String>? = null
    poll(3500, {
      val l = look()
      val same = l != null && l.sig == prev
      prev = l?.sig
      same && l?.priced == true
    }) { then() }
  }

  private fun flip(was: ScreenLook.Look) {
    if (flips >= MAX_PAGES) return placeEnded()
    turn(was) {
      later(900) {
        val l = look()
        when {
          l == null -> inApp { flip(was) }
          l.face != was.face -> {
            flips++
            flipQuiet = 0
            label?.text = "${placeLabel.take(30)}, стр. ${flips + 1}… не пипай екрана"
            settle { turned() }
          }
          ++flipQuiet >= 3 -> placeEnded()
          else -> flip(was)
        }
      }
    }
  }

  /** Плъзгане; ако страницата не се смени — бутонът „следваща страница“, ако има такъв. */
  private fun turn(was: ScreenLook.Look, then: () -> Unit) {
    val button = was.next
    if (flipQuiet == 1 && button != null) {
      press(button, byTouch = button.clickable == null)
      then()
    } else {
      swipeNext(then)
    }
  }

  private fun turned() {
    val l = look() ?: return inApp { turned() }
    if (l.priced) anyPrice = true
    if (flat || !l.priced) {
      capture()
      countPage(l.priced)
      // Страници без текст: това са снимки, няма какво да се прочете.
      if (unpriced >= (if (anyPrice) 12 else 4)) placeEnded() else flip(l)
    } else {
      startPage()
    }
  }

  private fun placeEnded() {
    val l = look()
    if (l?.priced == true) anyPrice = true
    val name = placeLabel.ifEmpty { "отворената брошура" }
    if (l?.picture == true && pricedPages * 2 < pages) {
      ReaderSession.images.add(if (pricedPages > 0) "$name (текст има на $pricedPages от $pages страници)" else name)
    }
    note("място $name: страници=${flips + 1} надписи=${ReaderSession.linesInList} цени=$anyPrice с цени=$pricedPages от $pages снимка=${l?.picture} плъзга се=${l?.pager}")
    if (!walking) return finishReading()
    ReaderSession.addCategory(fullName(), steps)
    ReaderSession.visited.add(place)
    goUp()
  }

  /** „Месни продукти › Пилешко“: за списъка с прочетените места. Първото меню е разделът. */
  private fun fullName() = (stack.drop(1).map { it.label } + placeLabel).filter { it.isNotEmpty() }.distinct().joinToString(" › ")

  private fun press(tile: ScreenLook.Tile, byTouch: Boolean, navTop: Int? = null) {
    if (!byTouch && tile.clickable?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) return
    // Лентата ни може да е точно над плочката — скриваме я за миг, за да не натиснем нея.
    val b = bar
    tapping = true
    b?.visibility = View.GONE
    val mine = round
    main.postDelayed({
      if (state == State.READING && round == mine) {
        // Последният ред може да е наполовина под долното меню: докосваме видимата част, а не менюто.
        val bottom = if (navTop != null && navTop > tile.box.top) minOf(navTop, tile.box.bottom) else tile.box.bottom
        val p = Path().apply { moveTo(tile.box.exactCenterX(), (tile.box.top + bottom) / 2f) }
        dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(p, 0, 60)).build(), null, null)
      }
      main.postDelayed({ tapping = false; b?.visibility = View.VISIBLE }, 250)
    }, 200)
  }

  /** Без отговор: връщаме се в Инфлаченко, но само ако потребителят още е в приложението на магазина. */
  private val autoClose = Runnable {
    closeSession(openApp = rootInActiveWindow?.packageName?.toString() == ReaderSession.pkg)
  }

  private fun closeSession(openApp: Boolean) {
    main.removeCallbacksAndMessages(null)
    val has = ReaderSession.screens.length() > 0
    if (has) ReaderSession.save(this)
    ReaderSession.end()
    removeBar()
    state = State.READY
    if (openApp) {
      val i = Intent(Intent.ACTION_VIEW, Uri.parse("koshnica://apps")).setPackage(packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        startActivity(i)
      } catch (e: Exception) {
        Log.w(TAG, "не мога да върна Инфлаченко отпред", e)
      }
    }
  }

  // ------------------------------------------------------------ превъртане

  /**
   * Бавно плъзгане с един пръст и задържане накрая — без инерция. Късо е нарочно: всеки продукт трябва
   * да се види цял поне веднъж, иначе може да му хванем само старата цена.
   */
  private fun swipe(back: Boolean, then: (Boolean) -> Unit) {
    val m = resources.displayMetrics
    val x = m.widthPixels * 0.5f
    val low = m.heightPixels * 0.64f
    val high = m.heightPixels * 0.36f
    val from = if (back) high else low
    val to = if (back) low else high
    val drag = Path().apply { moveTo(x, from); lineTo(x, to) }
    val done = object : GestureResultCallback() {
      override fun onCompleted(g: GestureDescription?) = then(true)
      override fun onCancelled(g: GestureDescription?) = then(false)
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(drag, 0, 900)).build()
      if (!dispatchGesture(g, done, main)) then(false)
      return
    }
    val first = GestureDescription.StrokeDescription(drag, 0, 400, true)
    val ok = dispatchGesture(
      GestureDescription.Builder().addStroke(first).build(),
      object : GestureResultCallback() {
        override fun onCompleted(g: GestureDescription?) {
          val hold = Path().apply { moveTo(x, to); lineTo(x, to - 1f) }
          val second = first.continueStroke(hold, 0, 300, false)
          if (!dispatchGesture(GestureDescription.Builder().addStroke(second).build(), done, main)) then(false)
        }

        override fun onCancelled(g: GestureDescription?) = then(false)
      },
      main,
    )
    if (!ok) then(false)
  }

  /** Следващата страница: плъзгане наляво, далеч от ръба (там е „назад“ на телефона). */
  private fun swipeNext(then: () -> Unit) {
    val m = resources.displayMetrics
    val y = m.heightPixels * 0.42f
    val p = Path().apply { moveTo(m.widthPixels * 0.82f, y); lineTo(m.widthPixels * 0.18f, y) }
    val done = object : GestureResultCallback() {
      override fun onCompleted(g: GestureDescription?) = then()
      override fun onCancelled(g: GestureDescription?) = then()
    }
    val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(p, 0, 220)).build()
    if (!dispatchGesture(g, done, main)) then()
  }

  // ------------------------------------------------------------ четене на екрана

  private var nodes = 0

  /** Записва надписите от екрана; null, ако отпред не е приложението, за което е започнато четенето. */
  private fun capture(problem: String? = null): Int? {
    val root = rootInActiveWindow ?: return null
    if (root.packageName?.toString() != ReaderSession.pkg) return null
    nodes = 0
    tops = HashMap()
    val texts = ArrayList<String>()
    val tree = walk(root, texts, 0)
    tops.values.removeAll { it == Int.MIN_VALUE }
    if (tree == null) return 0
    if (walking && placeLabel.isNotEmpty()) tree.put("k", placeLabel)
    if (problem != null) tree.put("x", problem)
    return ReaderSession.add(tree, texts)
  }

  /** Само клоновете с текст; полетата за писане и паролите се прескачат. */
  private fun walk(n: AccessibilityNodeInfo, texts: MutableList<String>, depth: Int): JSONObject? {
    if (++nodes > MAX_NODES || depth > 60) return null
    if (n.isPassword || n.isEditable) return null
    val text = n.text?.toString()?.trim().orEmpty()
    val desc = n.contentDescription?.toString()?.trim().orEmpty()
    val kids = JSONArray()
    for (i in 0 until n.childCount) {
      val c = n.getChild(i) ?: continue
      walk(c, texts, depth + 1)?.let { kids.put(it) }
    }
    if (text.isEmpty() && desc.isEmpty()) {
      if (kids.length() == 0) return null
      // Обвивка с едно дете не носи нищо (освен ако е самият списък).
      if (kids.length() == 1 && !n.isScrollable) return kids.getJSONObject(0)
    }
    val r = Rect()
    n.getBoundsInScreen(r)
    val o = JSONObject().put("b", JSONArray().put(r.left).put(r.top).put(r.right).put(r.bottom))
    if (text.isNotEmpty()) {
      o.put("t", text.take(600))
      texts.add(text)
      // Само надписите, които ги има веднъж на екрана; повтарящите се („Валидна до…“) не показват преместване.
      if (text.count { it.isLetter() } >= 3) tops[text] = if (text in tops) Int.MIN_VALUE else r.top
    }
    if (desc.isNotEmpty() && desc != text) {
      o.put("d", desc.take(600))
      texts.add(desc)
    }
    if (n.isScrollable) o.put("s", 1)
    if (kids.length() > 0) o.put("c", kids)
    return o
  }

  // ------------------------------------------------------------ лентата върху приложението

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  private fun setState(s: State) {
    state = s
    val b = bar ?: return
    when (s) {
      State.READY -> {
        label?.text = when {
          ReaderSession.web > 0 && ReaderSession.walked -> "Брошурите ги взимам от сайта. За ваучери: отвори ги и натисни"
          ReaderSession.web > 0 -> "Търся оферти извън брошурите…"
          !ReaderSession.walked -> "Търся офертите… или ги отвори и натисни"
          else -> "Отвори офертите и натисни"
        }
        go?.text = "▶ Чети"
        stop?.text = "✕"
      }
      State.READING -> {
        label?.text = "Чета… не пипай екрана"
        go?.text = ""
        stop?.text = "■ Стоп"
      }
      State.DONE -> {
        val n = ReaderSession.categories
        label?.text = when {
          fromSite -> "Брошурите ги взимам от сайта, вече имаш ${ReaderSession.web} оферти. Тук няма нужда да се разлиства"
          ReaderSession.missed.isNotEmpty() && ReaderSession.walked ->
            "Не се отвори: ${ReaderSession.missed.joinToString().take(60)}. Отвори я и натисни"
          n == 0 && ReaderSession.images.isNotEmpty() -> "Страниците са снимки, няма текст за четене"
          n == 0 -> "Прочетох ${ReaderSession.lines} надписа"
          ReaderSession.complete -> "Прочетох всичко: $n места"
          else -> "Спрях след $n места"
        }
        go?.text = if (ReaderSession.missed.isNotEmpty() && ReaderSession.walked) "▶ Чети" else "▶ Още"
        stop?.text = "✓ Готово"
      }
    }
    // След брошура, която вече я има, няма „още“: нищо не е останало за четене.
    go?.visibility = if (s == State.READING || (s == State.DONE && fromSite)) View.GONE else View.VISIBLE
    b.postDelayed({ logButtons() }, 300)
  }

  /** За автоматичната проверка на емулатор: къде са бутоните. */
  private fun logButtons() {
    for ((name, v) in listOf("go" to go, "stop" to stop)) {
      if (v == null || v.visibility != View.VISIBLE || v.width == 0) continue
      val p = IntArray(2)
      v.getLocationOnScreen(p)
      Log.i(TAG, "бутон $state $name ${p[0] + v.width / 2} ${p[1] + v.height / 2}")
    }
  }

  private fun showBar() {
    bar?.let {
      if (it.visibility != View.VISIBLE) it.visibility = View.VISIBLE
      return
    }
    fun text(color: Int, bold: Boolean) = TextView(this).apply {
      setTextColor(color)
      textSize = 15f
      if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
      setPadding(dp(12), dp(14), dp(12), dp(14))
    }
    val l = text(Color.WHITE, false)
    val g = text(Color.parseColor("#FFE98A"), true).apply { setOnClickListener { startReading() } }
    val x = text(Color.WHITE, true).apply {
      setOnClickListener {
        when (state) {
          State.READING -> finishReading()
          State.DONE -> closeSession(openApp = true)
          State.READY -> closeSession(openApp = false)
        }
      }
    }
    val box = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      background = GradientDrawable().apply { setColor(Color.parseColor("#0A5E4E")); cornerRadius = dp(14).toFloat() }
      addView(l, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
      addView(g)
      addView(x)
    }
    val lp = WindowManager.LayoutParams(
      resources.displayMetrics.widthPixels - dp(24),
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      y = dp(84) // над долното меню на приложението
    }
    try {
      (getSystemService(WINDOW_SERVICE) as WindowManager).addView(box, lp)
    } catch (e: Exception) {
      Log.w(TAG, "лентата не се показа", e)
      return
    }
    bar = box
    label = l
    go = g
    stop = x
    setState(state)
  }

  private fun removeBar() {
    bar?.let {
      try {
        (getSystemService(WINDOW_SERVICE) as WindowManager).removeView(it)
      } catch (e: Exception) {
        Log.w(TAG, "лентата не се махна", e)
      }
    }
    bar = null
    label = null
    go = null
    stop = null
  }
}
