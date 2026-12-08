import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { withAppOffers } from './appsync';
import { brochureRegular, complete } from './clean';
import type { Brochures, CatalogItem, City, CityPrice, LastSeen, Meta, Promo } from './types';
import type { Stats } from './history';

/**
 * Откъде се взимат данните:
 *  1. app.json -> expo.extra.dataUrl: GitHub Pages, обновява се всеки ден от GitHub Actions;
 *  2. с EXPO_PUBLIC_LOCAL_DATA=1 (за проба на промени в скриптовете) — локалните данни:
 *     в браузъра /data/v1 от папката public/, на телефон с Expo Go — през компютъра с `npx expo start`.
 */
export function dataBaseUrl(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as { dataUrl?: string };
  if (extra.dataUrl && process.env.EXPO_PUBLIC_LOCAL_DATA !== '1') return extra.dataUrl.replace(/\/$/, '');
  if (Platform.OS === 'web') return '/data/v1';
  const host = Constants.expoConfig?.hostUri; // напр. "192.168.1.20:8081"
  return host ? `http://${host}/data/v1` : '/data/v1';
}

async function fetchJson<T>(path: string): Promise<T> {
  // 'no-cache': браузърът пита сървъра дали файлът е сменен (ETag) — непроменен не се тегли пак.
  const res = await fetch(`${dataBaseUrl()}/${path}`, { cache: 'no-cache' } as RequestInit);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

const K = {
  meta: 'data:meta',
  cities: 'data:cities',
  catalog: 'data:catalog',
  prices: (city: string) => `data:prices:${city}`,
  brochures: 'data:brochures',
  inbox: 'data:inbox',
  images: 'data:images',
  stats: 'data:stats',
  last: 'data:last',
};

const EMPTY_BROCHURES: Brochures = { generated: '', chains: {}, offers: [] };

// Каталогът с онлайн магазините е ~10 MB — не се побира в AsyncStorage (на Android ~6 MB общо,
// заедно с кошницата). На телефона кешът е във файлове; в браузъра големите не се пазят
// (localStorage е ~5 MB) — там ги пази HTTP кешът на браузъра.
const BIG = 400_000;
const cacheFile = (key: string) => new File(Paths.cache, `${key.replace(/[^a-z0-9_-]/gi, '_')}.json`);

async function readCache<T>(key: string): Promise<T | null> {
  try {
    if (Platform.OS !== 'web') {
      const f = cacheFile(key);
      if (f.exists) return JSON.parse(await f.text()) as T;
    }
    const s = await AsyncStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: unknown) {
  try {
    const s = JSON.stringify(value);
    if (Platform.OS !== 'web') {
      const f = cacheFile(key);
      if (!f.exists) f.create();
      await f.write(s);
      await AsyncStorage.removeItem(key); // старият кеш от предишните версии
      return;
    }
    if (s.length > BIG) {
      await AsyncStorage.removeItem(key);
      return;
    }
    await AsyncStorage.setItem(key, s);
  } catch {
    // Кешът е само за офлайн режим; ако няма място, продължаваме без него.
    try {
      await AsyncStorage.removeItem(key);
    } catch {}
  }
}

export type DataBundle = {
  meta: Meta;
  cities: City[];
  catalog: CatalogItem[];
  prices: CityPrice[]; // всички цени в избрания град + онлайн веригите
  promos: Promo[]; // само промоциите от prices
  brochures: Brochures;
  inbox: InboxItem[]; // продукти, прочетени от снимки (виж inbox.json)
  images: Record<string, string>; // снимка по refKey (images.json, от брошурите)
  stats: Stats; // средни цени за 3 месеца по refKey (stats.json)
  last: LastSeen[]; // последните известни цени на продуктите от брошурите (last.json)
  offline: boolean; // true, ако са от кеша, защото мрежата не отговори
};

type Cached<T> = { generated: string; value: T };

/** Взима данните и добавя офертите, прочетени от приложенията на магазините на този телефон. */
export async function loadData(city: string): Promise<DataBundle> {
  const d = await loadPublic(city);
  const offers = complete(d.brochures.offers, 't');
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return withAppOffers({
    ...d,
    prices: [...d.prices, ...brochureRegular(offers, d.prices, today)],
    catalog: complete(d.catalog, 'n'),
    brochures: { ...d.brochures, offers },
    last: complete(d.last, 't'),
  });
}

/** Публичните данни; ако сървърът не отговаря, връща последните запазени. */
async function loadPublic(city: string): Promise<DataBundle> {
  let meta: Meta | null = null;
  try {
    meta = await fetchJson<Meta>('meta.json');
  } catch {
    meta = null;
  }

  if (!meta) {
    const cm = await readCache<Meta>(K.meta);
    const cc = await readCache<Cached<City[]>>(K.cities);
    const cat = await readCache<Cached<CatalogItem[]>>(K.catalog);
    const pr = await readCache<Cached<CityPrice[]>>(K.prices(city));
    if (!cm || !cc || !cat) throw new Error('Няма връзка със сървъра с данни и няма запазени данни.');
    const br = (await readCache<Brochures>(K.brochures)) ?? EMPTY_BROCHURES;
    const on = await readCache<Cached<CityPrice[]>>(K.prices('online'));
    const sh = await readCache<Cached<CityPrice[]>>(K.prices('shops'));
    const prices = [...(sh?.value ?? []), ...(pr?.value ?? []), ...(on?.value ?? [])];
    return {
      meta: cm, cities: cc.value, catalog: cat.value, prices, promos: promosOf(prices),
      brochures: br, inbox: (await readCache<InboxItem[]>(K.inbox)) ?? [],
      images: (await readCache<Record<string, string>>(K.images)) ?? {},
      stats: (await readCache<Cached<Stats>>(K.stats))?.value ?? {},
      last: (await readCache<Cached<{ items: LastSeen[] }>>(K.last))?.value?.items ?? [], offline: true,
    };
  }

  const gen = meta.generated;
  const cached = async <T,>(key: string, path: string, fallback?: T): Promise<T> => {
    const c = await readCache<Cached<T>>(key);
    if (c && c.generated === gen) return c.value;
    try {
      const v = await fetchJson<T>(path);
      await writeCache(key, { generated: gen, value: v });
      return v;
    } catch (e) {
      if (fallback !== undefined) return fallback; // напр. град без промоции
      throw e;
    }
  };

  const [cities, catalog, cityPrices, online, shops, brochures, inbox, images, stats, last] = await Promise.all([
    cached<City[]>(K.cities, 'cities.json'),
    cached<CatalogItem[]>(K.catalog, 'catalog.json'),
    cached<CityPrice[]>(K.prices(city), `prices/${city}.json`, []),
    cached<CityPrice[]>(K.prices('online'), 'prices/online.json', []),
    // Пълните каталози на онлайн магазините (eBag, BulMag, Avanti): артикулите извън КЗП.
    cached<CityPrice[]>(K.prices('shops'), 'prices/shops.json', []),
    loadBrochures(),
    loadInbox(),
    fetchOrCache<Record<string, string>>(K.images, 'images.json', {}),
    // Историята на цените: дали промоцията е истинска и кога да се заредиш (още я няма — празно).
    cached<Stats>(K.stats, 'stats.json', {}),
    // Всеки продукт, който някога е бил в брошура, остава — с последната си цена (непотвърдена).
    cached<{ items: LastSeen[] }>(K.last, 'last.json', { items: [] }).then((x) => x.items ?? []),
  ]);
  await writeCache(K.meta, meta);
  const prices = [...shops, ...cityPrices, ...online];
  return { meta, cities, catalog, prices, promos: promosOf(prices), brochures, inbox, images, stats, last, offline: false };
}

/** Винаги от сървъра (сменя се често), а без връзка — последното запазено. */
async function fetchOrCache<T>(key: string, path: string, fallback: T): Promise<T> {
  try {
    const v = await fetchJson<T>(path);
    await writeCache(key, v);
    return v;
  } catch {
    return (await readCache<T>(key)) ?? fallback;
  }
}

function promosOf(prices: CityPrice[]): Promo[] {
  const out: Promo[] = [];
  for (const x of prices) {
    if (x.s == null || !(x.s < x.p)) continue;
    out.push({ c: x.c, k: x.k, p: x.p, s: x.s, d: Math.round(100 * (1 - x.s / x.p)), ns: x.ns ?? 1, nt: x.nt });
  }
  return out;
}

/** Брошурите се обновяват отделно (всеки път, когато излезе нова), затова не гледат meta.generated. */
async function loadBrochures(): Promise<Brochures> {
  try {
    const b = await fetchJson<Brochures>('brochures.json');
    await writeCache(K.brochures, b);
    return b;
  } catch {
    return (await readCache<Brochures>(K.brochures)) ?? EMPTY_BROCHURES;
  }
}

/**
 * „Входящи“: продукти, които Claude е прочел от снимки (продукт, касова бележка, списък на хартия).
 * Файлът е data/v1/inbox.json: {"items": [{"id", "title", "qty", "source", "note"}]}.
 */
export type InboxItem = {
  id: string;
  title: string; // „Краве сирене Лакрима“
  qty?: number;
  source?: 'photo' | 'receipt' | 'list';
  note?: string; // напр. „от бележка Kaufland 05.12“
};

async function loadInbox(): Promise<InboxItem[]> {
  try {
    const r = await fetchJson<{ items?: InboxItem[] }>('inbox.json');
    const items = (r.items ?? []).filter((x) => x && x.id && x.title);
    await writeCache(K.inbox, items);
    return items;
  } catch {
    return (await readCache<InboxItem[]>(K.inbox)) ?? [];
  }
}
