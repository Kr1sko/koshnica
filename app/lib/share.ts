/**
 * Кръгът: телефоните в него си споделят офертите, прочетени от приложенията на магазините.
 * Един чете Ф Клуб, друг BILLA — всички виждат и двете, и в уеб версията на iPhone.
 * Функциите са в supabase/share.sql; в приложението стои само публичният ключ.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

import { readCache, writeCache } from './cache';
import { toShared, type Saved, type SharedRead } from './circle';

const extra = (Constants.expoConfig?.extra ?? {}) as { supabaseUrl?: string; supabaseKey?: string };
export const shareSupported = !!extra.supabaseUrl && !!extra.supabaseKey;

const KEY = 'user:circle';
const CACHE = 'share:reads';
type Circle = { code: string; device: string; sent: Record<string, number> };

const newDevice = () =>
  'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 10_000);
  let res: Response;
  try {
    res = await fetch(`${extra.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: extra.supabaseKey!, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: stop.signal,
    });
  } catch {
    throw new Error('Няма връзка със споделянето. Опитай пак след малко.');
  } finally {
    clearTimeout(timer);
  }
  const body = await res.text();
  if (!res.ok) {
    let msg = '';
    try {
      msg = (JSON.parse(body) as { message?: string }).message ?? '';
    } catch {}
    throw new Error(/[а-я]/i.test(msg) ? msg : `Споделянето не отговори (${res.status}).`);
  }
  return (body ? JSON.parse(body) : null) as T;
}

export async function getCircle(): Promise<Circle | null> {
  if (!shareSupported) return null;
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Circle | null;
  } catch {
    return null;
  }
}
const save = (c: Circle) => AsyncStorage.setItem(KEY, JSON.stringify(c));

export async function createCircle(): Promise<string> {
  const code = await rpc<string>('circle_new', {});
  await save({ code, device: newDevice(), sent: {} });
  return code;
}

export async function joinCircle(code: string): Promise<void> {
  const device = newDevice();
  const reads = await rpc<SharedRead[]>('circle_get', { p_code: code, p_device: device }); // грешен код → грешка
  await save({ code, device, sent: {} });
  await writeCache(CACHE, reads ?? []);
}

export async function leaveCircle(): Promise<void> {
  const c = await getCircle();
  if (!c) return;
  await rpc('circle_drop', { p_code: c.code, p_device: c.device, p_pkg: null });
  await AsyncStorage.removeItem(KEY);
  await writeCache(CACHE, []);
}

/** „Изтрий“: маха споделеното от този телефон. Без връзка ще се махне при следващото обновяване. */
export async function unshare(pkg: string): Promise<void> {
  const c = await getCircle();
  if (!c || !(pkg in c.sent)) return;
  await save({ ...c, sent: { ...c.sent, [pkg]: -1 } });
  await syncCircle({ apps: {}, offers: [] }).catch(() => {});
}

/** Последно полученото от другите телефони, без мрежа. */
export async function sharedReads(): Promise<SharedRead[]> {
  return (await getCircle()) ? ((await readCache<SharedRead[]>(CACHE)) ?? []) : [];
}

/** Качва новопрочетеното на този телефон и взима прочетеното от другите. */
export async function syncCircle(store: { apps: Record<string, { at: number }>; offers: Saved[] }): Promise<SharedRead[]> {
  const c = await getCircle();
  if (!c) return [];
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sent = { ...c.sent };
  for (const [pkg, at] of Object.entries(c.sent)) {
    if (at !== -1) continue;
    await rpc('circle_drop', { p_code: c.code, p_device: c.device, p_pkg: pkg });
    delete sent[pkg];
  }
  for (const [pkg, info] of Object.entries(store.apps)) {
    if (sent[pkg] === info.at) continue;
    const offers = toShared(store.offers, pkg, today);
    if (!offers.length) continue;
    await rpc('circle_put', { p_code: c.code, p_device: c.device, p_pkg: pkg, p_at: info.at, p_offers: offers });
    sent[pkg] = info.at;
  }
  const reads = (await rpc<SharedRead[]>('circle_get', { p_code: c.code, p_device: c.device })) ?? [];
  // Междувременно потребителят може да е излязъл или да е в друг кръг.
  if ((await getCircle())?.device !== c.device) return [];
  await save({ ...c, sent });
  await writeCache(CACHE, reads);
  return reads;
}
