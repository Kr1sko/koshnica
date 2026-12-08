/**
 * Какво се споделя в кръга и как се сглобява с прочетеното на този телефон (без мрежа — за да се проверява лесно).
 * Споделят се само общите оферти: личните купони и ваучери важат само за човека, който ги има.
 */
import type { BrochureOffer, CardId, ChainId } from './types';

export type Saved = BrochureOffer & {
  pkg: string;
  seen: string; // yyyy-mm-dd, кога е прочетена
  guess?: boolean; // срокът не е обявен
  own?: boolean; // личен купон; false = обща; липсва = от стара версия, не знаем
  shared?: boolean; // прочетена от друг телефон в кръга
};
export type SharedOffer = {
  k: string; t: string; u: string; cp: number | null; op: number | null; cd: number | null; from: string; to: string; seen: string; g?: 1;
};
export type SharedRead = { pkg: string; at: number; offers: SharedOffer[] };
type App = { pkg: string; chain: ChainId; card: CardId; label: string };

export function toShared(offers: Saved[], pkg: string, today: string): SharedOffer[] {
  return offers
    .filter((o) => o.pkg === pkg && o.own === false && o.to >= today)
    .map((o) => ({ k: o.k, t: o.t, u: o.u, cp: o.cp, op: o.op, cd: o.cd, from: o.from, to: o.to, seen: o.seen, ...(o.guess ? { g: 1 as const } : {}) }));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const price = (v: unknown) => v === null || (typeof v === 'number' && v >= 0.05 && v < 2000);

/** Идва от друг телефон: каквото не изглежда като оферта, се изхвърля. */
function valid(o: SharedOffer): boolean {
  return !!o && typeof o.k === 'string' && o.k.length > 0 && o.k.length <= 120 &&
    typeof o.t === 'string' && o.t.trim().length >= 3 && o.t.length <= 160 && typeof o.u === 'string' && o.u.length <= 60 &&
    price(o.cp) && price(o.op) && (o.cd === null || (typeof o.cd === 'number' && o.cd > 0 && o.cd <= 80)) &&
    (o.cp !== null || o.cd !== null) && (o.cp === null || o.op === null || o.op > o.cp) &&
    DAY.test(o.from) && DAY.test(o.to) && DAY.test(o.seen) && o.from <= o.to;
}

const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;

export function fromShared(reads: SharedRead[], apps: App[]): Saved[] {
  const best = new Map<string, Saved>();
  for (const r of reads ?? []) {
    const app = apps.find((a) => a.pkg === r?.pkg);
    if (!app || !Array.isArray(r.offers)) continue;
    for (const o of r.offers) {
      if (!valid(o)) continue;
      const key = `${app.chain}|${o.k}`;
      const prev = best.get(key);
      if (prev && prev.seen >= o.seen) continue;
      best.set(key, {
        pkg: app.pkg, c: app.chain, card: app.card, shared: true, own: false, seen: o.seen, guess: !!o.g,
        k: o.k, t: o.t, u: o.u, cat: '', p: null, d: null, cp: o.cp, op: o.op, cd: o.cd, from: o.from, to: o.to,
        note: `от ${app.label}, прочетена от друг телефон на ${dm(o.seen)}${o.g ? '; срокът не е обявен' : ''}`,
      });
    }
  }
  return [...best.values()];
}

/** За същия продукт остава по-новото четене; действащ личен купон не се заменя с общата оферта. */
export function mergeShared(mine: Saved[], others: Saved[], today: string): Saved[] {
  const out = new Map(mine.map((o) => [`${o.c}|${o.k}`, o]));
  for (const o of others) {
    const key = `${o.c}|${o.k}`;
    const m = out.get(key);
    if (m && ((m.own !== false && m.to >= today) || m.seen >= o.seen)) continue;
    out.set(key, o);
  }
  return [...out.values()];
}

/** „a1b2 c3d4-e5f6“ → „A1B2C3D4E5F6“; null, ако не е код. */
export function cleanCode(s: string): string | null {
  // Потребителят може да постави цялата покана.
  const m = s.toUpperCase().match(/(?<![0-9A-Z])[0-9A-F]{4}[ -]?[0-9A-F]{4}[ -]?[0-9A-F]{4}(?![0-9A-Z])/);
  return m ? m[0].replace(/[ -]/g, '') : null;
}
export const showCode = (c: string) => c.replace(/(.{4})(?=.)/g, '$1-');
