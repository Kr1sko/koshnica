/**
 * Грамаж от името на продукта: „КИСЕЛО МЛЯКО ВЕРЕЯ 2% 400ГР“, „1Л ОЛИО“, „2Х2,5КГ“, „10 x 18 g/опаковка“,
 * „Банани кг“ (на килограм). Нужен е, за да се сравняват цени на кг/л и подобни разфасовки.
 */
export type Unit = 'g' | 'ml' | 'pc';
export type Size = {
  q: number; // количество в грамове, милилитри или бройки
  u: Unit;
  loose?: boolean; // цената е за 1 кг/л (насипно, от щанда) — може да се купи колкото трябва
};

const UNITS: Record<string, [Unit, number]> = {
  кг: ['g', 1000], kg: ['g', 1000],
  г: ['g', 1], гр: ['g', 1], g: ['g', 1], gr: ['g', 1],
  мл: ['ml', 1], ml: ['ml', 1],
  л: ['ml', 1000], l: ['ml', 1000], lt: ['ml', 1000], литра: ['ml', 1000], литър: ['ml', 1000],
  бр: ['pc', 1], броя: ['pc', 1], pcs: ['pc', 1],
};
const U = 'кг|kg|гр|gr|г|g|мл|ml|литра|литър|lt|л|l|броя|бр|pcs';
const NUM = '(\\d+(?:[.,]\\d+)?)';
const END = '(?![a-zа-я])';
const MULTI_A = new RegExp(`(\\d{1,2})\\s*[xх×*]\\s*${NUM}\\s*(${U})${END}`, 'i'); // 2х400г, 10 x 18 g
const MULTI_B = new RegExp(`${NUM}\\s*(${U})\\s*[xх×*]\\s*(\\d{1,2})${END}`, 'i'); // 400г x 2
const SINGLE = new RegExp(`${NUM}\\s*(${U})${END}`, 'i');
const LOOSE = /(?:^|[\s/(])(?:за|на|1)?\s*(кг|kg|л)\.?(?![a-zа-я0-9])/i; // „кг“, „за кг“, „/кг“ без число

const num = (s: string) => parseFloat(s.replace(',', '.'));

export function parseSize(text: string | undefined | null): Size | null {
  if (!text) return null;
  const s = text.toLowerCase().replace(/\s+/g, ' ');
  let m = s.match(MULTI_A);
  if (m) {
    const [u, f] = UNITS[m[3]];
    const q = parseInt(m[1], 10) * num(m[2]) * f;
    if (q > 0) return { q, u };
  }
  m = s.match(MULTI_B);
  if (m) {
    const [u, f] = UNITS[m[2]];
    const q = num(m[1]) * f * parseInt(m[3], 10);
    if (q > 0) return { q, u };
  }
  m = s.match(SINGLE);
  if (m) {
    const [u, f] = UNITS[m[2]];
    const q = num(m[1]) * f;
    // „1 кг“ при плодове/щанд също е цена на кг, а не пакет — за сравнението е едно и също.
    if (q > 0) return { q, u };
  }
  m = s.match(LOOSE);
  if (m) {
    const [u] = UNITS[m[1]];
    return { q: 1000, u, loose: true };
  }
  return null;
}

/** „краве сирене лакрима 500г“ -> „краве сирене лакрима“ (за търсене по думи). */
export function stripSize(text: string): string {
  return text
    .replace(new RegExp(MULTI_A.source, 'gi'), ' ')
    .replace(new RegExp(MULTI_B.source, 'gi'), ' ')
    .replace(new RegExp(SINGLE.source, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Цена за 1 кг / 1 л / 1 бр. */
export function unitPrice(price: number, size: Size): number {
  return size.u === 'pc' ? price / size.q : (price * 1000) / size.q;
}

export const unitLabel = (u: Unit) => (u === 'g' ? 'кг' : u === 'ml' ? 'л' : 'бр.');

/** 500 g -> „500 г“, 1500 ml -> „1,5 л“ */
export function sizeLabel(s: Size): string {
  if (s.loose) return `на ${unitLabel(s.u)}`;
  if (s.u === 'pc') return `${s.q} бр.`;
  const big = s.q >= 1000;
  const v = big ? s.q / 1000 : s.q;
  const txt = (Math.round(v * 100) / 100).toString().replace('.', ',');
  return `${txt} ${s.u === 'g' ? (big ? 'кг' : 'г') : big ? 'л' : 'мл'}`;
}

/**
 * Става ли тази разфасовка за търсената. С „подобни разфасовки“ е допустимо от половината до 2,5 пъти
 * (Лакрима 1 кг на промоция вместо 500 г), иначе ±20%. Насипното винаги става — купуваш колкото трябва.
 */
export function sizeFits(want: Size, have: Size | null | undefined, flex: boolean): boolean {
  if (!have || have.u !== want.u) return false;
  if (have.loose) return true;
  const r = have.q / want.q;
  return flex ? r >= 0.5 && r <= 2.5 : r >= 0.8 && r <= 1.2;
}
