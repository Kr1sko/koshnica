/**
 * Офертите от приложенията на магазините (Ф Клуб и т.н.), прочетени от екрана на този телефон.
 * Остават на телефона. Ако потребителят влезе в кръг (share.ts), общите оферти отиват и при другите в него.
 */
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import StoreReader from '@/modules/store-reader';
import { fromShared, mergeShared, type Saved } from './circle';
import { makeMatcher, parseRead, type ReadOffer, type ReadResult } from './appreader';
import type { DataBundle } from './data';
import { tokens, type IndexedItem } from './search';
import { sharedReads, syncCircle, unshare } from './share';
import type { CardId, ChainId, LastSeen } from './types';

export type StoreApp = { pkg: string; chain: ChainId; card: CardId; label: string; where: string };

export const STORE_APPS: StoreApp[] = [
  { pkg: 'com.fantastico.fclub', chain: 'fantastico', card: 'fantastico_card', label: 'Ф Клуб (Fantastico)', where: 'офертите' },
  { pkg: 'bg.billa.app', chain: 'billa', card: 'billa_card', label: 'BILLA', where: 'офертите или ваучерите' },
  { pkg: 'com.kaufland.Kaufland', chain: 'kaufland', card: 'kaufland_card', label: 'Kaufland', where: 'офертите или купоните' },
  { pkg: 'com.lidl.eci.lidlplus', chain: 'lidl', card: 'lidl_plus', label: 'Lidl Plus', where: 'офертите или купоните' },
];
/** Измислен магазин за проверките на емулатор; на телефон го няма. */
const TEST_APP: StoreApp = { pkg: 'bg.koshnica.testshop', chain: 'fantastico', card: 'fantastico_card', label: 'Тестов магазин', where: 'офертите' };

export const ALL_APPS = [...STORE_APPS, TEST_APP];

export const readerSupported = Platform.OS === 'android' && !!StoreReader;

export function storeApps(): (StoreApp & { installed: boolean })[] {
  const have = new Set(StoreReader?.installed() ?? []);
  return [...STORE_APPS, ...(have.has(TEST_APP.pkg) ? [TEST_APP] : [])].map((a) => ({ ...a, installed: have.has(a.pkg) }))
    .sort((a, b) => Number(b.installed) - Number(a.installed)); // инсталираните най-отгоре
}
const appOf = (pkg: string) => ALL_APPS.find((a) => a.pkg === pkg);

// ------------------------------------------------------------ запазеното на телефона
export type AppInfo = { at: number; read: number; offers: number; lines: number };
type Store = { apps: Record<string, AppInfo>; offers: Saved[] };

const EMPTY: Store = { apps: {}, offers: [] };
const KEEP_DAYS = 400; // колкото архива на брошурите
/** Без обявен срок: вярваме на цената толкова дни след четенето, после е „непотвърдена“ (жълто). */
const UNDATED_DAYS = 3;

const file = () => new File(Paths.document, 'app-offers.json');

export async function loadStore(): Promise<Store> {
  if (!readerSupported) return EMPTY;
  try {
    const f = file();
    return f.exists ? (JSON.parse(await f.text()) as Store) : EMPTY;
  } catch {
    return EMPTY;
  }
}

