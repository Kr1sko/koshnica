/**
 * Съвети за по-малко харчене: коя карта за лоялност си струва и в кои 1–2 магазина да пазаруваш.
 * Всичко е за кошницата на потребителя (месечното количество), с цените за тази седмица.
 */
import { CARDS } from './chains';
import { compareBasket, type BasketCompare, type PricePoint } from './compare';
import type { DataBundle } from './data';
import { computeDeals, productsForItem } from './deals';
import { indexCatalog, type IndexedItem } from './search';
import { refKey, type BasketItem, type CardId, type ChainId, type Settings } from './types';

// ------------------------------------------------------------ карти
export type CardAdvice = {
  card: CardId;
  chain: ChainId;
  has: boolean;
  /** Колко по-евтина е кошницата в тази верига с картата (на месец). */
  saving: number;
  /** Колко струва кошницата там с картата (с липсващите — където са най-евтини). */
  withCard: number | null;
  /** Най-евтиният магазин без тази карта — за сравнение. */
  bestOther: { chain: ChainId; full: number } | null;
  items: number; // за колко продукта от кошницата картата дава по-ниска цена
};

export type AdviceInput = {
  data: DataBundle;
  basket: BasketItem[];
  compareItems: BasketItem[]; // кошницата с обичайния грамаж за продуктите без грамаж
  index: IndexedItem[];
  byKey: Map<string, IndexedItem>;
  productsByItem: Map<string, IndexedItem[]>;
  regular: Map<string, number>;
  chainsHere: Set<ChainId>;
  settings: Settings;
};

/**
 * За всяка карта на верига, която е в града: колко спестява на месец.
 * За картите, които потребителят има — колко би платил без тях; за останалите — колко би спестил с тях.
 */
export function cardAdvice(inp: AdviceInput): CardAdvice[] {
  const { data, basket, settings } = inp;
  if (!basket.length) return [];
  const city = data.cities.find((c) => c.code === settings.city);
  const inCity = new Set<string>(city?.chains ?? []);
  const out: CardAdvice[] = [];

  const run = (cards: CardId[], extra: ChainId | null) => {
    let { index, byKey, productsByItem } = inp;
    const here = new Set(inp.chainsHere);
    // Metro се вижда само с карта: без нея продуктите му не са в търсенето — добавяме ги.
    if (extra && !here.has(extra)) {
      here.add(extra);
      const more = indexCatalog(
        data.catalog.filter((p) => p.c === extra),
        data.brochures.offers.filter((o) => o.c === extra),
        data.images,
        (data.last ?? []).filter((l) => l.c === extra),
      );
      index = [...index, ...more];
      byKey = new Map(byKey);
      for (const p of more) byKey.set(refKey(p), p);
      productsByItem = new Map(basket.map((it) => [it.id, productsForItem(it, byKey, index)]));
    }
    const s2: Settings = { ...settings, cards, chains: extra ? [...new Set([...settings.chains, extra])] : settings.chains };
    const deals = computeDeals(basket, index, byKey, data.promos, data.brochures.offers, s2, productsByItem, data.stats);
    return compareBasket(inp.compareItems, productsByItem, inp.regular, deals.best.now, here);
  };

  for (const card of CARDS) {
    if (!inCity.has(card.chain) && !data.meta.chains[card.chain]?.online) continue;
    const has = settings.cards.includes(card.id);
    const withCards = has ? settings.cards : [...settings.cards, card.id];
    const without = settings.cards.filter((c) => c !== card.id);
    const metro = card.chain === 'metro';
    const a = run(withCards, metro ? card.chain : null);
    const b = metro ? null : run(without, null);
    const sa = a.stores.find((s) => s.chain === card.chain);
    const sb = b?.stores.find((s) => s.chain === card.chain);
    const others = a.stores.filter((s) => s.chain !== card.chain);
    const bestOther = others.length ? { chain: others[0].chain, full: others[0].full } : null;
    let items = 0;
    if (b) {
      for (const [id, ic] of a.items) {
        const pa = ic.byChain.get(card.chain);
        const pb = b.items.get(id)?.byChain.get(card.chain);
        if (pa && pb && pa.cost < pb.cost - 0.005) items++;
      }
    } else if (sa) items = sa.lines.length;
    out.push({
      card: card.id, chain: card.chain, has,
      saving: sa && sb ? Math.max(0, sb.full - sa.full) : 0,
      withCard: sa?.full ?? null,
      bestOther, items,
    });
  }
  return out.sort((x, y) => y.saving - x.saving);
}

// ------------------------------------------------------------ 1–2 магазина
export type TwoStorePlan = {
  chains: [ChainId, ChainId];
  total: number; // всичко от кошницата: от двата магазина + каквото го няма в тях, там където е най-евтино
  byChain: Record<ChainId, { item: BasketItem; point: PricePoint }[]>;
  rest: { item: BasketItem; point: PricePoint }[]; // го няма в нито един от двата
  single: { chain: ChainId; full: number }; // най-евтиният един магазин
  saving: number; // спрямо него
  mixed: number; // ако обиколиш всички магазини
  worth: boolean; // вторият магазин носи поне €1 и 3% — иначе не си струва разходката
};

/** Най-изгодната двойка магазини: всеки продукт — в по-евтиния от двата. */
export function twoStorePlan(cmp: BasketCompare): TwoStorePlan | null {
  const stores = cmp.stores;
  if (stores.length < 2) return null;
  const single = stores[0];
  const chains = stores.map((s) => s.chain);
  let best: TwoStorePlan | null = null;
  let bestKey: [number, number] | null = null;
  for (let i = 0; i < chains.length; i++) {
    for (let j = i + 1; j < chains.length; j++) {
      const A = chains[i];
      const B = chains[j];
      const byChain: TwoStorePlan['byChain'] = { [A]: [], [B]: [] };
      const rest: TwoStorePlan['rest'] = [];
      let total = 0;
      for (const ic of cmp.items.values()) {
        const pa = ic.byChain.get(A);
        const pb = ic.byChain.get(B);
        const pick = pa && pb ? (pb.cost < pa.cost ? B : A) : pa ? A : pb ? B : null;
        if (pick) {
          const point = (pick === A ? pa : pb)!;
          byChain[pick].push({ item: ic.item, point });
          total += point.cost;
        } else if (ic.best) {
          rest.push({ item: ic.item, point: ic.best });
          total += ic.best.cost;
        }
      }
      if (!byChain[A].length || !byChain[B].length) continue; // всъщност е един магазин
      const key: [number, number] = [rest.length, total];
      if (!bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
        bestKey = key;
        best = {
          chains: [A, B], total, byChain, rest,
          single: { chain: single.chain, full: single.full },
          saving: single.full - total, mixed: cmp.mixed, worth: false,
        };
      }
    }
  }
  if (best) best.worth = best.saving >= Math.max(1, single.full * 0.03);
  return best;
}
