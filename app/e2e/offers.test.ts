// Проверка на списъка с оферти: npx tsx e2e/offers.test.ts
import assert from 'node:assert/strict';

import { filterOffers, groupOffers } from '../lib/offers';
import type { BrochureOffer } from '../lib/types';

const o = (t: string, from: string, to: string) => ({ c: 'billa', k: t, t, u: '400 г', from, to }) as BrochureOffer;
const all = [
  o('ВЕРЕЯ Кашкавал от краве мляко', '2026-12-03', '2026-12-09'), o('LAVAZZA Кафе', '2026-12-03', '2026-12-30'),
  o('Шампоан', '2026-12-10', '2026-12-16'), o('Сирене', '2026-12-07', '2026-12-09'),
];
assert.deepEqual(filterOffers(all, 'кашк верея').map((x) => x.t), ['ВЕРЕЯ Кашкавал от краве мляко']);
assert.deepEqual(filterOffers(all, 'лаваца').map((x) => x.t), ['LAVAZZA Кафе']);
assert.equal(filterOffers(all, '  ').length, 4);
assert.deepEqual(groupOffers(all, '2026-12-08').map((s) => [s.title, s.data.length]),
  [['Сега, до 09.12', 2], ['Сега, до 30.12', 1], ['Предстои, 10.12–16.12', 1]]);
console.log('ok списък с оферти');
