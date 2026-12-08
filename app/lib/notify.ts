/**
 * Известие всеки четвъртък в 18:00: кое от кошницата е в промоция и къде е най-евтино.
 *
 * Без сървър: телефонът сам смята. Известието се насрочва за следващия четвъртък с текущите оферти
 * и се пренасрочва (с новите цени) при всяко отваряне на приложението и във фона
 * (Android пуска фоновата задача горе-долу на няколко часа). В браузъра (iPhone) няма известия.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { nextUpdate } from './appdue';
import { ALL_APPS, loadStore, sharedInfo } from './appsync';
import { chainLabel } from './chains';
import { compareBasket, type BasketCompare } from './compare';
import { loadData, type DataBundle } from './data';
import { computeDeals, enabledChains, eur, productsForItem, promoLabel, typicalSize, type AllDeals } from './deals';
import { indexCatalog } from './search';
import type { BasketItem, Settings } from './types';

export const NOTIFY_TASK = 'inflachenko-weekly-deals';
const ID = 'weekly-deals';
const CHANNEL = 'deals';
const SEEN_KEY = 'user:dealsSeen';
const REMIND_ID = 'apps-reminder';
export const notificationsSupported = Platform.OS !== 'web';

export type Message = { title: string; body: string };

/** Текстът на известието. */
export function dealsMessage(basket: BasketItem[], deals: AllDeals, cmp: BasketCompare | null): Message | null {
  if (!basket.length) return null;
  // Тази седмица + следващата (брошурите излизат в четвъртък), без фалшивите промоции.
  const best = new Map<string, { title: string; chain: string; pct: string; saving: number; stock: boolean }>();
  for (const w of ['now', 'next'] as const) {
    for (const [id, ds] of deals[w].byItem) {
      const d = ds.find((x) => x.offer.truth?.verdict !== 'fake');
      if (!d) continue;
      const pct = promoLabel(d.offer, true);
      const prev = best.get(id);
      if (!prev || d.saving > prev.saving) {
        best.set(id, { title: d.item.title, chain: d.offer.c, pct, saving: d.saving, stock: d.stock });
      }
    }
  }
  const list = [...best.values()].sort((a, b) => b.saving - a.saving);
  const store = cmp?.stores[0];
  const cheapest = store ? `Цялата кошница е най-евтина в ${chainLabel(store.chain)}: ${eur(store.full)}.` : '';
  if (!list.length) return store ? { title: 'Цените за седмицата', body: cheapest } : null;
  const top = list
    .slice(0, 3)
    .map((x) => `${x.stock ? '📦 ' : ''}${x.title} ${x.pct === 'в брошурата' ? 'е в брошурата' : x.pct} ${x.pct === 'в брошурата' ? 'на' : 'в'} ${chainLabel(x.chain)}`)
    .join(', ');
  const more = list.length > 3 ? ` и още ${list.length - 3}` : '';
  return {
    title: `${list.length} ${list.length === 1 ? 'продукт' : 'продукта'} от кошницата са в промоция`,
    body: `${top}${more}. ${cheapest}`.trim(),
  };
}

type SeenDeals = { items: string[]; sigs: Record<string, number> };

/**
 * Веднага, когато нещо от кошницата се намали някъде — без да се чака четвъртък.
 * За всяка промоция известието е едно; промоциите на току-що добавен продукт не се съобщават (току-що ги е видял).
 */
