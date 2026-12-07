/** Кога приложението на магазина има нови оферти, за да напомним „Обнови“. */
export type DueOffer = { to: string; seen: string; guess?: boolean };
export type Due = { at: Date; ended: string | null }; // ended: последният ден на брошурата; null = просто мина седмица

const HOUR = 9;
const WEEK = 7;
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Сутринта след последния ден на брошурата, прочетена последно. Няколко оферти с по-кратък срок не са край на брошурата:
 * гледаме първата дата, на която изтича поне една четвърт от тях. Без обявени дати, или ако са далеч — след седмица.
 */
export function nextUpdate(readAt: number, offers: DueOffer[]): Due {
  const read = new Date(readAt);
  const day = iso(read);
  const week = new Date(read.getFullYear(), read.getMonth(), read.getDate() + WEEK, HOUR);
  const dated = offers.filter((o) => !o.guess && o.seen === day && o.to >= day);
  const count = new Map<string, number>();
  for (const o of dated) count.set(o.to, (count.get(o.to) ?? 0) + 1);
  const end = [...count.keys()].sort().find((to) => count.get(to)! >= dated.length / 4);
  if (!end) return { at: week, ended: null };
  const [y, m, d] = end.split('-').map(Number);
  const at = new Date(y, m - 1, d + 1, HOUR);
  return at <= week ? { at, ended: end } : { at: week, ended: null };
}
