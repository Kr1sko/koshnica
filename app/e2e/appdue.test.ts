// Кога да напомним „Обнови“: npx tsx e2e/appdue.test.ts
import assert from 'node:assert/strict';

import { nextUpdate, type DueOffer } from '../lib/appdue';

const read = new Date(2026, 11, 7, 22, 49).getTime(); // понеделник вечер
const many = (n: number, to: string, x: Partial<DueOffer> = {}): DueOffer[] => Array.from({ length: n }, () => ({ to, seen: '2026-12-07', ...x }));
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9).getTime();
const check = (name: string, offers: DueOffer[], when: number, ended: string | null, r = read) => {
  const due = nextUpdate(r, offers);
  assert.equal(due.at.getTime(), when, `${name}: ${due.at}`);
  assert.equal(due.ended, ended, name);
  console.log('ok', name);
};

check('сутринта след края на брошурата', many(100, '2026-12-09'), at(2026, 12, 10), '2026-12-09');
check('малко оферти с по-кратък срок не я скъсяват', [...many(10, '2026-12-08'), ...many(90, '2026-12-09')], at(2026, 12, 10), '2026-12-09');
check('две брошури: първата, която изтича', [...many(40, '2026-12-09'), ...many(60, '2026-12-30')], at(2026, 12, 10), '2026-12-09');
check('изтича днес: утре', many(5, '2026-12-07'), at(2026, 12, 8), '2026-12-07');
check('без обявен срок: след седмица', many(50, '2026-12-09', { guess: true }), at(2026, 12, 14), null);
check('само далечен срок: пак след седмица', many(50, '2026-12-31'), at(2026, 12, 14), null);
check('стари четения не се броят', many(50, '2026-12-08', { seen: '2026-12-01' }), at(2026, 12, 14), null);
check('през Нова година', many(50, '2026-12-31', { seen: '2026-12-29' }), at(2027, 1, 1), '2026-12-31', new Date(2026, 11, 29, 8).getTime());