export async function notifyNewDeals(basket: BasketItem[], deals: AllDeals): Promise<void> {
  if (!notificationsSupported || !basket.length) return;
  const raw = await AsyncStorage.getItem(SEEN_KEY);
  const seen: SeenDeals = raw ? JSON.parse(raw) : { items: [], sigs: {} };
  const knownItems = new Set(seen.items);
  const now = Date.now();
  const sigs = { ...seen.sigs };
  const fresh: { text: string; saving: number; unknown: boolean }[] = [];
  for (const [id, ds] of deals.now.byItem) {
    const d = ds.find((x) => x.offer.truth?.verdict !== 'fake');
    if (!d) continue;
    const pct = d.offer.truth ? d.offer.truth.real : d.offer.discount;
    // Без обявена стара цена не знаем процента, но офертата е нова — съобщаваме само цената.
    const unknown = d.offer.regular == null && !d.offer.truth && !d.offer.discount;
    if (pct < 10 && !unknown) continue;
    const sig = `${id}|${d.offer.c}|${d.offer.price.toFixed(2)}`;
    if (!(sig in sigs) && knownItems.has(id)) {
      fresh.push({
        text: `${d.stock ? '📦 ' : ''}${d.item.title}: ${eur(d.offer.price)} (${promoLabel(d.offer, true)}) в ${chainLabel(d.offer.c)}`,
        saving: d.saving, unknown,
      });
    }
    sigs[sig] = now;
  }
  // Изчезнала за 3 дни промоция се забравя: ако се върне след месец, пак ще съобщим.
  for (const [k, t] of Object.entries(sigs)) if (now - t > 3 * 86_400_000) delete sigs[k];
  await AsyncStorage.setItem(SEEN_KEY, JSON.stringify({ items: basket.map((b) => b.id), sigs } satisfies SeenDeals));
  if (!fresh.length) return;
  fresh.sort((a, b) => b.saving - a.saving);
  const more = fresh.length > 5 ? `\nи още ${fresh.length - 5}` : '';
  await Notifications.scheduleNotificationAsync({
    content: {
      title: fresh.some((x) => x.unknown)
        ? fresh.length === 1 ? 'Оферта за продукт от кошницата' : `${fresh.length} нови оферти за кошницата`
        : fresh.length === 1 ? 'Намаление от кошницата' : `${fresh.length} нови намаления от кошницата`,
      body: fresh.slice(0, 5).map((x) => x.text).join('\n') + more,
      data: { url: '/deals' },
    },
    trigger: { channelId: CHANNEL },
  });
}

/**
 * „Обнови Ф Клуб“: сутринта, след като брошурата, прочетена от приложението, изтече, и още веднъж след два дни, ако не е
 * обновена. Само за приложенията, които потребителят чете; брошурите от сайтовете се обновяват без него.
 */
