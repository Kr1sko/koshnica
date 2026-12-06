/**
 * Цените назад във времето (stats.json, от ingest/history.py): дали промоцията е истинска
 * и кога си струва да се заредиш.
 *
 * За всеки продукт (верига|код): [средна обичайна, най-ниска, дни с данни, средно платена].
 * „Средно платена“ включва промоциите — ако продуктът е „на промоция“ почти постоянно,
 * тя е реалната му цена и „−30%“ от надутата обичайна не е отстъпка.
 */
import type { GroupId } from './groups';

export type Stat = [avgRegular: number, low: number, days: number, avgPaid: number];
export type Stats = Record<string, Stat>;

export type PromoTruth = {
  usual: number; // обичайно платена цена за последните ~3 месеца
  real: number; // реалната отстъпка спрямо нея, %
  verdict: 'real' | 'weak' | 'fake';
  lowest: boolean; // най-ниската цена за периода
  days: number;
};

/** Колко е истинска отстъпката: сравнява с това, което се плаща средно за 3 месеца. */
export function promoTruth(price: number, claimed: number, st: Stat | undefined): PromoTruth | null {
  if (!st) return null;
  const [, low, days, avgPaid] = st;
  if (!(avgPaid > 0)) return null;
  const real = Math.round(100 * (1 - price / avgPaid));
  const verdict: PromoTruth['verdict'] =
    real < 3 ? 'fake' : real < Math.max(5, claimed * 0.6) ? 'weak' : 'real';
  return { usual: avgPaid, real: Math.max(0, real), verdict, lowest: price <= low * 1.005, days };
}

// Неща, които не се развалят бързо — тях има смисъл да купиш за 2–3 месеца напред.
const LASTING = new Set<GroupId>([
  'basics', 'canned', 'grains', 'coffee', 'drinks', 'alcohol', 'household', 'hygiene', 'sweets', 'pets', 'baby',
]);

/** „Зареди се“: трайна стока на най-ниската си цена от 3 месеца и поне 8% под обичайната. */
export function stockUp(price: number, grp: GroupId, st: Stat | undefined): boolean {
  if (!st || !LASTING.has(grp)) return false;
  const [, low, days, avgPaid] = st;
  return days >= 30 && price <= low * 1.005 && price < avgPaid * 0.92;
}
