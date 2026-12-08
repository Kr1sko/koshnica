// Проверка на разпознаването: npx tsx e2e/appreader.test.ts
import assert from 'node:assert/strict';

import { makeMatcher, parseDates, parseRead, type ScreenNode } from '../lib/appreader';
import { indexCatalog } from '../lib/search';

const at = new Date(2026, 11, 7, 12).getTime();
let y = 0;
const T = (t: string, x = 0): ScreenNode => ({ t, b: [x, (y += 40), x + 300, y + 36] });
const D = (d: string): ScreenNode => ({ d, b: [0, (y += 100), 500, y + 90] });
const G = (...c: ScreenNode[]): ScreenNode => ({ c, b: [0, c[0].b[1], 1000, c[c.length - 1].b[3]] });
const L = (...c: ScreenNode[]): ScreenNode => ({ ...G(...c), s: 1 });
const read = (...screens: ScreenNode[]) => parseRead({ pkg: 'x', at, lines: 1, screens });
const brief = (...s: ScreenNode[]) => read(...s).map((o) => [o.t, o.u, o.price, o.old, o.pct, o.from ?? null, o.to ?? null]);
let n = 0;
const test = (name: string, f: () => void) => {
  f();
  n++;
  console.log('ok', name);
};

const nav = () => G(T('Начало'), T('Мисии'), T('Карта'), T('Ваучери'), T('Брошура'));