export async function remindApps(): Promise<void> {
  if (!notificationsSupported) return;
  await cancelReminders();
  const { apps, offers } = await loadStore();
  const others = await sharedInfo();
  for (const a of ALL_APPS) {
    const info = apps[a.pkg];
    if (!info?.offers) continue; // нищо не е прочетено оттам — няма какво да се обновява
    // Ако друг от кръга го е прочел по-скоро, няма нужда да четем и ние.
    const o = others[a.pkg];
    const due = o && o.at > info.at ? nextUpdate(o.at, o.offers) : nextUpdate(info.at, offers.filter((x) => x.pkg === a.pkg));
    const again = new Date(due.at.getFullYear(), due.at.getMonth(), due.at.getDate() + 2, 18);
    const why = due.ended ? `Офертите изтекоха на ${due.ended.slice(8)}.${due.ended.slice(5, 7)}.` : 'Мина седмица от последното четене.';
    for (const [i, date] of [due.at, again].entries()) {
      if (date.getTime() <= Date.now()) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${REMIND_ID}-${i}-${a.pkg}`,
        content: { title: `Обнови ${a.label}`, body: `${why} Докосни, за да прочета новите.`, data: { url: '/apps' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL },
      });
    }
  }
}

async function cancelReminders() {
  const ids = [REMIND_ID, ...ALL_APPS.flatMap((a) => [0, 1].map((i) => `${REMIND_ID}-${i}-${a.pkg}`))];
  for (const id of ids) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}

/** Следващият четвъртък в 18:00 (днес, ако е четвъртък преди 18:00). */
function nextThursday(now = new Date()): Date {
  const d = new Date(now);
  d.setHours(18, 0, 0, 0);
  const add = (4 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + add);
  if (d <= now) d.setDate(d.getDate() + 7);
  return d;
}

/** Насрочва (или пренасрочва с новите цени) известието за четвъртък. */
export async function scheduleWeekly(msg: Message | null): Promise<void> {
  if (!notificationsSupported) return;
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  if (!msg) return;
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: { title: msg.title, body: msg.body, data: { url: '/deals' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: nextThursday(), channelId: CHANNEL },
  });
}

/** Иска разрешение (веднъж) и пуска фоновата задача. Връща дали известията са разрешени. */
export async function enableNotifications(ask: boolean): Promise<boolean> {
  if (!notificationsSupported) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Промоции от кошницата',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  let { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask && canAskAgain) ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== 'granted') return false;
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(NOTIFY_TASK))) {
      await BackgroundTask.registerTaskAsync(NOTIFY_TASK, { minimumInterval: 6 * 60 }); // минути
    }
  } catch {
    // без фонова задача известието пак идва — с цените от последното отваряне
  }
  return true;
}

export async function disableNotifications(): Promise<void> {
  if (!notificationsSupported) return;
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  await cancelReminders();
  if (await TaskManager.isTaskRegisteredAsync(NOTIFY_TASK).catch(() => false)) {
    await BackgroundTask.unregisterTaskAsync(NOTIFY_TASK).catch(() => {});
  }
}

/** Цялата сметка без екрана (за фона): същото, което прави приложението при отваряне. */
export function analyze(data: DataBundle, basket: BasketItem[], settings: Settings) {
  const enabled = enabledChains(settings);
  const city = data.cities.find((c) => c.code === settings.city);
  const here = new Set<string>(city?.chains ?? []);
  for (const [cid, m] of Object.entries(data.meta.chains ?? {})) if (m.online) here.add(cid);
  const chainsHere = new Set([...here].filter((c) => enabled.has(c)));
  const index = indexCatalog(
    data.catalog.filter((p) => chainsHere.has(p.c)),
    data.brochures.offers.filter((o) => chainsHere.has(o.c)),
    data.images,
    (data.last ?? []).filter((l) => chainsHere.has(l.c)),
  );
  const byKey = new Map(index.map((p) => [`${p.c}|${p.k}`, p]));
  const productsByItem = new Map(basket.map((it) => [it.id, productsForItem(it, byKey, index)]));
  const deals = computeDeals(basket, index, byKey, data.promos, data.brochures.offers, settings, productsByItem, data.stats);
  const regular = new Map(data.prices.map((x) => [`${x.c}|${x.k}`, x.p]));
  const items = basket.map((it) => {
    if (it.size || !it.keywords) return it;
    const s = typicalSize((productsByItem.get(it.id) ?? []).filter((p) => chainsHere.has(p.c)));
    return s ? { ...it, size: s } : it;
  });
  return { deals, now: compareBasket(items, productsByItem, regular, deals.best.now, chainsHere) };
}

/** Кошницата на телефона: без акаунт — основната; с акаунт — запазеното копие. */
async function storedBasket(): Promise<BasketItem[]> {
  const own = JSON.parse((await AsyncStorage.getItem('user:basket')) ?? '[]') as BasketItem[];
  if (own.length) return own;
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => /^user:basket:[^:]+$/.test(k));
  for (const k of keys) {
    const b = JSON.parse((await AsyncStorage.getItem(k)) ?? '[]') as BasketItem[];
    if (b.length) return b;
  }
  return [];
}

// Фоновата задача трябва да е дефинирана при зареждане на модула (импортира се от app/_layout).
if (notificationsSupported) {
  TaskManager.defineTask(NOTIFY_TASK, async () => {
    try {
      const settings = JSON.parse((await AsyncStorage.getItem('user:settings')) ?? 'null') as Settings | null;
      if (!settings || settings.notify === false) return BackgroundTask.BackgroundTaskResult.Success;
      await remindApps().catch(() => {});
      const basket = await storedBasket();
      if (!basket.length) return BackgroundTask.BackgroundTaskResult.Success;
      const data = await loadData(settings.city);
      const { deals, now } = analyze(data, basket, settings);
      await scheduleWeekly(dealsMessage(basket, deals, now));
      if (!data.offline) await notifyNewDeals(basket, deals);
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
    }),
  });
}
