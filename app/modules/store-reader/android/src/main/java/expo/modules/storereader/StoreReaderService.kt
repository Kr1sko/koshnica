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
 * надписите от екрана. Не говори със сървърите на магазина, не натиска бутони в приложението му и не пише в полета.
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
        showBar()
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
    steps = 0
    quiet = 0
    cancels = 0
    before = emptyMap()
    wentBack = false
    main.removeCallbacks(autoClose)
    setState(State.READING)
    main.postDelayed(step, 700)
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
      label?.text = "Чета… ${ReaderSession.lines} надписа"
      steps++
      // Нищо не е помръднало: вероятно е краят на списъка, не чакаме толкова.
      if (fresh != null && before.isNotEmpty() && before == tops) quiet++
      // Списъкът се е плъзнал с инерция и нищо от предишния екран не се вижда: връщаме се малко назад.
      val jumped = fresh != null && !wentBack && skipped()
      wentBack = jumped
      if (fresh != null) before = HashMap(tops)
      if (jumped) Log.i(TAG, "прескочено, връщам назад")
      if (quiet >= QUIET_STEPS || steps >= MAX_STEPS) finishReading() else swipe(back = jumped)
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
    if (cancels >= 5) return finishReading()
    // В края на заредения списък даваме повече време — следващата страница може да идва от интернет.
    main.postDelayed(step, if (quiet == 0) 550L else 1400L)
  }

  private fun finishReading() {
    main.removeCallbacks(step)
    Log.i(TAG, "край: стъпки=$steps надписи=${ReaderSession.lines}")
    setState(State.DONE)
    main.postDelayed(autoClose, 25_000)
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
  private fun swipe(back: Boolean) {
    val m = resources.displayMetrics
    val x = m.widthPixels * 0.5f
    val low = m.heightPixels * 0.64f
    val high = m.heightPixels * 0.36f
    val from = if (back) high else low
    val to = if (back) low else high
    val drag = Path().apply { moveTo(x, from); lineTo(x, to) }
    val done = object : GestureResultCallback() {
      override fun onCompleted(g: GestureDescription?) = next(true)
      override fun onCancelled(g: GestureDescription?) = next(false)
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(drag, 0, 900)).build()
      if (!dispatchGesture(g, done, main)) next(false)
      return
    }
    val first = GestureDescription.StrokeDescription(drag, 0, 400, true)
    val ok = dispatchGesture(
      GestureDescription.Builder().addStroke(first).build(),
      object : GestureResultCallback() {
        override fun onCompleted(g: GestureDescription?) {
          val hold = Path().apply { moveTo(x, to); lineTo(x, to - 1f) }
          val second = first.continueStroke(hold, 0, 300, false)
          if (!dispatchGesture(GestureDescription.Builder().addStroke(second).build(), done, main)) next(false)
        }

        override fun onCancelled(g: GestureDescription?) = next(false)
      },
      main,
    )
    if (!ok) next(false)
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
        label?.text = "Отвори офертите и натисни"
        go?.text = "▶ Чети"
        stop?.text = "✕"
      }
      State.READING -> {
        label?.text = "Чета… не пипай екрана"
        go?.text = ""
        stop?.text = "■ Стоп"
      }
      State.DONE -> {
        label?.text = "Прочетох ${ReaderSession.lines} надписа"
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
