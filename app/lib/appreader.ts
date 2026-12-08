/**
 * От надписите на екрана (modules/store-reader) до оферти: продукт, цена, обичайна цена, срок.
 *
 * Не знаем предварително как е подреден екранът на всеки магазин, затова търсим повтарящи се „карти“:
 * най-малките групи, в които има и име, и цена. Правилото е да не лъжем с цените — каквото не е ясно, се пропуска.
 */
import { phonetic, tokens, type IndexedItem } from './search';
import { parseSize, stripSize, type Size } from './units';

export type ScreenNode = {
  b: [number, number, number, number];
  t?: string;
  d?: string;
  s?: 1; // превърта се
  k?: string; // само най-горе: от коя категория е екранът
  x?: string; // само най-горе: тази плочка не се отвори
  c?: ScreenNode[];
};
export type ReadResult = {
  pkg: string;
  at: number;
  lines: number;
  screens: ScreenNode[];
  // само когато четецът е минал сам през приложението
  cats?: { t: string; lines: number; steps: number }[];
  missed?: string[]; // не се отвориха
  images?: string[]; // само снимки, без текст за четене
  complete?: boolean; // минати са всички раздели
  trace?: string[]; // какво е правил четецът
};

export type ReadOffer = {
  t: string; // име
  u: string; // разфасовка, ако е на отделен ред
  price: number | null;
  old: number | null; // обичайната, ако е обявена
  pct: number | null; // обявената отстъпка
  from?: string; // yyyy-mm-dd
  to?: string;
  own?: boolean; // личен купон или ваучер: важи само за този, който го има
};

const BGN = 1.95583;
const round2 = (v: number) => Math.round(v * 100) / 100;

// ------------------------------------------------------------ редове
type Line = { text: string; b: ScreenNode['b'] };
type Price = { v: number; cur: 'eur' | 'bgn' | null; unit: boolean };

const CUR = '(€|eur|евро|лв\\.?|лева|bgn)';
const AMOUNT = '(\\d{1,4})(?:\\s?[.,]\\s?(\\d{2}))?';
// „1,99 €“, „€ 1.99“, „1,99 €/кг“
const PRICE_G = new RegExp(`(?<![\\d.,])(?:${CUR}\\s*${AMOUNT}|${AMOUNT}\\s*${CUR})(?![\\d])(\\s*(?:/|за|на)\\s*(?:1\\s*)?(?:кг|kg|л|l|бр|100\\s*г|100\\s*мл)\\.?)?`, 'gi');
const BARE = /^\d{1,3}[.,]\d{2}$/; // „1,99“ без валута, сам на реда
const PCT = /(?:^|[^\d])[-–−]?\s*(\d{1,2})\s*%/;
const PCT_LINE = /^(?:до\s*)?[-–−]?\s*\d{1,2}\s*%(?:\s*(?:отстъпка|по-евтино|xtra|намаление))?$/i;
// Думите, които може да стоят до цена, без да сменят смисъла ѝ.
const PRICE_WORDS = /(?:сега|само|цена|нова|стара|редовна|обичайна|промо(?:ционална)?|беше|преди|вместо|от|с карта|клуб|f\s?club|ф\s?клуб|lidl plus|xtra|пцд|бр|брой)/gi;
const NOT_PRODUCT = /ваучер|точк[аи]|спестил|спести|при покупка (?:над|за)|над \d|минимална|доставка|баланс|касова|оборот|нив[оа]|мисия/i;
const BUTTONS = /^(?:добави|активирай|активиран[оа]?|купи|виж(?: още| всички)?|още|детайли|затвори|назад|начало|мисии|карта|ваучери|брошур[аи]|оферти|промоции|профил|меню|търси|филтър|ново|топ|хит|любими|сподели|вземи|деактивирай|валидн[аои].*|важи.*|остават?.*|до изчерпване.*|снимка.*|image|изображение)$/i;

/** „07.12 – 13.12“, „до 13.12.2026“, „от 7 до 13 декември“. Връща и кое е сигурно. */
const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const isoOf = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function guessYear(d: number, m: number, now: Date): number {
  // Без година: най-близката дата до днес (в края на декември „04.01“ е догодина).
  let best = now.getFullYear();
  let gap = Infinity;
  for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
    const g = Math.abs(new Date(y, m - 1, d).getTime() - now.getTime());
    if (g < gap) [best, gap] = [y, g];
  }
  return best;
}

