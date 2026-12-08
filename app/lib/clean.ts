import type { BrochureOffer, CityPrice } from './types';

/** Обикновените цени, казани в брошурата („в асортимента и 55 бр. за 13.99 €“), за продуктите извън КЗП. */
export function brochureRegular(offers: BrochureOffer[], known: CityPrice[], today: string): CityPrice[] {
  const have = new Set(known.map((x) => `${x.c}|${x.k}`));
  return offers
    .filter((o) => o.reg && o.p != null && o.from <= today && o.to >= today && !have.has(`${o.c}|${o.k}`))
    .map((o) => ({ c: o.c, k: o.k, p: o.p!, nt: 0 }));
}

/** Запис без код или име (сбъркан в източника) не бива да събаря приложението — просто го няма. */
export function complete<T extends { c?: string; k?: string }>(items: T[] | null | undefined, name: keyof T): T[] {
  return (items ?? []).filter((x) => !!x && !!x.c && !!x.k && typeof x[name] === 'string' && (x[name] as string).trim() !== '');
}