test('карти с отделни надписи', () => {
  assert.deepEqual(
    brief(G(T('Оферти'), L(
      G(T('-30%'), T('Шампоан Nivea'), T('400 мл'), G(T('3,49 €'), T('4,99 €')), T('Валидна до 13.12.2026')),
      G(T('-25%'), T('Душ гел Palmolive'), T('500 мл'), G(T('2,99 €'), T('3,99 €')), T('Валидна до 13.12.2026')),
    ), nav())),
    [['Шампоан Nivea', '400 мл', 3.49, 4.99, 30, null, '2026-12-13'], ['Душ гел Palmolive', '500 мл', 2.99, 3.99, 25, null, '2026-12-13']],
  );
});
test('една карта на екрана', () => {
  assert.deepEqual(brief(G(T('Оферти'), L(G(T('Ariel капсули 40 бр'), T('9,99 €'), T('14,99 €'))), nav())).map((x) => x.slice(0, 4)), [['Ariel капсули 40 бр', '', 9.99, 14.99]]);
});
test('Flutter: всичко в един надпис, евро и лева', () => {
  assert.deepEqual(
    brief(L(D('Кафе Lavazza 250 г\n4,99 € / 9,76 лв.\n6,99 € / 13,67 лв.\n07.12 - 13.12'), D('Ракия Бургас 63 700 мл\n7,49 €'))),
    [['Кафе Lavazza 250 г', '', 4.99, 6.99, 29, '2026-12-07', '2026-12-13'], ['Ракия Бургас 63 700 мл', '', 7.49, null, null, null, null]],
  );
});
test('цена за килограм не е цена на пакета', () => {
  assert.deepEqual(brief(L(G(T('Кашкавал Верея 400 г'), T('5,99 €'), T('14,98 €/кг')), G(T('Банани'), T('1,29 €/кг')))).map((x) => x.slice(0, 4)),
    [['Кашкавал Верея 400 г', '', 5.99, null], ['Банани', 'кг', 1.29, null]]);
});
test('категории: с един продукт, заглавие и меню на екрана', () => {
  const at0 = (t: string, x: number, yy: number): ScreenNode => ({ t, b: [x, yy, x + 100, yy + 30] });
  const screen = (k: string, ...cards: [string, string, string][]): ScreenNode => ({
    k, b: [0, 0, 320, 640],
    c: [
      at0('Test shop', 16, 40),
      at0(k, 0, 80),
      { b: [0, 110, 320, 580], c: cards.map(([name, a, b], i) => ({ b: [0, 110 + i * 120, 160, 230 + i * 120], c: [
        at0('-25%', 24, 130 + i * 120), at0(name, 24, 150 + i * 120), at0(a, 24, 180 + i * 120), at0(b, 80, 180 + i * 120), at0('Валидна до 13.12.2026', 24, 200 + i * 120),
      ] })) },
      at0('Начало', 0, 590), at0('Мисии', 60, 590), at0('Каталози', 120, 590), at0('Ваучери', 180, 590), at0('Брошура', 240, 590), at0('Профил', 290, 590),
    ],
  });
  assert.deepEqual(
    brief(
      screen('Напитки', ['Сок Cappy 1 л', '1,50 €', '2,00 €'], ['Вода Девин 1,5 л', '0,60 €', '0,80 €']),
      screen('Плодове и зеленчуци', ['Ябълки Айдаред 1 кг', '1,20 €', '1,60 €']),
      screen('Храни за животни', ['Храна Pedigree 500 г', '3,00 €', '4,00 €']),
      screen('Алкохол', ['Вино Мерло 750 мл', '4,50 €', '6,00 €']),
    ),
    [['Сок Cappy 1 л', 1.5, 2], ['Вода Девин 1,5 л', 0.6, 0.8], ['Ябълки Айдаред 1 кг', 1.2, 1.6], ['Храна Pedigree 500 г', 3, 4], ['Вино Мерло 750 мл', 4.5, 6]]
      .map(([t, p, o]) => [t, '', p, o, 25, null, '2026-12-13']),
  );
});
test('разделена цена', () => {
  const p = (a: string, b: string, yy: number): ScreenNode[] => [{ t: a, b: [10, yy, 40, yy + 40] }, { t: b, b: [42, yy, 70, yy + 20] }, { t: '€', b: [72, yy, 90, yy + 20] }];
  assert.deepEqual(brief(L({ c: [T('Олио Класа 1 л'), ...p('1', '79', y + 5)], b: [0, 0, 500, 500] }, G(T('Захар 1 кг'), T('0,99 €')))).map((x) => x.slice(0, 3)), [['Олио Класа 1 л', '', 1.79], ['Захар 1 кг', '', 0.99]]);
});
test('ваучери, точки и суми в изречения не са продукти', () => {
  assert.deepEqual(brief(L(
    G(T('Ваучер 5 €'), T('5,00 €'), T('300 точки')),
    G(T('Спести 5 € при покупка над 30 €'), T('-10%')),
    G(T('Купи плодове или зеленчуци'), T('+200')),
    G(T('Баланс'), T('12,40 €')),
  )), []);
});
test('противоречиви числа се пропускат', () => {
  assert.deepEqual(brief(L(G(T('Нещо странно 1 л'), T('-20%'), T('1,00 €'), T('3,00 €')), G(T('Много цени 1 л'), T('1,00 €'), T('2,00 €'), T('3,00 €')))), []);
});
test('отрязана карта: печели пълната', () => {
  const r = brief(L(G(T('Бира Загорка 2 л'), T('1,99 €')), G(T('Вода Девин 1,5 л'), T('0,59 €'))), L(G(T('-33%'), T('Бира Загорка 2 л'), T('1,33 €'), T('1,99 €')), G(T('Сок 1 л'), T('1,10 €'))));
  assert.deepEqual(r[0].slice(0, 4), ['Бира Загорка 2 л', '', 1.33, 1.99]);
  assert.equal(r.length, 3);
});
test('без карти: цената отива при най-близкото име', () => {
  const c: ScreenNode[] = [];
  for (const [i, x] of [0, 500].entries()) for (let r = 0; r < 3; r++) {
    const top = r * 400;
    c.push({ t: `Продукт ${'абв'[r]}${'гд'[i]} 500 г`, b: [x, top, x + 400, top + 40] }, { t: `${r + 1},${i}9 €`, b: [x, top + 50, x + 100, top + 90] });
  }
  assert.deepEqual(brief({ c, s: 1, b: [0, 0, 1000, 1500] }).map((z) => [z[0], z[2]]).sort(), [
    ['Продукт аг 500 г', 1.09], ['Продукт ад 500 г', 1.19], ['Продукт бг 500 г', 2.09], ['Продукт бд 500 г', 2.19], ['Продукт вг 500 г', 3.09], ['Продукт вд 500 г', 3.19]]);
});
test('два продукта без карти не стават един', () => {
  assert.deepEqual(brief(L(T('Мляко Верея 1 л'), T('1,49 €'), T('Айран Верея 500 мл'), T('0,79 €'))).map((z) => [z[0], z[2], z[3]]), [['Мляко Верея 1 л', 1.49, null], ['Айран Верея 500 мл', 0.79, null]]);
});
test('дати', () => {
  const now = new Date(2026, 11, 28);
  assert.deepEqual(parseDates('Валидна до 04.01', now), { to: '2027-01-04' });
  assert.deepEqual(parseDates('от 28 декември до 3 януари', now), { from: '2026-12-28', to: '2027-01-03' });
  assert.equal(parseDates('Прясно мляко 3.5%', now), null);
  assert.equal(parseDates('Кисело мляко 2.5 л', now), null);
});
test('връзка с каталога: само при сигурно съвпадение', () => {
  const idx = indexCatalog([
    { c: 'fantastico', k: '1', n: 'КИСЕЛО МЛЯКО ВЕРЕЯ 2% 400ГР', g: 0, p: 0.89 },
    { c: 'fantastico', k: '2', n: 'КИСЕЛО МЛЯКО ВЕРЕЯ 3,6% 400ГР', g: 0, p: 0.99 },
    { c: 'fantastico', k: '3', n: 'КАФЕ LAVAZZA ORO 250ГР', g: 0, p: 6.99 },
  ]);
  const m = makeMatcher(idx);
  const o = (t: string, price: number | null = null) => m({ t, u: '', price, old: null, pct: null })?.k ?? null;
  assert.equal(o('Кафе Лаваца Oro 250 г', 4.99), '3');
  assert.equal(o('Кисело мляко Верея 2% 400 г'), '1');
  assert.equal(o('Кисело мляко Верея 400 г'), null); // не знаем кое от двете
  assert.equal(o('Кафе Lavazza Oro 1 кг'), null);
});
console.log(`${n} проверки минаха`);
