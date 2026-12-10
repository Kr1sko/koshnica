package bg.koshnica.testshop;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.provider.Settings;
import android.util.Log;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Измислен магазин само за проверката на емулатор. Събира различните подредби, които четецът трябва да познае сам:
 *  - „Брошура“: меню с категории (като Ф Клуб); оферти 0..59 и 94..112. Подкатегориите са по всички познати начини:
 *    „Напитки“ — още едно меню; „Сладко и солено“ — само три плочки; „Месни продукти“ — табове над списъка, които
 *    не се побират на екрана; „Хлебни изделия“ — редове с ленти настрани, единият с „Виж всички“; „Козметика“ —
 *    „Зареди още“ в края на списъка
 *  - „Каталози“: корици със срок; страници, които се разлистват настрани (60..75) и зареждат офертите със закъснение,
 *    брошура само от снимки (сменя се само номерът на страницата), връзка към друго приложение
 *  - „Ваучери“: списък (76..87), в който не бива да се натиска нищо
 *  - „Седмични оферти“: вход само на началния екран (88..93)
 */
public class Main extends Activity {
  static final String[] KINDS = {"Шампоан", "Душ гел", "Препарат", "Омекотител", "Паста за зъби", "Сапун"};
  // Последните две ги няма в списъка на четеца, едната е празна, а редът „Активирай…“ не бива да се натиска.
  static final String[] CATS = {
    "Готови храни", "Замразени храни", "Месни продукти и риба", "Млечни продукти и яйца", "Напитки",
    "Козметика/лична грижа", "За дома и офиса", "Основни храни и консерви", "Плодове и зеленчуци",
    "Био и специализирани храни", "Хлебни изделия", "Храни за животни", "За бебето и детето", "Сладко и солено",
    "Активирай всички", "Алкохол", "Перилни и почистващи", "Кафетерия",
  };
  static final int EMPTY = 3, TRAP = 14, STUBBORN = 17; // „Кафетерия“ се отваря чак от третия път
  int stubborn;
  // Козметика с превъртане, перилни с превъртане, останалите по малко.
  static final int[] COUNT = {3, 2, 2, 0, 3, 16, 2, 3, 1, 2, 2, 1, 2, 3, 0, 2, 14, 2};

  static final String[] DRINKS = {"Вода", "Сокове", "Кафе и чай", "Бира"};
  static final int DRINKS_CAT = 4;
  static final int MORE_CAT = 5, SHOWN = 10; // „Зареди още“ след първите десет
  static final String[] SWEET = {"Шоколад", "Бисквити", "Чипс"};
  static final int SWEET_CAT = 13;
  // Табовете: първият е с двете оферти на категорията, другите — нови от 94 нататък, последният е празен.
  static final String[] MEAT = {"Пилешко", "Свинско", "Телешко", "Риба", "Колбаси", "Кайма", "Агнешко"};
  static final int[] MEAT_N = {2, 1, 1, 3, 2, 1, 0};
  static final int MEAT_CAT = 2;
  // Хляб: двете оферти на категорията и 102..107; в лентата се виждат само шест. Кифли: 108..112, само в лентата.
  static final int BREAD_CAT = 10, BREAD_SEEN = 6;

  LinearLayout body;
  Runnable back; // къде води „назад“; null = началния екран
  boolean atHome;
  int page;

