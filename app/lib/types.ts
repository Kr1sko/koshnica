// Форматът на JSON файловете, които прави ingest/kolkostruva_ingest.py.
import type { Size } from './units';

export type ChainId = string;

/** Продукт от каталога на една верига. */
export type CatalogItem = {
  c: ChainId; // верига
  k: string; // код на продукта във веригата
  n: string; // наименование
  g: number; // категория по КЗП
  p: number; // типична (медианна) цена на дребно, EUR
  t?: string; // категорията в онлайн магазина (за продуктите извън КЗП, g = 0)
};

/** Цената на продукт в един град (или онлайн): prices/<ЕКАТТЕ>.json. */
export type CityPrice = {
  c: ChainId;
  k: string;
  p: number; // обичайна цена в града (медиана по обектите)
  s?: number; // най-ниска промоционална цена, ако има
  ns?: number; // в колко обекта е в промоция
  nt: number; // в колко обекта в града се продава
};

/** Промоция на продукт в един град (или онлайн). */
export type Promo = {
  c: ChainId;
  k: string;
  p: number; // обичайна цена в града
  s: number; // най-ниска промоционална цена в града
  d: number; // отстъпка в %
  ns: number; // в колко обекта е в промоция
  nt: number; // в колко обекта в града се продава
};

export type ChainMeta = {
  name: string;
  date: string;
  online: boolean;
  stores: number;
  products: number;
  promos: number;
};

export type Meta = {
  source: string;
  generated: string;
  currency: string;
  chains: Record<ChainId, ChainMeta>;
};

export type City = {
  code: string;
  name: string;
  stores: number;
  chains: ChainId[];
};

export type ProductRef = { c: ChainId; k: string };

export type CardId = 'kaufland_card' | 'lidl_plus' | 'billa_card' | 'fantastico_card' | 'metro_card';

/** Оферта от брошура (текуща или следваща седмица), национална. */
export type BrochureOffer = {
  c: ChainId;
  k: string;
  t: string; // заглавие
  u: string; // разфасовка
  p: number | null; // цена за всички
  op: number | null; // обичайна цена
  d: number | null; // отстъпка % за всички
  card: CardId | null;
  cp: number | null; // цена с карта
  cd: number | null; // отстъпка % с карта
  from: string;
  to: string;
  cat: string;
  img?: string;
  note?: string; // „при покупка на 2 бр.“ и т.н.
  ai?: boolean; // прочетено от страниците на брошурата с AI
  reg?: boolean; // обикновената цена, казана в брошурата (op = p) — потвърдена, но не е промоция
};

export type Brochures = {
  generated: string;
  chains: Record<ChainId, { offers: number; card: number; weeks: [string, string][] }>;
  offers: BrochureOffer[];
};

/**
 * Продукт, който някога е бил в брошура (last.json). Когато офертата изтече, магазинът не е длъжен
 * да казва цената му (КЗП обхваща само основните храни) — знаем само последната.
 */
export type LastSeen = {
  c: ChainId;
  k: string;
  t: string;
  u: string;
  cat?: string;
  p?: number; // последната промоционална цена за всички
  card?: CardId;
  cp?: number; // последната цена с карта
  from?: string;
  to?: string; // до кога важеше последната оферта
  op?: number; // последната обичайна цена, ако търговецът я е обявил
  opTo?: string; // до кога важеше офертата, в която е обявена
  seen?: string;
};

/** Последната известна цена — непотвърдена, показва се в жълто. */
export type LastPrice = {
  price: number;
  kind: 'regular' | 'promo'; // обичайната от брошурата или (ако не е казана) промоционалната
  date?: string; // до кога важеше офертата
  card?: boolean;
};

export function lastPriceOf(l: LastSeen): LastPrice | undefined {
  if (l.op != null) return { price: l.op, kind: 'regular', date: l.opTo ?? l.to };
  const p = l.p ?? l.cp;
  return p != null ? { price: p, kind: 'promo', date: l.to, card: l.p == null } : undefined;
}

/** Нещо, което потребителят купува всеки месец. */
export type BasketItem = {
  id: string;
  title: string;
  qty: number; // брой на месец
  products: ProductRef[]; // конкретно избрани продукти от веригите
  /** Ако е зададено: всички продукти, чието име съдържа тези думи, също се следят. */
  keywords: string;
  /** Раздел в кошницата; ако липсва, се извежда от първия продукт. */
  group?: string;
  /** Разфасовката, която обикновено купуваш (500 г). Тогава цените се сравняват на кг/л. */
  size?: Size;
  /** Може ли и подобна разфасовка (от половината до 2,5 пъти). По подразбиране — да. */
  flex?: boolean;
  /** Баркодът, ако продуктът е добавен със сканиране — при следващо сканиране го намираме веднага. */
  ean?: string;
  /** Снимка на продукта (напр. от Open Food Facts при сканиране). */
  img?: string;
  /** В коя кошница е (id в облака). Без акаунт — няма. */
  list?: string;
  createdAt: number;
};

export type Settings = {
  city: string; // ЕКАТТЕ код
  chains: ChainId[]; // следени вериги
  cards: CardId[]; // карти за лоялност, които клиентът има
  /** Веригите, които приложението вече познава; новите се включват автоматично. */
  known?: ChainId[];
  /** Известие в четвъртък за промоциите от кошницата (по подразбиране — да). */
  notify?: boolean;
};

export const refKey = (r: ProductRef) => `${r.c}|${r.k}`;
