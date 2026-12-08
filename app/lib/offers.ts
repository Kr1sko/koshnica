import { phonetic, tokens } from './search';
import type { BrochureOffer } from './types';

/** Всяка дума от търсенето да е начало на дума в името; „лаваца“ намира и Lavazza. */
export function filterOffers(offers: BrochureOffer[], query: string): BrochureOffer[] {
  const q = tokens(query).map(phonetic).filter(Boolean);
  if (!q.length) return offers;
  return offers.filter((o) => {
    const w = tokens(`${o.t} ${o.u}`).map(phonetic);
    return q.every((x) => w.some((y) => y.startsWith(x)));
  });
}

const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;

/** По срок: първо действащите, които свършват най-скоро, после предстоящите. */
export function groupOffers(offers: BrochureOffer[], today: string): { title: string; data: BrochureOffer[] }[] {
  const by = new Map<string, BrochureOffer[]>();
  for (const o of offers) {
    const key = o.from <= today ? `0|${o.to}` : `1|${o.from}|${o.to}`;
    by.set(key, [...(by.get(key) ?? []), o]);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, data]) => {
    const [soon, a, b] = key.split('|');
    return { title: soon === '0' ? `Сега, до ${dm(a)}` : `Предстои, ${dm(a)}–${dm(b)}`, data };
  });
}