async function saveStore(s: Store) {
  const f = file();
  if (!f.exists) f.create();
  await f.write(JSON.stringify(s));
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;

export function toOffers(app: StoreApp, read: ReadOffer[], at: number, index: IndexedItem[]): Saved[] {
  const match = makeMatcher(index.filter((p) => p.c === app.chain));
  const day = new Date(at);
  const today = iso(day);
  const out = new Map<string, Saved>();
  for (const o of read) {
    const m = match(o);
    if (o.price == null && !m) continue; // „−20%“ върху неизвестна цена не ни казва нищо
    const k = m?.k ?? `app:${tokens(`${o.t} ${o.u}`).join('-')}`.slice(0, 120);
    const to = o.to ?? iso(addDays(day, UNDATED_DAYS - 1));
    if (to < today) continue; // изтекла
    out.set(k, {
      pkg: app.pkg, seen: today, guess: !o.to, own: !!o.own,
      c: app.chain, k, t: o.t, u: o.u, cat: '',
      p: null, d: null, card: app.card,
      op: o.old, cp: o.price, cd: o.pct,
      from: o.from ?? today, to,
      note: o.to ? `от ${app.label}` : `от ${app.label}, видяна на ${dm(today)}; срокът не е обявен`,
    });
  }
  return [...out.values()];
}

export type ImportResult = {
  app: StoreApp; lines: number; offers: number; cats: number; missed: string[]; images: string[]; complete: boolean;
  /** Прочетените места („Месни продукти › Пилешко“) и колко надписа има във всяко. */
  places: { t: string; lines: number }[];
};

/** Обработва прочетеното (ако има) и го запазва. Връща какво е намерено за всяко приложение. */
export async function importPending(index: IndexedItem[]): Promise<ImportResult[]> {
  if (!StoreReader) return [];
  const res: ImportResult[] = [];
  for (const pkg of StoreReader.pending()) {
    const app = appOf(pkg);
    const raw = await StoreReader.read(pkg);
    if (!app || !raw) continue;
    const r = JSON.parse(raw) as ReadResult;
    const store = await loadStore();
    if (store.apps[pkg]?.at === r.at) continue; // вече е обработено; файлът стои за „Изпрати проба“
    const fresh = toOffers(app, parseRead(r), r.at, index);
    const limit = iso(addDays(new Date(), -KEEP_DAYS));
    const byKey = new Map(store.offers.filter((o) => o.to >= limit).map((o) => [`${o.pkg}|${o.k}`, o]));
    for (const o of fresh) {
      const prev = byKey.get(`${o.pkg}|${o.k}`);
      byKey.set(`${o.pkg}|${o.k}`, { ...o, op: o.op ?? prev?.op ?? null });
    }
    // Недатирана оферта, която вече я няма в приложението, не е потвърдена.
    const now = new Set(fresh.map((o) => o.k));
    const yesterday = iso(addDays(new Date(r.at), -1));
    // Ако не са минати всички категории, липсващата оферта може просто да не е видяна.
    const complete = !!r.complete && !r.missed?.length;
    if (fresh.length && complete) {
      for (const [key, o] of byKey) {
        if (o.pkg === pkg && o.guess && !now.has(o.k) && o.to > yesterday) byKey.set(key, { ...o, to: yesterday });
      }
    }
    await saveStore({
      apps: { ...store.apps, [pkg]: { at: r.at, read: fresh.length, offers: fresh.length, lines: r.lines } },
      offers: [...byKey.values()],
    });
    res.push({
      app, lines: r.lines, offers: fresh.length, cats: r.cats?.length ?? 0, missed: r.missed ?? [], images: r.images ?? [], complete,
      places: (r.cats ?? []).map((c) => ({ t: c.t, lines: c.lines })),
    });
  }
  return res;
}

export async function forgetApp(pkg: string) {
  const s = await loadStore();
  const apps = { ...s.apps };
  delete apps[pkg];
  await saveStore({ apps, offers: s.offers.filter((o) => o.pkg !== pkg) });
  StoreReader?.clear(pkg);
  await unshare(pkg);
}

/**
 * Проба от прочетеното, за да се оправи разпознаването. Без дълги числа (карта, телефон) и имейли;
 * потребителят вижда текста, преди да го изпрати.
 */
export async function sampleText(pkg: string): Promise<string | null> {
  const raw = await StoreReader?.read(pkg);
  if (!raw) return null;
  const r = JSON.parse(raw) as ReadResult;
  const n = r.screens.length;
  // Първо екраните, на които нещо не се е отворило.
  const bad = r.screens.flatMap((s, i) => (s.x ? [i] : [])).slice(0, 3);
  const pick = [...new Set([...bad, 0, 1, 2, Math.floor(n / 2), n - 1])].filter((i) => i >= 0 && i < n);
  return JSON.stringify({ pkg, total: n, lines: r.lines, cats: r.cats, missed: r.missed, images: r.images, complete: r.complete, trace: r.trace, screens: pick.map((i) => r.screens[i]) })
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<имейл>')
    .replace(/\d(?:[ -]?\d){7,}/g, '<номер>')
    .slice(0, 90_000);
}

// ------------------------------------------------------------ към общите данни
/** Прочетеното от другите в кръга, по приложение: последното четене и действащите оферти. */
export async function sharedInfo(): Promise<Record<string, { at: number; offers: Saved[] }>> {
  const reads = await sharedReads();
  const offers = fromShared(reads, STORE_APPS);
  const out: Record<string, { at: number; offers: Saved[] }> = {};
  for (const r of reads) {
    if (!out[r.pkg] || out[r.pkg].at < r.at) out[r.pkg] = { at: r.at, offers: offers.filter((o) => o.pkg === r.pkg) };
  }
  return out;
}

/** Добавя офертите от приложенията към брошурите; изтеклите стават „последна цена“. */
export async function withAppOffers(data: DataBundle): Promise<DataBundle> {
  const store = await loadStore();
  const today = iso(new Date());
  // Без връзка: последно полученото от кръга.
  const reads = await syncCircle(store).catch(() => sharedReads());
  const offers = mergeShared(store.offers, fromShared(reads, STORE_APPS), today);
  if (!offers.length) return data;
  // Същият продукт на същата цена вече е дошъл от сайта на веригата — не го показваме два пъти.
  const sig = (c: string, t: string, u: string, p: number | null | undefined) => `${c}|${tokens(`${t} ${u}`).sort().join(' ')}|${p}`;
  const web = new Set(data.brochures.offers.filter((o) => o.from <= today).map((o) => sig(o.c, o.t, o.u, o.cp ?? o.p)));
  const live = offers.filter((o) => o.to >= today && !web.has(sig(o.c, o.t, o.u, o.cp)));
  const known = new Set(data.last.map((l) => `${l.c}|${l.k}`));
  const old: LastSeen[] = offers
    .filter((o) => o.to < today && (o.cp != null || o.op != null) && !known.has(`${o.c}|${o.k}`))
    .map((o) => ({
      c: o.c, k: o.k, t: o.t, u: o.u, card: o.card ?? undefined, cp: o.cp ?? undefined, from: o.from, to: o.to,
      op: o.op ?? undefined, opTo: o.op != null ? o.to : undefined, seen: o.seen,
    }));
  // Обявена е само една цена: не е „намаление“, но е потвърдена цена за днес.
  const priced = new Set(data.prices.map((x) => `${x.c}|${x.k}`));
  const single = live
    .filter((o) => !o.shared && o.cp != null && o.op == null && o.from <= today && !priced.has(`${o.c}|${o.k}`))
    .map((o) => ({ c: o.c, k: o.k, p: o.cp!, nt: 1 }));
  return {
    ...data,
    prices: [...data.prices, ...single],
    brochures: { ...data.brochures, offers: [...data.brochures.offers, ...live] },
    last: [...data.last, ...old],
  };
}
