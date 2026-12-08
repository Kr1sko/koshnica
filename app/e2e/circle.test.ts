// Проверка на споделянето в кръга: npx tsx e2e/circle.test.ts
import assert from 'node:assert/strict';

import { parseRead, type ScreenNode } from '../lib/appreader';
import { cleanCode, fromShared, mergeShared, showCode, toShared, type Saved } from '../lib/circle';

const APPS = [{ pkg: 'com.fantastico.fclub', chain: 'fantastico', card: 'fantastico_card', label: 'Ф Клуб' } as const];
const today = '2026-12-08';
const offer = (x: Partial<Saved>): Saved => ({
  pkg: APPS[0].pkg, c: 'fantastico', card: 'fantastico_card', k: 'a', t: 'Шампоан Nivea', u: '400 мл', cat: '', p: null, d: null,
  cp: 3, op: 4, cd: 25, from: '2026-12-07', to: '2026-12-13', seen: today, guess: false, own: false, ...x,
});

// Тръгват само общите и действащите; старите записи (own липсва) — не.
const sent = toShared([offer({}), offer({ k: 'b', own: true }), offer({ k: 'c', own: undefined }), offer({ k: 'd', to: '2026-12-01' }), offer({ k: 'e', pkg: 'x' })], APPS[0].pkg, today);
assert.deepEqual(sent.map((o) => o.k), ['a']);

// Пристигат цели; боклукът и непознатите приложения се изхвърлят.
const got = fromShared([
  { pkg: APPS[0].pkg, at: 2, offers: [...sent, { ...sent[0], k: 'z', cp: -1 }, { ...sent[0], k: 'y', op: 2 }, { ...sent[0], k: 'x', to: 'утре' }, null as never] },
  { pkg: 'evil.app', at: 3, offers: sent },
  null as never,
], APPS as never);
assert.equal(got.length, 1);
assert.deepEqual([got[0].t, got[0].cp, got[0].op, got[0].card, got[0].shared], ['Шампоан Nivea', 3, 4, 'fantastico_card', true]);

// По-новото четене печели; личният ми купон остава.
const theirs = [{ ...got[0], cp: 2.5 }];
assert.equal(mergeShared([offer({ seen: '2026-12-07' })], theirs, today)[0].cp, 2.5);
assert.equal(mergeShared([offer({})], theirs, today)[0].cp, 3);
assert.equal(mergeShared([offer({ seen: '2026-12-01', own: true, cp: 1 })], theirs, today)[0].cp, 1);
assert.equal(mergeShared([], theirs, today).length, 1);

assert.equal(cleanCode('Влез в моя кръг в Инфлаченко: a1b2-C3D4-e5f6\n\nhttps://x'), 'A1B2C3D4E5F6');
assert.equal(cleanCode('A1B2C3D4E5F6'), 'A1B2C3D4E5F6');
assert.equal(cleanCode('здравей'), null);
assert.equal(showCode('A1B2C3D4E5F6'), 'A1B2-C3D4-E5F6');

// Кое е лично: раздел „Ваучери“, заглавие „Купони“ или карта с „Активирай“.
let y = 0;
const T = (t: string): ScreenNode => ({ t, b: [0, (y += 40), 300, y + 36] });
const G = (...c: ScreenNode[]): ScreenNode => ({ c, b: [0, c[0].b[1], 1000, c[c.length - 1].b[3]] });
const page = (k: string | undefined, title: string, ...extra: string[]) => {
  y = 0;
  const head = T(title); // заглавието е най-горе
  const cards = ['Шампоан Nivea 400 мл', 'Душ гел Dove 500 мл', 'Сапун Dove 90 г', 'Паста Colgate 75 мл'].map((n) => G(T(n), T('3,00 €'), T('4,00 €'), ...extra.map(T)));
  return { ...G(head,{ ...G(...cards), s: 1 as const }, G(T('Начало'), T('Ваучери'))), k };
};
const own = (...s: ScreenNode[]) => [...new Set(parseRead({ pkg: 'x', at: Date.now(), lines: 1, screens: s }).map((o) => !!o.own))];
assert.deepEqual(own(page('Козметика', 'Козметика')), [false]);
assert.deepEqual(own(page(undefined, 'Брошура')), [false]);
assert.deepEqual(own(page('Ваучери', 'Моите')), [true]);
assert.deepEqual(own(page(undefined, 'Моите купони')), [true]);
assert.deepEqual(own(page('Оферти', 'Оферти', 'Активирай')), [true]);
assert.deepEqual(own(page('Ваучери', 'Моите'), page('Козметика', 'Козметика')), [false]);
console.log('ok кръг');