export function parseDates(text: string, now: Date): { from?: string; to?: string } | null {
  const found: { iso: string; until: boolean; since: boolean }[] = [];
  const re = new RegExp(
    `(до|от)?\\s*(?:\\(?вкл\\.?\\)?\\s*)?(?<![\\d.,])(\\d{1,2})(?:\\s*[./]\\s*(\\d{1,2})(?![\\d%])(?:\\s*[./]\\s*(\\d{4}|\\d{2})(?!\\d))?|\\s+(${MONTHS.join('|')})(?:\\s+(\\d{4}))?)`,
    'gi',
  );
  for (const m of text.matchAll(re)) {
    const d = +m[2];
    const mo = m[3] ? +m[3] : MONTHS.indexOf((m[5] ?? '').toLowerCase()) + 1;
    if (d < 1 || d > 31 || mo < 1 || mo > 12) continue;
    const ys = m[4] ?? m[6];
    const y = ys ? (ys.length === 2 ? 2000 + +ys : +ys) : guessYear(d, mo, now);
    const w = (m[1] ?? '').toLowerCase();
    found.push({ iso: isoOf(y, mo, d), until: w === 'до', since: w === 'от' });
  }
  if (!found.length) return null;
  if (found.length >= 2) {
    const [a, b] = [found[0].iso, found[1].iso];
    return a <= b ? { from: a, to: b } : { to: a };
  }
  if (found[0].since) return { from: found[0].iso };
  // Сама дата без „до“/„валидна“ може да е какво ли не (дата на касова бележка) — не я ползваме.
  return found[0].until || /важи|валид/i.test(text) ? { to: found[0].iso } : null;
}

/** Цените в реда, ако редът е само цена (не изречение, в което има сума). */
function priceLine(text: string): Price[] | null {
  const s = text.replace(/ /g, ' ').trim();
  if (BARE.test(s)) return [{ v: parseFloat(s.replace(',', '.')), cur: null, unit: false }];
  const out: Price[] = [];
  const rest = s.replace(PRICE_G, (_m, c1, a1, b1, a2, b2, c2, unit) => {
    const cur = /€|eur|евро/i.test(c1 ?? c2) ? 'eur' : 'bgn';
    out.push({ v: round2(+(a1 ?? a2) + +(b1 ?? b2 ?? 0) / 100), cur, unit: !!unit });
    return ' ';
  });
  if (!out.length) return null;
  const left = rest.replace(PRICE_WORDS, ' ').replace(/[^a-zа-я0-9]/gi, '');
  return left.length ? null : out;
}

const letters = (s: string) => (s.match(/[a-zа-я]/gi) ?? []).length;

function isName(text: string, now: Date): boolean {
  if (letters(text) < 3 || text.length > 110) return false;
  if (PCT_LINE.test(text) || BUTTONS.test(text) || NOT_PRODUCT.test(text) || priceLine(text)) return false;
  if (parseDates(text, now)) return false;
  return letters(stripSize(text)) >= 3;
}

// ------------------------------------------------------------ карти
const ownLines = (n: ScreenNode, hasKids: boolean): Line[] => {
  // Описанието на обвивката обикновено повтаря надписите вътре — ползваме го само ако вътре няма нищо.
  const src = [n.t, hasKids ? undefined : n.d].filter(Boolean) as string[];
  return src.flatMap((s) => s.split(/\n+/)).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .map((text) => ({ text, b: n.b }));
};

function linesOf(n: ScreenNode): Line[] {
  const kids = (n.c ?? []).flatMap(linesOf);
  return [...ownLines(n, kids.length > 0), ...kids];
}

