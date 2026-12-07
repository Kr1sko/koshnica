package bg.koshnica.testshop;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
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
 * Измислен магазин само за проверката на емулатор, подреден като Ф Клуб: раздел „Брошура“ с категории, офертите са вътре.
 * Оферти 0..59 са в категориите, 60..71 — в отделен раздел „Промо“ (обикновен списък).
 */
public class Main extends Activity {
  static final String[] KINDS = {"Шампоан", "Душ гел", "Препарат", "Омекотител", "Паста за зъби", "Сапун"};
  // Последните две ги няма в списъка на четеца, едната е празна, а редът „Активирай…“ не бива да се натиска.
  static final String[] CATS = {
    "Готови храни", "Замразени храни", "Месни продукти и риба", "Млечни продукти и яйца", "Напитки",
    "Козметика/лична грижа", "За дома и офиса", "Основни храни и консерви", "Плодове и зеленчуци",
    "Био и специализирани храни", "Хлебни изделия", "Храни за животни", "За бебето и детето", "Сладко и солено",
    "Активирай всички", "Алкохол", "Перилни и почистващи",
  };
  static final int EMPTY = 3, TRAP = 14;
  // Козметика с превъртане, перилни с превъртане, останалите по малко.
  static final int[] COUNT = {3, 2, 2, 0, 3, 18, 2, 3, 1, 2, 2, 1, 2, 3, 0, 2, 14};

  LinearLayout body;
  boolean inCategory;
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
    ListView list = new ListView(this);
    list.setAdapter(new BaseAdapter() {
      public int getCount() { return (ids.size() + 1) / 2; }
      public Object getItem(int i) { return i; }
      public long getItemId(int i) { return i; }
      public View getView(int i, View old, ViewGroup parent) {
        LinearLayout row = new LinearLayout(Main.this);
        for (int j = 2 * i; j < 2 * i + 2; j++) {
          View v = j < ids.size() ? card(ids.get(j)) : new View(Main.this);
          row.addView(v, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        }
        return row;
      }
    });
    show(title, list);
  }

  static List<Integer> range(int from, int to) {
    List<Integer> r = new ArrayList<>();
    for (int i = from; i < to; i++) r.add(i);
    return r;
  }

  void menu() {
    page++;
    inCategory = false;
    LinearLayout col = new LinearLayout(this);
    col.setOrientation(LinearLayout.VERTICAL);
    for (int i = 0; i < CATS.length; i += 2) {
      LinearLayout row = new LinearLayout(this);
      for (int j = i; j < i + 2; j++) {
        if (j >= CATS.length) {
          row.addView(new View(this), new LinearLayout.LayoutParams(0, dp(80), 1));
          continue;
        }
        final int id = j;
        LinearLayout tile = new LinearLayout(this);
        tile.setPadding(dp(24), dp(16), dp(4), dp(16));
        tile.setBackgroundColor(Color.WHITE);
        tile.addView(text(CATS[j], 15));
        tile.setOnClickListener(v -> open(id));
        row.addView(tile, new LinearLayout.LayoutParams(0, dp(80), 1));
      }
      col.addView(row);
    }
    ScrollView s = new ScrollView(this);
    s.addView(col);
    show("Брошура", s);
  }

  void open(int id) {
    if (id == TRAP) {
      Log.e("TestShop", "ЗАБРАНЕНО: " + CATS[id]);
      return;
    }
    Log.i("TestShop", "отворена " + CATS[id]);
    inCategory = true;
    int mine = ++page;
    show(CATS[id], text("Зареждане", 14));
    int from = 0;
    for (int i = 0; i < id; i++) from += COUNT[i];
    List<Integer> ids = range(from, from + COUNT[id]);
    new Handler().postDelayed(() -> {
      if (page != mine) return;
      if (id == EMPTY) show(CATS[id], text("Няма оферти", 14));
      else list(CATS[id], ids);
    }, 1500);
  }

  void home() {
    page++;
    inCategory = false;
    show("Здравей", text("Събери точки с картата", 16));
  }

  @Override
  public void onBackPressed() {
    if (inCategory) menu();
    else super.onBackPressed();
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
    for (String s : new String[] {"Начало", "Карта", "Промо", "Брошура"}) {
      TextView t = text(s, 13);
      t.setOnClickListener(v -> {
        if (s.equals("Брошура")) menu();
        else if (s.equals("Промо")) { page++; inCategory = false; list("Промо", range(60, 72)); }
        else home();
      });
      if (s.equals("Промо")) {
        t.postDelayed(() -> {
          int[] p = new int[2];
          t.getLocationOnScreen(p);
          Log.i("TestShop", "промо " + (p[0] + t.getWidth() / 2) + " " + (p[1] + t.getHeight() / 2));
        }, 1000);
      }
      nav.addView(t, new LinearLayout.LayoutParams(0, dp(56), 1));
    }
    root.addView(nav);
    setContentView(root);
    home();
  }
}
