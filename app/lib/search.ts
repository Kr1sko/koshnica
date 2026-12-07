import { groupFromKzp, groupFromText, type GroupId } from './groups';
import { lastPriceOf, type BrochureOffer, type CatalogItem, type LastPrice, type LastSeen } from './types';
import { parseSize, type Size } from './units';

// Веригите пишат имената различно: главни букви, съкращения, латиница/кирилица.
// Сравняваме по нормализиран текст: малки букви, без препинателни знаци.
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    // „4,5%“ и „4.5%“ остават една дума („4·5“), иначе „кисело мляко 4,5%“ би хванало и 2,5%.
    .replace(/(\d)[.,](\d)/g, '$1·$2')
    .replace(/[„“"'`´.,;:!?()[\]{}\/\\+*_\-–—%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(s: string): string[] {
  return normalize(s).split(' ').filter(Boolean);
}

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'sht', ъ: 'a', ь: 'i', ю: 'iu', я: 'ia', э: 'e', ы: 'i',
};

/**
 * Фонетичен ключ, еднакъв за кирилица и латиница: „лакрима“ = „Lacrima“, „лаваца“ = „Lavazza“,
 * „Верея“ = „Vereya“. Веригите пишат марките ту на кирилица, ту на латиница.
 */
const phCache = new Map<string, string>();

export function phonetic(word: string): string {
  // Думите се повтарят хиляди пъти (марки, „мляко“, „гр“) — смятаме всяка веднъж.
  const hit = phCache.get(word);
  if (hit !== undefined) return hit;
  const r = phoneticRaw(word);
  if (phCache.size < 200_000) phCache.set(word, r);
  return r;
}

function phoneticRaw(word: string): string {
  let s = '';
  for (const ch of word) s += CYR[ch] ?? ch;
  return s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/w/g, 'v')
    .replace(/y/g, 'i')
    .replace(/ts/g, 'z')
    .replace(/(.)\1+/g, '$1');
}

export type IndexedItem = CatalogItem & {
  norm: string;
  words: string[];
  ph: string; // фонетичен вариант на името (думи, разделени с интервал)
  phWords: string[];
  grp: GroupId;
  src: 'kzp' | 'brochure' | 'last'; // last — бил е в брошура, сега няма оферта
  size: Size | null; // грамаж, разчетен от името (или от брошурата)
  img?: string; // снимка, ако има (от брошурите)
  /** Последната цена от брошура — ползва се само ако няма потвърдена (жълто, „непотвърдена“). */
  last?: LastPrice;
};

function withText<T extends CatalogItem>(it: T, n: string) {
  const norm = normalize(n);
  const words = norm.split(' ');
  const phWords = words.map(phonetic);
  return { ...it, norm, words, ph: phWords.join(' '), phWords };
}

/**
 * Каталогът за търсене: продуктите от kolkostruva плюс продуктите от брошурите, които
 * kolkostruva не покрива (тя е само ~100 основни категории).
 */
export function indexCatalog(
  items: CatalogItem[], brochures: BrochureOffer[] = [], images: Record<string, string> = {}, last: LastSeen[] = [],
): IndexedItem[] {
  // Разделът по категорията на магазина: категориите са ~2000, продуктите — 70 000.
  const byCat = new Map<string, GroupId>();
  const groupOf = (it: CatalogItem): GroupId => {
    if (it.g) return groupFromKzp(it.g);
    const t = it.t ?? '';
    let g = byCat.get(t);
    if (g === undefined) {
      g = t ? groupFromText(t) : 'other';
      byCat.set(t, g);
    }
    return g === 'other' ? groupFromText(t, it.n) : g;
  };
  const out: IndexedItem[] = items.map((it) => ({
    ...withText(it, it.n), grp: groupOf(it), src: 'kzp' as const, size: parseSize(it.n),
    img: images[`${it.c}|${it.k}`],
  }));
  const byKey = new Map(out.map((it) => [`${it.c}|${it.k}`, it]));
  const seen = new Set(byKey.keys());
  for (const o of brochures) {
    const key = `${o.c}|${o.k}`;
    const known = byKey.get(key);
    // Lidl подава в КЗП имена без грамаж; брошурата му го казва.
    if (known && !known.size) known.size = parseSize(o.u) ?? parseSize(o.t);
    if (known && !known.img && o.img) known.img = o.img;
    if (seen.has(key)) continue;
    seen.add(key);
    const n = o.u && !/кг|бр\.?$/.test(o.u) ? `${o.t} ${o.u}` : o.t;
    const base: CatalogItem = { c: o.c, k: o.k, n, g: 0, p: o.op ?? o.p ?? o.cp ?? 0 };
    const it: IndexedItem = {
      ...withText(base, n), grp: groupFromText(o.cat, o.t), src: 'brochure', size: parseSize(o.u) ?? parseSize(o.t),
      img: o.img ?? images[key],
    };
    out.push(it);
    byKey.set(key, it);
  }
  // Продуктите, които са били в брошура: остават в търсенето и кошницата с последната си цена.
  for (const l of last) {
    const key = `${l.c}|${l.k}`;
    const lp = lastPriceOf(l);
    if (!lp) continue;
    const known = byKey.get(key);
    if (known) {
      known.last = lp;
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const n = l.u && !/кг|бр\.?$/.test(l.u) ? `${l.t} ${l.u}` : l.t;
    const base: CatalogItem = { c: l.c, k: l.k, n, g: 0, p: lp.price };
    out.push({
      ...withText(base, n), grp: groupFromText(l.cat ?? '', l.t), src: 'last', size: parseSize(l.u) ?? parseSize(l.t),
      img: images[key], last: lp,
    });
  }
  return out;
}

// Началото на дума; по средата — само за дълги думи („олио“ не бива да хваща „фолио“).
export function tokenMatches(item: IndexedItem, t: string): boolean {
  if (t.length >= 6 ? item.norm.includes(t) : item.words.some((w) => w.startsWith(t))) return true;
  const p = phonetic(t);
  return p.length >= 6 ? item.ph.includes(p) : item.phWords.some((w) => w.startsWith(p));
}

/**
 * Всяка дума от заявката трябва да е начало на дума от името (или част от нея, ако е 6+ букви),
 * буквално или фонетично (кирилица/латиница).
 */
export function matches(item: IndexedItem, qTokens: string[]): boolean {
  return qTokens.every((t) => tokenMatches(item, t));
}

/** Най-честият раздел сред намерените продукти. */
export function dominantGroup(items: IndexedItem[]): GroupId | undefined {
  const count = new Map<GroupId, number>();
  for (const it of items) count.set(it.grp, (count.get(it.grp) ?? 0) + 1);
  let best: GroupId | undefined;
  let n = 0;
  for (const [g, c] of count) if (c > n) [best, n] = [g, c];
  return best;
}

export function search(index: IndexedItem[], query: string, chains: string[], limit = 80): IndexedItem[] {
  const q = tokens(query);
  if (q.length === 0) return [];
  const allowed = new Set(chains);
  const out: { it: IndexedItem; score: number }[] = [];
  for (const it of index) {
    if (!allowed.has(it.c) || !matches(it, q)) continue;
    // По-високо: първата дума от заявката е в началото на името; по-кратко име.
    const score = (it.words[0]?.startsWith(q[0]) ? 0 : 100) + it.n.length;
    out.push({ it, score });
  }
  out.sort((a, b) => a.score - b.score);
  return out.slice(0, limit).map((x) => x.it);
}