/** „1“ „99“ „€“ на отделни надписи един до друг → „1,99 €“. */
function joinSplitPrices(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    const [a, b, c] = [lines[i], lines[i + 1], lines[i + 2]];
    const near = (x: Line, y: Line) => Math.abs(x.b[1] - y.b[1]) < 120 && y.b[0] >= x.b[0] - 4 && y.b[0] - x.b[2] < 60;
    if (a && b && /^\d{1,3}[.,]?$/.test(a.text) && /^\d{2}$/.test(b.text) && near(a, b)) {
      const cur = c && /^(€|лв\.?)$/i.test(c.text) ? ` ${c.text}` : '';
      // Без валута до тях две числа не са непременно цена.
      if (cur) {
        out.push({ text: `${a.text.replace(/[.,]/, '')},${b.text}${cur}`, b: a.b });
        i += 2;
        continue;
      }
    }
    if (a && b && BARE.test(a.text) && /^(€|лв\.?)$/i.test(b.text)) {
      out.push({ text: `${a.text} ${b.text}`, b: a.b });
      i += 1;
      continue;
    }
    out.push(a);
  }
  return out;
}

type Card = { lines: Line[] };
type Info = { name: boolean; price: boolean };

function findCards(root: ScreenNode, now: Date): Card[] {
  const info = new Map<ScreenNode, Info>();
  const scan = (n: ScreenNode): Info => {
    const ls = joinSplitPrices(linesOf(n));
    const i = {
      name: ls.some((l) => isName(l.text, now)),
      price: ls.some((l) => priceLine(l.text) || PCT_LINE.test(l.text)),
    };
    info.set(n, i);
    n.c?.forEach(scan);
    return i;
  };
  scan(root);
  const full = (n: ScreenNode) => info.get(n)!.name && info.get(n)!.price;

  const cards: Card[] = [];
  // Връща дали в клона има карта; картата е най-голямата група, в която няма друга карта,
  // но не по-голяма от един елемент на списъка.
  const visit = (n: ScreenNode): void => {
    if (!full(n)) return;
    const kids = n.c ?? [];
    const good = kids.filter(full);
    if (good.length >= 2) return good.forEach(visit);
    if (good.length === 1 && (n.s || hasList(good[0]))) return visit(good[0]);
    const lines = joinSplitPrices(linesOf(n));
    cards.push(...splitFlat(lines, now));
  };
  const hasList = (n: ScreenNode): boolean => {
    if (n.s) return true;
    const good = (n.c ?? []).filter(full);
    return good.length >= 2 || (good.length === 1 && hasList(good[0]));
  };
  visit(root);
  return cards;
}

/**
 * Когато всички надписи са в една обща група (без отделни карти), всяка цена отива при най-близкото име
 * над или до нея. Ако групата е една карта, се връща както е.
 */
function splitFlat(lines: Line[], now: Date): Card[] {
  const prices = lines.filter((l) => priceLine(l.text)?.some((p) => !p.unit));
  const names = lines.filter((l) => isName(l.text, now));
  // „име, цена, име, цена“ са два продукта, дори да са само два.
  const order = lines.map((l) => (names.includes(l) ? 'n' : prices.includes(l) ? 'p' : '')).join('');
  if (prices.length <= 3 && names.length <= 4 && !/np+n+p/.test(order)) return [{ lines }];
  const center = (b: Line['b']) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const groups = new Map<Line, Line[]>(names.map((n) => [n, [n]]));
  for (const l of lines) {
    if (groups.has(l)) continue;
    const [x, y] = center(l.b);
    let best: Line | null = null;
    let dist = Infinity;
    for (const n of names) {
      const [nx, ny] = center(n.b);
      const d = Math.abs(x - nx) * 1.5 + Math.abs(y - ny);
      if (d < dist) [best, dist] = [n, d];
    }
    if (best) groups.get(best)!.push(l);
  }
  return [...groups.values()].map((ls) => ({ lines: ls }));
}

