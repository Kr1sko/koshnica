import { promoTruth, stockUp, type PromoTruth, type Stats } from './history';
import { matches, tokens, type IndexedItem } from './search';
import type { Size } from './units';
import {
  refKey, type BasketItem, type BrochureOffer, type CardId, type ChainId, type Promo, type Settings,
} from './types';

export type Week = 'now' | 'next';

/** Една конкретна цена, на която потребителят може да купи продукта. */
export type Offer = {
  c: ChainId;
  k: string;
  price: number; // цената, която ще плати (с картите, които има)
  regular: number | null; // обичайна цена
  discount: number; // %
  card: CardId | null; // ако цената е с карта
  source: 'kzp' | 'brochure';
  from?: string;
  to?: string;
  ns?: number; // в колко обекта в града (само kzp)
  nt?: number;
  unit?: string;
  note?: string;
  ai?: boolean;
  /** Истинска ли е отстъпката спрямо цените за последните 3 месеца (ако имаме история). */
  truth?: PromoTruth | null;
};

export type Deal = {
  item: BasketItem;
  product: IndexedItem;
  offer: Offer;
  saving: number; // за месечното количество, спрямо обичайно платената цена
  stock: boolean; // трайна стока на най-ниската си цена от 3 месеца — купи за 2–3 месеца
};

export type StoreDeals = { chain: ChainId; deals: Deal[]; saving: number };
export type WeekDeals = { byItem: Map<string, Deal[]>; byStore: StoreDeals[] };
export type AllDeals = Record<Week, WeekDeals> & {
  /** Най-добрата оферта за всеки продукт (не само от кошницата). */
  best: Record<Week, Map<string, Offer>>;
};

// ------------------------------------------------------------ дати
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** [днес, неделя] и [следващ понеделник, следваща неделя]. */
export function weekRanges(now = new Date()): Record<Week, [string, string]> {
  const day = (now.getDay() + 6) % 7; // понеделник = 0
  const sun = new Date(now);
  sun.setDate(now.getDate() + (6 - day));
  const nextMon = new Date(sun);
  nextMon.setDate(sun.getDate() + 1);
  const nextSun = new Date(nextMon);
  nextSun.setDate(nextMon.getDate() + 6);
  return { now: [iso(now), iso(sun)], next: [iso(nextMon), iso(nextSun)] };
}

const overlaps = (a: [string, string], from: string, to: string) => from <= a[1] && to >= a[0];

// ------------------------------------------------------------ оферти
export function brochureOffer(o: BrochureOffer, catalogPrice: number | null, cards: Set<CardId>): Offer | null {
  const regular = o.op ?? catalogPrice ?? null;
  const candidates: { price: number; card: CardId | null }[] = [];
  if (o.p != null) candidates.push({ price: o.p, card: null });
  if (o.card && cards.has(o.card)) {
    const cp = o.cp ?? (regular != null && o.cd ? Math.round(regular * (1 - o.cd / 100) * 100) / 100 : null);
    if (cp != null) candidates.push({ price: cp, card: o.card });
  }
  if (!candidates.length) return null;
  const best = candidates.reduce((a, b) => (b.price < a.price ? b : a));
  // „Акция 17.99 €“ без стара цена: цената важи, но с колко е намалена, не знаем — и не го твърдим.
  const claimed = (best.card ? o.cd : o.d) ?? 0;
  if (o.reg || (regular != null && best.price >= regular)) return null; // няма реална отстъпка
  return {
    c: o.c, k: o.k, price: best.price, regular, card: best.card,
    discount: regular != null ? Math.round(100 * (1 - best.price / regular)) : claimed,
    source: 'brochure', from: o.from, to: o.to, unit: o.u, note: o.note || undefined, ai: o.ai,
  };
}

function kzpOffer(p: Promo): Offer {
  return { c: p.c, k: p.k, price: p.s, regular: p.p, discount: p.d, card: null, source: 'kzp', ns: p.ns, nt: p.nt };
}

/** Кои продукти от каталога отговарят на артикула от кошницата. */
export function productsForItem(item: BasketItem, byKey: Map<string, IndexedItem>, index: IndexedItem[]): IndexedItem[] {
  const out = new Map<string, IndexedItem>();
  for (const r of item.products) {
    const p = byKey.get(refKey(r));
    if (p) out.set(refKey(r), p);
  }
  const kw = tokens(item.keywords || '');
  // „Марката няма значение“: само продукти от същия раздел — „банани“ са плодове, не бебешко пюре с банани.
  const grp = item.group;
  if (kw.length) {
    for (const p of index) {
      if (grp && p.src === 'kzp' && p.grp !== grp && p.grp !== 'other') continue;
      if (matches(p, kw)) out.set(refKey(p), p);
    }
  }
  return [...out.values()];
}

/**
 * Най-честата разфасовка сред намерените продукти. Когато потребителят не е казал грамаж,
 * сравняваме по нея (на кг/л, с подобните), а не по цена на опаковка: иначе 200 г винаги „печели“ пред 1 кг.
 */
