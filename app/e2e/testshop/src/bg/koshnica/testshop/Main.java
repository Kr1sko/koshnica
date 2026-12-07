package bg.koshnica.testshop;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Измислен магазин само за проверката на емулатор: 60 оферти в две колони, които се превъртат. */
public class Main extends Activity {
  static final int N = 60;
  static final String[] KINDS = {"Шампоан", "Душ гел", "Препарат", "Омекотител", "Паста за зъби", "Сапун"};

  TextView text(String s, int size) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextSize(size);
    return t;
  }

  static String eur(int cents) {
    return String.format(Locale.ROOT, "%d,%02d €", cents / 100, cents % 100);
  }

  View card(int i) {
    LinearLayout c = new LinearLayout(this);
    c.setOrientation(LinearLayout.VERTICAL);
    c.setPadding(24, 24, 24, 24);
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

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.addView(text("Оферти", 24));
    ListView list = new ListView(this);
    list.setAdapter(new BaseAdapter() {
      public int getCount() { return N / 2; }
      public Object getItem(int i) { return i; }
      public long getItemId(int i) { return i; }
      public View getView(int i, View old, ViewGroup parent) {
        LinearLayout row = new LinearLayout(Main.this);
        row.addView(card(2 * i), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        row.addView(card(2 * i + 1), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        return row;
      }
    });
    root.addView(list, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
    LinearLayout nav = new LinearLayout(this);
    for (String s : new String[] {"Начало", "Карта", "Ваучери", "Брошура"}) {
      nav.addView(text(s, 13), new LinearLayout.LayoutParams(0, 140, 1));
    }
    root.addView(nav);
    setContentView(root);
  }
}