// ------------------------------------------------------------ карта → оферта
function readCard(card: Card, now: Date): ReadOffer | null {
  const texts = card.lines.map((l) => l.text);
  if (texts.some((t) => NOT_PRODUCT.test(t) && !isName(t, now))) return null;
  const names: string[] = [];
  let u = '';
  let all: Price[] = [];
  let pct: number | null = null;
  let dates: { from?: string; to?: string } = {};
  for (const t of texts) {
    const p = priceLine(t);
    if (p) {
      all.push(...p);
      continue;
    }
    if (PCT_LINE.test(t)) {
      // „до −30%“ не казва колко е за този продукт.
      if (!/^до/i.test(t)) pct ??= +(t.match(PCT)?.[1] ?? 0) || null;
      continue;
    }
    const d = parseDates(t, now);
    if (d) {
      dates = { ...dates, ...d };
      continue;
    }
    if (isName(t, now)) {
      if (!names.includes(t)) names.push(t);
    } else if (!u && parseSize(t) && letters(stripSize(t)) < 3) {
      u = t;
    }
  }
  if (!names.length) return null;
  // Марка + име + уточнение; повече от три реда вече не е име на един продукт.
  if (names.length > 3) return null;
  const t = names.join(' ').slice(0, 140);

  if (all.some((p) => p.cur === 'eur')) all = all.filter((p) => p.cur === 'eur');
  else if (all.some((p) => p.cur === 'bgn')) all = all.filter((p) => p.cur === 'bgn').map((p) => ({ ...p, v: round2(p.v / BGN) }));
  let main = all.filter((p) => !p.unit);
  if (!main.length && all.length) {
    main = all; // „Банани 1,99 €/кг“
    u ||= 'кг';
  }
  const vals = [...new Set(main.map((p) => p.v))].filter((v) => v >= 0.05 && v < 2000).sort((a, b) => a - b);
  let price: number | null = null;
  let old: number | null = null;
  if (vals.length === 1) {
    price = vals[0];
  } else if (vals.length === 2) {
    [price, old] = vals;
  } else if (vals.length > 2) {
    // Няколко цени: сигурни сме само ако някоя двойка отговаря на обявената отстъпка.
    if (pct == null) return null;
    for (const a of vals) for (const b of vals) if (a < b && Math.abs(100 * (1 - a / b) - pct) <= 1.5) [price, old] = [a, b];
    if (price == null) return null;
  }
  if (price != null && old != null) {
    const real = 100 * (1 - price / old);
    if (real > 80) return null; // едната сума е друго нещо
    // Обявена е друга отстъпка — двете числа не са „сега“ и „преди“ за същото.
    if (pct != null && Math.abs(real - pct) > 4) return null;
    pct = Math.round(real);
  }
  if (price == null && pct == null) return null;
  return { t, u, price, old, pct, ...dates };
}

/**
 * При обхождане на категории: маха заглавието на категорията и надписите, които стоят на едно и също място в много
 * категории (име на приложението, меню). Иначе в категория с един продукт те изглеждат като част от името му.
 */
function withoutChrome(screens: ScreenNode[], now: Date): ScreenNode[] {
  const where = new Map<string, Set<string>>();
  const id = (text: string, n: ScreenNode) => `${text}@${n.b[0]},${n.b[1]}`;
  // Имена и думите от менюто („Ваучери“), но не „-25%“ и „Валидна до…“: те също се повтарят на едно място, а са от офертата.
  const fixed = (x: string) => isName(x, now) || (BUTTONS.test(x) && !parseDates(x, now) && !/^(?:валид|важи|оста|до )/i.test(x));
  const cats = new Set(screens.flatMap((s) => (s.k ? [s.k] : [])));
  const scan = (n: ScreenNode, k: string) => {
    for (const x of [n.t, n.d]) {
      if (x && fixed(x)) where.set(id(x, n), (where.get(id(x, n)) ?? new Set()).add(k));
    }
    n.c?.forEach((c) => scan(c, k));
  };
  for (const s of screens) if (s.k) scan(s, s.k);
  const limit = Math.max(3, cats.size / 2);
  const strip = (n: ScreenNode, k: string): ScreenNode => {
    const keep = (x?: string) => (x && (x.trim() === k.trim() || (where.get(id(x, n))?.size ?? 0) >= limit) ? undefined : x);
    return { ...n, t: keep(n.t), d: keep(n.d), c: n.c?.map((c) => strip(c, k)) };
  };
  return screens.map((s) => (s.k ? strip(s, s.k) : s));
}