export function typicalSize(products: IndexedItem[]): Size | undefined {
  const count = new Map<string, { s: Size; n: number }>();
  for (const p of products) {
    const s = p.size;
    if (!s || s.loose) continue;
    const k = `${s.u}|${s.q}`;
    const e = count.get(k) ?? { s: { q: s.q, u: s.u }, n: 0 };
    e.n++;
    count.set(k, e);
  }
  let best: { s: Size; n: number } | undefined;
  for (const e of count.values()) if (!best || e.n > best.n) best = e;
  return best?.s;
}

/** Веригите, които потребителят следи (Metro само с карта). */
export function enabledChains(settings: Settings): Set<ChainId> {
  const cards = new Set(settings?.cards ?? []);
  return new Set((settings?.chains ?? []).filter((c) => c !== 'metro' || cards.has('metro_card')));
}

export function computeDeals(
  basket: BasketItem[],
  index: IndexedItem[],
  byKey: Map<string, IndexedItem>,
  promos: Promo[],
  brochures: BrochureOffer[],
  settings: Settings,
  productsByItem?: Map<string, IndexedItem[]>,
  stats?: Stats,
): AllDeals {
  const cards = new Set(settings?.cards ?? []);
  const enabled = enabledChains(settings);
  const ranges = weekRanges();

  // Най-добрата оферта за всеки продукт и седмица.
  const best: Record<Week, Map<string, Offer>> = { now: new Map(), next: new Map() };
  const put = (w: Week, o: Offer) => {
    const key = refKey(o);
    if (stats && o.truth === undefined) o.truth = promoTruth(o.price, o.discount, stats[key]);
    const prev = best[w].get(key);
    if (!prev || o.price < prev.price) best[w].set(key, o);
  };
  for (const p of promos) if (enabled.has(p.c)) put('now', kzpOffer(p));
  for (const b of brochures) {
    if (!enabled.has(b.c)) continue;
    // Обичайната цена е само от КЗП или онлайн каталога: при продукт, познат само от брошурата, p е самата оферта.
    const prod = byKey.get(refKey(b));
    const o = brochureOffer(b, prod?.src === 'kzp' ? prod.p : null, cards);
    if (!o) continue;
    for (const w of ['now', 'next'] as Week[]) if (overlaps(ranges[w], b.from, b.to)) put(w, o);
  }

  productsByItem ??= new Map(basket.map((it) => [it.id, productsForItem(it, byKey, index)]));
  const result = { best } as AllDeals;
  for (const w of ['now', 'next'] as Week[]) {
    const byItem = new Map<string, Deal[]>();
    for (const item of basket) {
      const deals: Deal[] = [];
      for (const product of productsByItem!.get(item.id) ?? []) {
        const offer = best[w].get(refKey(product));
        if (!offer) continue;
        // Спестяването е спрямо това, което се плаща обикновено, а не спрямо надутата „стара“ цена.
        const ref = offer.truth ? offer.truth.usual : offer.regular;
        const saving = ref != null ? Math.max(0, ref - offer.price) * Math.max(1, item.qty) : 0;
        const stock = stockUp(offer.price, product.grp, stats?.[refKey(product)]);
        deals.push({ item, product, offer, saving, stock });
      }
      deals.sort((a, b) => a.offer.price - b.offer.price);
      if (deals.length) byItem.set(item.id, deals);
    }

    const storeMap = new Map<ChainId, Map<string, Deal>>();
    for (const deals of byItem.values()) {
      for (const d of deals) {
        const m = storeMap.get(d.offer.c) ?? new Map<string, Deal>();
        const prev = m.get(d.item.id);
        if (!prev || d.offer.price < prev.offer.price) m.set(d.item.id, d);
        storeMap.set(d.offer.c, m);
      }
    }
    const byStore: StoreDeals[] = [...storeMap.entries()].map(([chain, m]) => {
      const deals = [...m.values()].sort((a, b) => b.saving - a.saving);
      return { chain, deals, saving: deals.reduce((s, d) => s + d.saving, 0) };
    });
    byStore.sort((a, b) => b.deals.length - a.deals.length || b.saving - a.saving);
    result[w] = { byItem, byStore };
  }
  return result;
}

/** Спестяване, ако всеки продукт се купи там, където е най-изгоден. */
export function bestTotal(byItem: Map<string, Deal[]>) {
  let s = 0;
  for (const deals of byItem.values()) s += Math.max(...deals.map((d) => d.saving));
  return s;
}

/** „−35%“, а ако магазинът не е обявил стара цена и нямаме история — „в брошурата“. */
export function promoLabel(o: Offer, real = false): string {
  const pct = o.truth && (real || !o.discount) ? o.truth.real : o.discount;
  return pct > 0 ? `−${pct}%` : 'в брошурата';
}

export const eur = (v: number) => `€${v.toFixed(2)}`;
