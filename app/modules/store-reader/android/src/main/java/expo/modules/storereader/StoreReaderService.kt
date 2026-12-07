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
 * надписите от екрана. Не говори със сървърите на магазина и не пише в полета. Във Ф Клуб сам отваря категориите
 * на брошурата една по една (CategoryMenu); други бутони не натиска.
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

  // обхождане на категориите
  private var walking = false
  private var round = 0 // номер на четенето: закъснели проверки от спряно четене не правят нищо
  private var category: CategoryMenu.Tile? = null
  private var menuSig: List<String> = emptyList()
  private var menuQuiet = 0
  private var readyTicks = 0
  private var tapping = false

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
      walking = false
      category = null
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
        // Ф Клуб: щом долното меню се появи, тръгваме сами — без „Чети“.
        if (state == State.READY && !ReaderSession.walked && CategoryMenu.supports(front)) {
          val l = look()
          readyTicks = if (l != null && (l.tiles != null || l.tab != null)) readyTicks + 1 else 0
          if (readyTicks >= 3) startReading()
        }
      } else if (front != null && front != packageName) {
        if (awaySince == 0L) awaySince = now
        bar?.visibility = View.GONE
        if (state == State.READING) finishReading()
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
    setState(State.READING)
    walking = !ReaderSession.walked && CategoryMenu.supports(ReaderSession.pkg)
    if (walking) goToMenu() else startList()
  }

  private fun startList() {
    steps = 0
    quiet = 0
    cancels = 0
    before = emptyMap()
    wentBack = false
    ReaderSession.newList()
    main.removeCallbacks(step)
    main.postDelayed(step, 700)
  }

  /** Краят на един списък: при обхождане следва другата категория. */
  private fun listEnded() {
    if (walking) leaveCategory() else finishReading()
  }

  private val step = object : Runnable {
    override fun run() {
      if (state != State.READING) return
      if (!ReaderSession.active) return finishReading()
      val fresh = capture()
      if (fresh == null) {
        // Прозорецът се сменя или е друго приложение; watch решава дали да спре.
        quiet++
      } else if (fresh > 0) {
        quiet = 0
      } else {
        quiet++
      }
      val c = category
      label?.text = if (c != null) "${ReaderSession.visited.size}. ${c.label}… не пипай екрана" else "Чета… ${ReaderSession.lines} надписа"
      steps++
      // Нищо не е помръднало: вероятно е краят на списъка, не чакаме толкова.
      if (fresh != null && before.isNotEmpty() && before == tops) quiet++
      // Списъкът се е плъзнал с инерция и нищо от предишния екран не се вижда: връщаме се малко назад.
      val jumped = fresh != null && !wentBack && skipped()
      wentBack = jumped
      if (fresh != null) before = HashMap(tops)
      if (jumped) Log.i(TAG, "прескочено, връщам назад")
      if (quiet >= QUIET_STEPS || steps >= MAX_STEPS) listEnded() else swipe(back = jumped) { next(it) }
    }
  }

  /** Има ли надписи, които са се сменили, без нито един от старите да се е преместил на новия екран. */
  private fun skipped(): Boolean {
    val moving = before.filter { (k, top) -> tops[k] != top }
    if (moving.size < 2) return false
    return moving.keys.none { it in tops }
  }

  private fun next(scrolled: Boolean) {
    if (state != State.READING) return
    if (scrolled) cancels = 0 else cancels++
    if (cancels >= 5) return listEnded()
    // В края на заредения списък даваме повече време — следващата страница може да идва от интернет.
    main.removeCallbacks(step)
    main.postDelayed(step, if (quiet == 0) 550L else 1400L)
  }

  private fun finishReading() {
    main.removeCallbacks(step)
    round++
    // Спряно по средата на категория: при „Още“ тя се чете отначало.
    category?.let { ReaderSession.visited.remove(it.key) }
    category = null
    val walkedAll = walking && ReaderSession.complete
    walking = false
    Log.i(TAG, "край: категории=${ReaderSession.categories} пропуснати=${ReaderSession.missed} стъпки=$steps надписи=${ReaderSession.lines}")
    setState(State.DONE)
    main.postDelayed(autoClose, if (walkedAll) 20_000 else 25_000)
  }

  // ------------------------------------------------------------ категориите на Ф Клуб

  private fun look(): CategoryMenu.Look? {
    // Android пази копие на екрана и след превъртане то може да е старо.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) clearCache()
    val root = rootInActiveWindow ?: return null
    if (root.packageName?.toString() != ReaderSession.pkg) return null
    return CategoryMenu.look(root, resources.displayMetrics.heightPixels, ReaderSession.menu)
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

  private fun goToMenu() {
    menuSig = emptyList()
    menuQuiet = 0
    val l = look()
    if (l?.tiles != null) return scanMenu()
    val tab = l?.tab
    if (tab != null) press(tab, byTouch = tab.clickable == null)
    poll(8000, { look()?.tiles != null }) { ok ->
      if (ok) {
        scanMenu()
      } else if (ReaderSession.categories > 0) {
        Log.i(TAG, "менюто с категории се изгуби")
        finishReading()
      } else {
        // Не разпознаваме брошурата: остава ръчното „Чети“ за отворения екран.
        Log.i(TAG, "няма меню с категории")
        ReaderSession.walked = true
        walking = false
        round++
        setState(State.READY)
      }
    }
  }

  /** Отваря първата непрочетена категория; ако всички на екрана са прочетени, превърта менюто. */
  private fun scanMenu() {
    val seen = look()
    val tiles = seen?.tiles ?: return goToMenu()
    if (ReaderSession.menu.isEmpty()) capture()
    ReaderSession.menu.addAll(tiles.map { it.key })
    tiles.firstOrNull { it.key !in ReaderSession.visited }?.let { return open(it, byTouch = it.clickable == null) }
    val sig = tiles.map { "${it.key}@${it.box.top}" }
    menuQuiet = if (sig == menuSig) menuQuiet + 1 else 0
    menuSig = sig
    if (menuQuiet >= 2) {
      Log.i(TAG, "край на менюто: ${tiles.map { it.label }}; други: ${seen.others}")
      ReaderSession.complete = true
      ReaderSession.walked = true
      return finishReading()
    }
    val mine = round
    swipe(back = false) { main.postDelayed({ if (state == State.READING && round == mine) scanMenu() }, 600) }
  }

  private fun open(tile: CategoryMenu.Tile, byTouch: Boolean) {
    ReaderSession.visited.add(tile.key)
    category = tile
    label?.text = "${ReaderSession.visited.size}. ${tile.label}…"
    val was = look()?.sig
    press(tile, byTouch)
    poll(5000, { look().let { it != null && it.tiles == null && it.sig != was } }) { ok ->
      val now = look()
      if (ok || (now != null && now.sig != was)) {
        poll(8000, { look()?.priced == true }) { priced ->
          if (priced) {
            startList()
          } else {
            ReaderSession.newList()
            steps = 0
            capture()
            leaveCategory()
          }
        }
      } else if (!byTouch) {
        // Не реагира на натискането: още един опит с докосване, на новото място на плочката.
        val again = now?.tiles?.firstOrNull { it.key == tile.key }
        if (again != null) open(again, byTouch = true) else skip(tile)
      } else {
        skip(tile)
      }
    }
  }

  private fun skip(tile: CategoryMenu.Tile) {
    Log.i(TAG, "не се отвори: ${tile.label}")
    ReaderSession.missed.add(tile.label)
    category = null
    goToMenu()
  }

  private fun leaveCategory() {
    category?.let {
      ReaderSession.addCategory(it.label, steps)
      Log.i(TAG, "категория ${it.label}: стъпки=$steps")
    }
    category = null
    performGlobalAction(GLOBAL_ACTION_BACK)
    poll(5000, { look()?.tiles != null }) { goToMenu() }
  }

  private fun press(tile: CategoryMenu.Tile, byTouch: Boolean) {
    if (!byTouch && tile.clickable?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) return
    // Лентата ни може да е точно над плочката — скриваме я за миг, за да не натиснем нея.
    val b = bar
    tapping = true
    b?.visibility = View.GONE
    val mine = round
    main.postDelayed({
      if (state == State.READING && round == mine) {
        val p = Path().apply { moveTo(tile.box.exactCenterX(), tile.box.exactCenterY()) }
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

  // ------------------------------------------------------------ четене на екрана

  private var nodes = 0

  /** Записва надписите от екрана; null, ако отпред не е приложението, за което е започнато четенето. */
  private fun capture(): Int? {
    val root = rootInActiveWindow ?: return null
    if (root.packageName?.toString() != ReaderSession.pkg) return null
    nodes = 0
    tops = HashMap()
    val texts = ArrayList<String>()
    val tree = walk(root, texts, 0)
    tops.values.removeAll { it == Int.MIN_VALUE }
    if (tree == null) return 0
    category?.let { tree.put("k", it.label) }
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
        label?.text = if (CategoryMenu.supports(ReaderSession.pkg) && !ReaderSession.walked) "Търся брошурата…" else "Отвори офертите и натисни"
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
          n == 0 -> "Прочетох ${ReaderSession.lines} надписа"
          ReaderSession.complete -> "Прочетох всички $n категории"
          else -> "Спрях след $n категории"
        }
        go?.text = "▶ Още"
        stop?.text = "✓ Готово"
      }
    }
    go?.visibility = if (s == State.READING) View.GONE else View.VISIBLE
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
