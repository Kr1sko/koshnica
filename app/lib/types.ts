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
};

export type Brochures = {
  generated: string;
  chains: Record<ChainId, { offers: number; card: number; weeks: [string, string][] }>;
  offers: BrochureOffer[];
};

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
