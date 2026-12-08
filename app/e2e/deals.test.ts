// Оферта без обявена стара цена и обикновена цена от брошурата: npx tsx e2e/deals.test.ts
import assert from 'node:assert/strict';

import { brochureRegular } from '../lib/clean';
import { compareBasket } from '../lib/compare';
import { computeDeals, productsForItem, promoLabel } from '../lib/deals';
import { indexCatalog } from '../lib/search';
import type { BasketItem, BrochureOffer, CatalogItem, LastSeen, Settings } from '../lib/types';

const offer = (x: Partial<BrochureOffer>): BrochureOffer => ({
  c: 'lidl', k: 'x', t: 'Persil Течен препарат', u: '4.5 л', p: 17.99, op: null, d: null, card: null, cp: null, cd: null,
  from: '2020-01-01', to: '2099-12-31', cat: '', ai: true, ...x,
});
const settings = { city: '1', chains: ['lidl'], cards: [] } as unknown as Settings;
const here = new Set(['lidl']) as Set<BrochureOffer['c']>;

function run(offers: BrochureOffer[], catalog: CatalogItem[] = [], cards: string[] = []) {
  const last = offers.map((o) => ({ c: o.c, k: o.k, t: o.t, u: o.u, p: o.p ?? undefined, cp: o.cp ?? undefined, op: o.op ?? undefined, to: o.to })) as LastSeen[];
  const index = indexCatalog(catalog, offers, {}, last);
  const byKey = new Map(index.map((p) => [`${p.c}|${p.k}`, p]));
  const item = { id: 'i', title: 'Persil', qty: 1, products: offers.map((o) => ({ c: o.c, k: o.k })) } as BasketItem;
  const products = new Map([['i', productsForItem(item, byKey, index)]]);
  const deals = computeDeals([item], index, byKey, [], offers, { ...settings, cards } as Settings, products);
  const prices = [...catalog.map((x) => ({ c: x.c, k: x.k, p: x.p, nt: 1 }))];
  const regular = new Map([...prices, ...brochureRegular(offers, prices, '2026-12-08')].map((x) => [`${x.c}|${x.k}`, x.p]));
  const cmp = compareBasket([item], products, regular, deals.best.now, here);
  return { deals: deals.now.byItem.get('i') ?? [], best: cmp.items.get('i')?.best ?? null };
}

// „Акция 17.99 €“: излиза в промоциите, цената е потвърдена (не жълта), процент не твърдим.
let r = run([offer({})]);
assert.equal(r.deals.length, 1);
assert.equal(r.deals[0].offer.regular, null);
assert.equal(promoLabel(r.deals[0].offer), 'в брошурата');
assert.equal(r.best?.price, 17.99);
assert.equal(r.best?.stale, null);

// Със стара цена — както досега.
r = run([offer({ op: 23.99, d: 25 })]);
assert.equal(promoLabel(r.deals[0].offer), '−25%');

// КЗП казва, че това е обичайната цена: не е намаление.
r = run([offer({})], [{ c: 'lidl', k: 'x', n: 'Persil 4.5 л', g: 0, p: 17.99 }]);
assert.equal(r.deals.length, 0);
assert.equal(r.best?.price, 17.99);

// Малката опаковка („в асортимента и … за 14.95 €“): потвърдена цена, но не промоция.
r = run([offer({ p: 14.95, op: 14.95, reg: true })]);
assert.equal(r.deals.length, 0);
assert.equal(r.best?.price, 14.95);
assert.equal(r.best?.stale, null);
assert.equal(r.best?.promo, null);

// Само с карта: без картата не се брои, с картата — да.
const card = offer({ p: null, card: 'lidl_plus', cp: 9.99 });
assert.equal(run([card]).deals.length, 0);
assert.equal(run([card], [], ['lidl_plus']).deals[0].offer.price, 9.99);
console.log('ok оферти без стара цена и обикновени цени от брошурата');
