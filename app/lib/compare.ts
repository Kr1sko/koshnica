/**
 * Къде е най-евтино и колко струва кошницата във всеки магазин.
 *
 * За всеки продукт от кошницата и всяка верига в града се взима най-ниската цена за седмицата:
 * промоция (КЗП или брошура, с картите на потребителя) или обичайната цена в града.
 * Ако за продукта е зададена разфасовка (500 г), цените се сравняват на кг/л и се приемат и подобни
 * разфасовки (Лакрима 1 кг на промоция вместо 500 г). Сметката е за месечното количество.
 */
import type { Offer, Week } from './deals';
import type { IndexedItem } from './search';
import { refKey, type BasketItem, type ChainId, type LastPrice } from './types';
import { sizeFits, unitPrice, type Size } from './units';

export type PricePoint = {
  product: IndexedItem;
  price: number; // цената на опаковката тази седмица
  regular: number | null; // обичайната цена в града
  promo: Offer | null; // ако price е промоционална
  size: Size | null;
  unit: number | null; // цена за 1 кг / л / бр.
  cost: number; // за месечното количество
  approx: boolean; // грамажът на продукта не е известен — смятаме го като търсения
  /**
   * Няма потвърдена цена тази седмица (продуктът е бил в брошура, но магазинът не е длъжен да казва
   * цената му извън нея) — price е последната известна. Показва се в жълто.
   */
  stale: LastPrice | null;
};

export type ItemCompare = {
  item: BasketItem;
  byChain: Map<ChainId, PricePoint>;
  best: PricePoint | null;
};

export type StoreTotal = {
  chain: ChainId;
  total: number; // само за продуктите, които има в този магазин
  lines: { item: BasketItem; point: PricePoint }[];
  missing: BasketItem[];
  /** Липсващите тук, купени там, където са най-евтини — за да се сравнява цялата кошница. */
  elsewhere: { item: BasketItem; point: PricePoint }[];
  full: number; // total + elsewhere
  approx: boolean;
  stale: number; // колко от цените тук са непотвърдени (последни известни)
};

export type BasketCompare = {
  items: Map<string, ItemCompare>;
  stores: StoreTotal[]; // най-пълните и най-евтините първи
  mixed: number; // ако всеки продукт се купи там, където е най-евтин
  mixedFound: number;
};

/** Месечното количество в г/мл/бр., ако е зададена разфасовка. */
export const need = (item: BasketItem): Size | null =>
  item.size ? { q: item.size.q * Math.max(1, item.qty), u: item.size.u } : null;

function point(
  item: BasketItem, product: IndexedItem, regular: number | null, promo: Offer | null,
): PricePoint | null {
  let price = promo && (regular == null || promo.price < regular) ? promo.price : regular;
  let stale: LastPrice | null = null;
  if (price == null && product.last) {
    price = product.last.price;
    stale = product.last;
  }
  if (price == null) return null;
  const usedPromo = !stale && price === promo?.price ? promo : null;
  const want = item.size;
  const size = product.size;
  if (want) {
    if (size && !sizeFits(want, size, item.flex !== false)) return null;
    if (size && size.u !== want.u) return null;
    const approx = !size;
    const s = size ?? want;
    const unit = unitPrice(price, s);
    const n = need(item)!;
    const cost = s.u === 'pc' ? unit * n.q : (unit * n.q) / 1000;
    return { product, price, regular, promo: usedPromo, size, unit, cost, approx, stale };
  }
  return {
    product, price, regular, promo: usedPromo, size,
    unit: size ? unitPrice(price, size) : null,
    cost: price * Math.max(1, item.qty), approx: false, stale,
  };
}

export function compareBasket(
  basket: BasketItem[],
  productsByItem: Map<string, IndexedItem[]>,
  regular: Map<string, number>,
  best: Map<string, Offer>, // най-добрата промоция за седмицата (от computeDeals)
  chainsHere: Set<ChainId>, // веригите в града (+ онлайн), които потребителят следи
): BasketCompare {
  const items = new Map<string, ItemCompare>();
  for (const item of basket) {
    const byChain = new Map<ChainId, PricePoint>();
    for (const product of productsByItem.get(item.id) ?? []) {
      if (!chainsHere.has(product.c)) continue;
      const key = refKey(product);
      const pt = point(item, product, regular.get(key) ?? null, best.get(key) ?? null);
      if (!pt) continue;
      const prev = byChain.get(product.c);
      // Потвърдената цена печели пред последната известна; сигурният грамаж — пред предполагаемия.
      if (
        !prev ||
        (prev.stale && !pt.stale) ||
        (!prev.stale === !pt.stale &&
          (pt.cost < prev.cost - 1e-9 || (Math.abs(pt.cost - prev.cost) < 1e-9 && prev.approx && !pt.approx)))
      ) {
        byChain.set(product.c, pt);
      }
    }
    // Най-евтиното с потвърдена цена и сигурен грамаж; предполагаемият грамаж (Lidl често не го казва)
    // и непотвърдената цена — само ако няма друго.
    const rank = (pt: PricePoint) => (pt.stale ? 2 : 0) + (pt.approx ? 1 : 0);
    let bestPt: PricePoint | null = null;
    for (const pt of byChain.values()) {
      if (!bestPt || rank(pt) < rank(bestPt) || (rank(pt) === rank(bestPt) && pt.cost < bestPt.cost)) bestPt = pt;
    }
    items.set(item.id, { item, byChain, best: bestPt });
  }

  const stores: StoreTotal[] = [];
  for (const chain of chainsHere) {
    const lines: StoreTotal['lines'] = [];
    const missing: BasketItem[] = [];
    for (const item of basket) {
      const pt = items.get(item.id)?.byChain.get(chain);
      if (pt) lines.push({ item, point: pt });
      else missing.push(item);
    }
    if (!lines.length) continue;
    const elsewhere = missing.flatMap((item) => {
      const best = items.get(item.id)?.best;
      return best ? [{ item, point: best }] : [];
    });
    const total = lines.reduce((s, l) => s + l.point.cost, 0);
    stores.push({
      chain, lines, missing, elsewhere, total,
      full: total + elsewhere.reduce((s, l) => s + l.point.cost, 0),
      approx: lines.some((l) => l.point.approx),
      stale: lines.filter((l) => l.point.stale).length,
    });
  }
  // Продукт, който го няма никъде, не влиза в сравнението; иначе — по цената на цялата кошница.
  stores.sort((a, b) => a.full - b.full || a.missing.length - b.missing.length);

  let mixed = 0;
  let mixedFound = 0;
  for (const c of items.values()) {
    if (c.best) {
      mixed += c.best.cost;
      mixedFound++;
    }
  }
  return { items, stores, mixed, mixedFound };
}

export type { Week };