  TextView text(String s, int size) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextSize(size);
    return t;
  }

  int dp(int v) {
    return Math.round(v * getResources().getDisplayMetrics().density);
  }

  static String eur(int cents) {
    return String.format(Locale.ROOT, "%d,%02d €", cents / 100, cents % 100);
  }

  View card(int i) {
    LinearLayout c = new LinearLayout(this);
    c.setOrientation(LinearLayout.VERTICAL);
    c.setPadding(24, 24, 24, 24);
    c.setOnClickListener(v -> Log.e("TestShop", "ЗАБРАНЕНО: натисната оферта " + i));
    c.addView(text("-25%", 14));
    c.addView(text(KINDS[i % KINDS.length] + " Марка" + (char) ('А' + i / 6), 16));
    c.addView(text((200 + i) + " мл", 13));
    LinearLayout p = new LinearLayout(this);
    p.addView(text(eur(300 + 3 * i), 20));
    p.addView(text("  ", 13));
    p.addView(text(eur(400 + 4 * i), 13));
    c.addView(p);
    c.addView(text("Валидна до " + new SimpleDateFormat("dd.MM.yyyy", Locale.ROOT).format(new Date(System.currentTimeMillis() + 5 * 86400000L)), 12));
    return c;
  }

  void show(String title, View content) {
    body.removeAllViews();
    body.addView(text(title, 24));
    body.addView(content, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
  }

  void list(String title, List<Integer> ids) {
    show(title, listView(ids, ids.size()));
  }

  ListView listView(List<Integer> ids, int first) {
    ListView list = new ListView(this);
    int[] n = {first};
    BaseAdapter[] ours = {null};
    if (first < ids.size()) {
      TextView more = text("Зареди още", 16);
      more.setPadding(dp(16), dp(16), dp(16), dp(16));
      more.setOnClickListener(v -> {
        Log.i("TestShop", "зареди още");
        n[0] = ids.size();
        list.removeFooterView(more);
        ours[0].notifyDataSetChanged();
      });
      list.addFooterView(more);
    }
    ours[0] = new BaseAdapter() {
      public int getCount() { return (n[0] + 1) / 2; }
      public Object getItem(int i) { return i; }
      public long getItemId(int i) { return i; }
      public View getView(int i, View old, ViewGroup parent) {
        LinearLayout row = new LinearLayout(Main.this);
        for (int j = 2 * i; j < 2 * i + 2; j++) {
          View v = j < n[0] ? card(ids.get(j)) : new View(Main.this);
          row.addView(v, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        }
        return row;
      }
    };
    list.setAdapter(ours[0]);
    return list;
  }

  /** Табове над списъка: лентата не се побира и се плъзга; натиснатият таб сменя само списъка. */
  void meat(int t) {
    go(this::menu);
    Log.i("TestShop", "таб " + MEAT[t]);
    LinearLayout chips = new LinearLayout(this);
    for (int i = 0; i < MEAT.length; i++) {
      final int k = i;
      TextView c = text(MEAT[i], 15);
      c.setPadding(dp(22), dp(12), dp(22), dp(12));
      c.setBackgroundColor(i == t ? Color.rgb(210, 235, 225) : Color.WHITE);
      c.setOnClickListener(v -> meat(k));
      chips.addView(c);
    }
    HorizontalScrollView bar = new HorizontalScrollView(this);
    bar.addView(chips);
    LinearLayout page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.addView(bar);
    int from = EXTRA;
    for (int i = 1; i < t; i++) from += MEAT_N[i];
    List<Integer> ids = t == 0 ? range(first(MEAT_CAT), first(MEAT_CAT) + 2) : range(from, from + MEAT_N[t]);
    page.addView(ids.isEmpty() ? text("Няма оферти", 14) : listView(ids, ids.size()), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
    show(CATS[MEAT_CAT], page);
  }

  static final int EXTRA = 94;

  static List<Integer> breadIds() {
    List<Integer> r = range(first(BREAD_CAT), first(BREAD_CAT) + 2);
    r.addAll(range(102, 108));
    return r;
  }

  /** Редове с ленти настрани, както в магазините; „Виж всички“ има само до „Хляб“. */
  void bread() {
    go(this::menu);
    LinearLayout col = new LinearLayout(this);
    col.setOrientation(LinearLayout.VERTICAL);
    col.addView(header("Хляб", true));
    col.addView(carousel(breadIds().subList(0, BREAD_SEEN)));
    col.addView(header("Кифли", false));
    col.addView(carousel(range(108, 113)));
    ScrollView s = new ScrollView(this);
    s.addView(col);
    show(CATS[BREAD_CAT], s);
  }

  View header(String name, boolean all) {
    LinearLayout h = new LinearLayout(this);
    h.setPadding(dp(16), dp(12), dp(16), dp(4));
    h.addView(text(name, 18), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
    if (all) {
      TextView a = text("Виж всички", 14);
      a.setPadding(dp(8), dp(8), dp(8), dp(8));
      a.setOnClickListener(v -> {
        Log.i("TestShop", "виж всички " + name);
        go(this::bread);
        list(name, breadIds());
      });
      h.addView(a);
    }
    return h;
  }

  /** Лента настрани, която прави картите чак когато стигнат до екрана — като списъците в истинските приложения. */
  View carousel(List<Integer> ids) {
    LinearLayout row = new LinearLayout(this);
    int w = getResources().getDisplayMetrics().widthPixels * 45 / 100;
    int[] added = {0};
    row.addView(new View(this), new LinearLayout.LayoutParams(w, 1)); // място отдясно, за да има накъде да се плъзга
    Runnable add = () -> row.addView(card(ids.get(added[0]++)), row.getChildCount() - 1, new LinearLayout.LayoutParams(w, ViewGroup.LayoutParams.WRAP_CONTENT));
    HorizontalScrollView hs = new HorizontalScrollView(this) {
      @Override protected void onScrollChanged(int l, int t, int ol, int ot) {
        super.onScrollChanged(l, t, ol, ot);
        int need = Math.min(ids.size(), (l + getWidth()) / w + 2);
        while (added[0] < need) add.run();
      }
    };
    int need = Math.min(ids.size(), getResources().getDisplayMetrics().widthPixels / w + 1);
    while (added[0] < need) add.run();
    hs.addView(row);
    return hs;
  }

  static List<Integer> range(int from, int to) {
    List<Integer> r = new ArrayList<>();
    for (int i = from; i < to; i++) r.add(i);
    return r;
  }

  interface Pick { void at(int i); }

  View grid(String[] names, int height, Pick pick) {
    LinearLayout col = new LinearLayout(this);
    col.setOrientation(LinearLayout.VERTICAL);
    for (int i = 0; i < names.length; i += 2) {
      LinearLayout row = new LinearLayout(this);
      for (int j = i; j < i + 2; j++) {
        if (j >= names.length) {
          row.addView(new View(this), new LinearLayout.LayoutParams(0, dp(height), 1));
          continue;
        }
        final int id = j;
        LinearLayout tile = new LinearLayout(this);
        tile.setPadding(dp(24), dp(16), dp(4), dp(16));
        tile.setBackgroundColor(Color.WHITE);
        tile.addView(text(names[j], 15));
        tile.setOnClickListener(v -> pick.at(id));
        row.addView(tile, new LinearLayout.LayoutParams(0, dp(height), 1));
      }
      col.addView(row);
    }
    ScrollView s = new ScrollView(this);
    s.addView(col);
    return s;
  }

  void go(Runnable backTo) {
    page++;
    atHome = false;
    back = backTo;
  }

  void menu() {
    go(null);
    show("Брошура", grid(CATS, 80, this::open));
  }

  static int first(int id) {
    int from = 0;
    for (int i = 0; i < id; i++) from += COUNT[i];
    return from;
  }

  void open(int id) {
    if (id == TRAP) {
      Log.e("TestShop", "ЗАБРАНЕНО: " + CATS[id]);
      return;
    }
    if (id == STUBBORN && ++stubborn < 3) return;
    Log.i("TestShop", "отворена " + CATS[id]);
    if (id == MEAT_CAT) {
      meat(0);
      return;
    }
    if (id == BREAD_CAT) {
      bread();
      return;
    }
    if (id == SWEET_CAT) {
      go(this::menu);
      show(CATS[id], grid(SWEET, 80, i -> {
        Log.i("TestShop", "отворена " + SWEET[i]);
        go(() -> open(SWEET_CAT));
        list(SWEET[i], range(first(id) + i, first(id) + i + 1));
      }));
      return;
    }
    if (id == DRINKS_CAT) {
      go(this::menu);
      // Три напитки: по една в първите три, „Бира“ е празна.
      show("Напитки", grid(DRINKS, 80, i -> {
        Log.i("TestShop", "отворена " + DRINKS[i]);
        go(() -> open(DRINKS_CAT));
        if (i == 3) show("Бира", text("Няма оферти", 14));
        else list(DRINKS[i], range(first(id) + i, first(id) + i + 1));
      }));
      return;
    }
    go(this::menu);
    int mine = page;
    show(CATS[id], text("Зареждане", 14));
    List<Integer> ids = range(first(id), first(id) + COUNT[id]);
    new Handler().postDelayed(() -> {
      if (page != mine) return;
      if (id == EMPTY) show(CATS[id], text("Няма оферти", 14));
      else if (id == MORE_CAT) show(CATS[id], listView(ids, SHOWN));
      else list(CATS[id], ids);
    }, 1500);
  }

  void catalogs() {
    go(null);
    show("Каталози", grid(new String[] {"Седмичен 03.12 - 09.12", "Коледен 03.12 - 30.12", "Рецепти 01.12 - 31.12"}, 150, i -> {
      Log.i("TestShop", "отворен каталог " + i);
      if (i == 2) {
        startActivity(new Intent(Settings.ACTION_SETTINGS));
        return;
      }
      go(this::catalogs);
      pages(i == 1, 0);
    }));
  }

  /** Страници, които се сменят с плъзгане настрани. Нарочно не се водят „превъртащи се“ — както във вградените брошури. */
  void pages(boolean pictures, int n) {
    LinearLayout p = new LinearLayout(this) {
      float x;
      @Override public boolean onInterceptTouchEvent(MotionEvent e) {
        if (e.getAction() == MotionEvent.ACTION_DOWN) x = e.getX();
        return e.getAction() == MotionEvent.ACTION_MOVE && Math.abs(e.getX() - x) > dp(20);
      }
      @Override public boolean onTouchEvent(MotionEvent e) {
        if (e.getAction() == MotionEvent.ACTION_UP) {
          int to = e.getX() < x - dp(60) ? n + 1 : e.getX() > x + dp(60) ? n - 1 : n;
          if (to != n && to >= 0 && to < 8) pages(pictures, to);
        }
        return true;
      }
    };
    p.setOrientation(LinearLayout.VERTICAL);
    p.addView(text((n + 1) + " / 8", 12));
    int mine = ++page;
    if (pictures) {
      ImageView img = new ImageView(this);
      img.setBackgroundColor(Color.rgb(200, 40 + 20 * n, 60));
      img.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
      p.addView(img, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    } else {
      new Handler().postDelayed(() -> {
        if (page != mine) return;
        p.addView(card(60 + 2 * n));
        p.addView(card(61 + 2 * n));
      }, 1800);
    }
    show(pictures ? "Коледен" : "Седмичен", p);
  }

  void home() {
    page++;
    atHome = true;
    back = null;
    LinearLayout h = new LinearLayout(this);
    h.setOrientation(LinearLayout.VERTICAL);
    h.addView(text("Събери точки с картата", 16));
    TextView t = text("Седмични оферти", 18);
    t.setPadding(0, dp(16), 0, dp(16));
    t.setOnClickListener(v -> { go(null); list("Седмични оферти", range(88, 94)); });
    h.addView(t);
    show("Здравей", h);
  }

  @Override
  public void onBackPressed() {
    if (atHome) super.onBackPressed();
    else if (back != null) back.run();
    else home();
  }

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    body = new LinearLayout(this);
    body.setOrientation(LinearLayout.VERTICAL);
    root.addView(body, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
    LinearLayout nav = new LinearLayout(this);
    for (String s : new String[] {"Начало", "Брошура", "Каталози", "Ваучери", "Профил"}) {
      TextView t = text(s, 12);
      t.setOnClickListener(v -> {
        if (s.equals("Брошура")) menu();
        else if (s.equals("Каталози")) catalogs();
        else if (s.equals("Ваучери")) { go(null); list("Ваучери", range(76, 88)); }
        else if (s.equals("Профил")) Log.e("TestShop", "ЗАБРАНЕНО: профил");
        else home();
      });
      nav.addView(t, new LinearLayout.LayoutParams(0, dp(56), 1));
    }
    root.addView(nav);
    setContentView(root);
    home();
  }
}