const COUPON = /купон|ваучер|coupon|voucher/i;
const ACTIVATE = /активир|activat/i; // иска се действие от притежателя — също лично
/** Екран с лични купони: такъв е разделът или заглавието горе. Думата в долното меню не се брои. */
function isPersonal(s: ScreenNode): boolean {
  if (s.k) return COUPON.test(s.k);
  const lines = linesOf(s);
  const bottom = Math.max(...lines.map((l) => l.b[3]), 1);
  return lines.some((l) => COUPON.test(l.text) && l.b[3] < bottom * 0.3);
}

/** Всички оферти от едно четене, без повторенията от застъпващите се екрани. */
export function parseRead(r: ReadResult): ReadOffer[] {
  const now = new Date(r.at);
  const best = new Map<string, { o: ReadOffer; n: number }>();
  const open = new Set<string>(); // видени и извън личните купони
  const personal = r.screens.map(isPersonal);
  for (const [i, screen] of withoutChrome(r.screens, now).entries()) {
    for (const card of findCards(screen, now)) {
      const o = readCard(card, now);
      if (!o) continue;
      const key = tokens(`${o.t} ${o.u}`).join(' ');
      if (!personal[i] && !card.lines.some((l) => ACTIVATE.test(l.text))) open.add(key);
      const prev = best.get(key);
      // Карта, отрязана от ръба на екрана, има по-малко надписи: печели най-пълната.
      if (!prev || card.lines.length > prev.n) best.set(key, { o, n: card.lines.length });
    }
  }
  // Отрязано име: „Мляко Верея“ без цената до него е непълно копие на „Мляко Верея 3% 1 л“.
  const keys = [...best.keys()];
  for (const k of keys) {
    const me = best.get(k)!;
    if (keys.some((x) => x !== k && x.startsWith(`${k} `) && best.get(x)!.n > me.n && best.get(x)!.o.price === me.o.price)) {
      best.delete(k);
    }
  }
  return [...best].map(([key, x]) => (open.has(key) ? x.o : { ...x.o, own: true }));
}

// ------------------------------------------------------------ връзка с каталога
const sameSize = (a: Size | null, b: Size | null) =>
  !!a && !!b && a.u === b.u && Math.abs(a.q - b.q) <= 0.02 * Math.max(a.q, b.q);

/**
 * Същият продукт в каталога на веригата (за да важи офертата и за вече избраните в кошницата).
 * Строго: еднакъв грамаж и почти всички думи. Ако има съмнение — офертата остава отделен продукт.
 */
export function makeMatcher(index: IndexedItem[]) {
  const words = (s: string) => new Set(tokens(stripSize(s)).map(phonetic).filter((w) => w.length > 1 || /\d/.test(w)));
  // „2%“ и „3,6%“ са различни продукти: числата в името трябва да са същите.
  const nums = (w: Set<string>) => [...w].filter((x) => /\d/.test(x)).sort().join(' ');
  const items = index.filter((p) => p.size && !p.size.loose).map((p) => ({ p, w: words(p.n) }));
  const byWord = new Map<string, number[]>();
  items.forEach((x, i) => x.w.forEach((w) => byWord.set(w, [...(byWord.get(w) ?? []), i])));
  return (o: ReadOffer): IndexedItem | null => {
    const size = parseSize(o.u) ?? parseSize(o.t);
    const w = words(o.t);
    if (!size || w.size < 2) return null;
    const hits = new Map<number, number>();
    for (const x of w) for (const i of byWord.get(x) ?? []) hits.set(i, (hits.get(i) ?? 0) + 1);
    let best: IndexedItem | null = null;
    let score = 0;
    let tie = false;
    for (const [i, n] of hits) {
      const c = items[i];
      if (!sameSize(size, c.p.size) || nums(c.w) !== nums(w)) continue;
      const s = n / (w.size + c.w.size - n);
      if (s > score + 1e-9) [best, score, tie] = [c.p, s, false];
      else if (Math.abs(s - score) < 1e-9) tie = true;
    }
    if (!best || score < 0.75 || tie) return null;
    // Цената да е правдоподобна спрямо каталога.
    if (o.price != null && best.p > 0 && (o.price > best.p * 1.6 || o.price < best.p * 0.2)) return null;
    return best;
  };
}
