import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { cardAdvice as adviseCards, type CardAdvice } from './advice';
import { ALL_CHAINS } from './chains';
import {
  cloud, createInvite, deleteItem, ensureOwnList, humanError, joinList, loadItems, loadLists, loadProfile,
  removeMember, saveProfile, signOut as cloudSignOut, upsertItems, watchItems, type ListInfo, type Session,
} from './cloud';
import { loadData, type DataBundle, type InboxItem } from './data';
import { compareBasket, type BasketCompare } from './compare';
import { computeDeals, enabledChains, productsForItem, typicalSize, type AllDeals, type Week } from './deals';
import { groupFromText, type GroupId } from './groups';
import { dealsMessage, enableNotifications, notificationsSupported, notifyNewDeals, remindApps, scheduleWeekly } from './notify';
import { indexCatalog, type IndexedItem } from './search';
import { refKey, type BasketItem, type Settings } from './types';

const BASKET_KEY = 'user:basket'; // кошницата без акаунт
const SETTINGS_KEY = 'user:settings';
const INBOX_SEEN_KEY = 'user:inboxSeen';
// С акаунт: копие на кошниците на телефона (за без интернет) и промените, които още не са качени.
const cacheKey = (uid: string) => `user:basket:${uid}`;
const pendingKey = (uid: string) => `user:pending:${uid}`;
const migratedKey = (uid: string) => `user:migrated:${uid}`;

const DEFAULT_SETTINGS: Settings = { city: '68134', chains: ALL_CHAINS, cards: [], known: ALL_CHAINS };
// Веригите от първата версия; всички по-нови се включват автоматично при първото пускане след обновяване.
const FIRST_CHAINS = ['lidl', 'kaufland', 'billa', 'fantastico', 'metro', 'ebag'];

type Op = { t: 'up'; item: BasketItem } | { t: 'del'; id: string };

export type Account = {
  /** Акаунтите са настроени (има адрес на сървъра). Иначе всичко е само на телефона. */
  enabled: boolean;
  /** Още проверяваме дали има влязъл потребител. */
  checking: boolean;
  needsLogin: boolean;
  email: string | null;
  uid: string | null;
  /** Кошниците, в които съм член: моята + споделените с мен. */
  lists: ListInfo[];
  myList: string | null;
  syncing: boolean;
  syncError: string | null;
  /** Промени, които още не са качени (без интернет). */
  pending: number;
};

type AppState = {
  ready: boolean;
  loading: boolean;
  error: string | null;
  data: DataBundle | null;
  index: IndexedItem[];
  byKey: Map<string, IndexedItem>;
  basket: BasketItem[];
  settings: Settings;
  deals: AllDeals;
  /** Колко струва кошницата във всеки магазин и къде е най-евтин всеки продукт. */
  compare: Record<Week | 'regular', BasketCompare>;
  /** Веригите в избрания град (+ онлайн), които потребителят следи. */
  chainsHere: Set<string>;
  /** Обичайната цена на всеки продукт в града (ключ refKey). */
  regular: Map<string, number>;
  itemGroup: (item: BasketItem) => GroupId;
  /** Коя карта за лоялност колко спестява (смята се при поискване — тежко е). */
  cardAdvice: () => CardAdvice[];
  refresh: () => Promise<void>;
  saveItem: (item: BasketItem) => void;
  addItems: (items: BasketItem[]) => void;
  removeItem: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Прочетени от снимки, но още не добавени (или отказани) на това устройство. */
  inbox: InboxItem[];
  markInboxSeen: (ids: string[]) => void;
  account: Account;
  sync: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Код за покана към моя кошница (важи 7 дни). */
  inviteCode: (listId: string) => Promise<string>;
  joinWithCode: (code: string) => Promise<void>;
  /** Напускам чужда кошница или махам член от моята. */
  removeFromList: (listId: string, userId: string) => Promise<void>;
  /** Чия е кошницата на продукта — за надписа „от Мария“. null = моя или без акаунт. */
  listLabel: (item: BasketItem) => string | null;
};

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp извън AppProvider');
  return v;
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function applyOps(items: BasketItem[], ops: Op[]): BasketItem[] {
  let out = items;
  for (const op of ops) {
    if (op.t === 'del') out = out.filter((x) => x.id !== op.id);
    else {
      const i = out.findIndex((x) => x.id === op.item.id);
      out = i < 0 ? [...out, op.item] : out.map((x, j) => (j === i ? op.item : x));
    }
  }
  return out;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DataBundle | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [inboxSeen, setInboxSeen] = useState<string[]>([]);

  // ------------------------------------------------------------ акаунт
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(!!cloud);
  const [lists, setLists] = useState<ListInfo[]>([]);
  const [myList, setMyList] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const uid = session?.user.id ?? null;
  const pending = useRef<Op[]>([]);
  const flushing = useRef(false);
  const profileReady = useRef(false);

  useEffect(() => {
    if (!cloud) return;
    cloud.auth.getSession().then(({ data: d }) => {
      setSession(d.session);
      setChecking(false);
    });
    const { data: sub } = cloud.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Зареждане на кошницата и настройките от устройството.
  useEffect(() => {
    (async () => {
      try {
        const [b, s, seen] = await Promise.all([
          AsyncStorage.getItem(BASKET_KEY), AsyncStorage.getItem(SETTINGS_KEY), AsyncStorage.getItem(INBOX_SEEN_KEY),
        ]);
        if (b) setBasket(JSON.parse(b));
        if (seen) setInboxSeen(JSON.parse(seen));
        if (s) {
          const saved = JSON.parse(s) as Settings;
          const known = new Set(saved.known ?? FIRST_CHAINS);
          const added = ALL_CHAINS.filter((c) => !known.has(c));
          setSettings({ ...DEFAULT_SETTINGS, ...saved, chains: [...(saved.chains ?? []), ...added], known: ALL_CHAINS });
        }
      } finally {
        setReady(true);
      }
    })();
  }, []);

  // Копие на телефона: без акаунт — основната кошница; с акаунт — кеш за без интернет.
  useEffect(() => {
    if (!ready) return;
    if (uid) AsyncStorage.setItem(cacheKey(uid), JSON.stringify(basket)).catch(() => {});
    else if (!cloud) AsyncStorage.setItem(BASKET_KEY, JSON.stringify(basket)).catch(() => {});
  }, [basket, ready, uid]);
  useEffect(() => {
    if (ready) AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
  }, [settings, ready]);
  useEffect(() => {
    if (ready) AsyncStorage.setItem(INBOX_SEEN_KEY, JSON.stringify(inboxSeen)).catch(() => {});
  }, [inboxSeen, ready]);

  // Настройките (град, карти, вериги) следват акаунта на всяко устройство.
  useEffect(() => {
    if (!uid || !profileReady.current) return;
    const t = setTimeout(() => saveProfile(uid, { settings }).catch(() => {}), 800);
    return () => clearTimeout(t);
  }, [settings, uid]);

  const savePending = useCallback(async (u: string) => {
    setPendingCount(pending.current.length);
    await AsyncStorage.setItem(pendingKey(u), JSON.stringify(pending.current)).catch(() => {});
  }, []);

  /** Качва чакащите промени една по една; спира при първата грешка (напр. без интернет). */
  const flush = useCallback(async (u: string) => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      while (pending.current.length) {
        const op = pending.current[0];
        if (op.t === 'up') await upsertItems([op.item]);
        else await deleteItem(op.id);
        pending.current = pending.current.slice(1);
        await savePending(u);
      }
      setSyncError(null);
    } catch (e) {
      setSyncError(humanError(e));
    } finally {
      flushing.current = false;
    }
  }, [savePending]);

  const pullItems = useCallback(async (u: string) => {
    await flush(u);
    const items = await loadItems();
    setBasket(applyOps(items, pending.current));
  }, [flush]);

  /** Пълно обновяване от сървъра: кошници, настройки, продукти. */
  const pullAll = useCallback(async (u: string, first: boolean) => {
    setSyncing(true);
    try {
      let ls = await loadLists(u);
      const own = await ensureOwnList(u, ls);
      if (!ls.some((l) => l.id === own)) ls = await loadLists(u);
      setLists(ls);
      setMyList(own);

      if (first) {
        const prof = await loadProfile(u);
        if (prof?.settings?.city) {
          const s = prof.settings;
          const known = new Set(s.known ?? FIRST_CHAINS);
          const added = ALL_CHAINS.filter((c) => !known.has(c));
          setSettings({ ...DEFAULT_SETTINGS, ...s, chains: [...(s.chains ?? []), ...added], known: ALL_CHAINS } as Settings);
        } else {
          await saveProfile(u, { settings });
        }
        profileReady.current = true;

        // Кошницата отпреди акаунта отива в моята кошница — веднъж, на това устройство.
        if (!(await AsyncStorage.getItem(migratedKey(u)))) {
          const local = JSON.parse((await AsyncStorage.getItem(BASKET_KEY)) ?? '[]') as BasketItem[];
          if (local.length) {
            const have = new Set((await loadItems()).map((x) => x.id));
            await upsertItems(local.filter((x) => !have.has(x.id)).map((x) => ({ ...x, list: own })));
          }
          await AsyncStorage.setItem(migratedKey(u), '1');
          await AsyncStorage.removeItem(BASKET_KEY);
        }
      }
      await pullItems(u);
      setSyncError(null);
    } catch (e) {
      setSyncError(humanError(e));
    } finally {
      setSyncing(false);
    }
    // settings нарочно не е в зависимостите: качваме ги само първия път, ако на сървъра няма.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pullItems]);

  // Вход: първо копието от телефона (бързо, и без интернет), после сървърът.
  useEffect(() => {
    if (!ready || !uid) return;
    let alive = true;
    (async () => {
      const [cached, pend] = await Promise.all([
        AsyncStorage.getItem(cacheKey(uid)), AsyncStorage.getItem(pendingKey(uid)),
      ]);
      if (!alive) return;
      pending.current = pend ? JSON.parse(pend) : [];
      setPendingCount(pending.current.length);
      if (cached) setBasket(JSON.parse(cached));
      await pullAll(uid, true);
    })();
    return () => {
      alive = false;
    };
  }, [ready, uid, pullAll]);

  // Някой друг промени споделена кошница — обновяваме. При връщане в приложението — също.
  useEffect(() => {
    if (!uid) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = watchItems(() => {
      clearTimeout(t);
      t = setTimeout(() => pullItems(uid).catch(() => {}), 400);
    });
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active') pullAll(uid, false);
    });
    return () => {
      clearTimeout(t);
      stop();
      sub.remove();
    };
  }, [uid, pullItems, pullAll]);

  const queue = useCallback(
    (ops: Op[]) => {
      if (!uid) return;
      pending.current = [...pending.current, ...ops];
      savePending(uid).then(() => flush(uid));
    },
    [uid, savePending, flush],
  );

  // ------------------------------------------------------------ данни за цените
  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadData(settings.city));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [settings.city]);

  useEffect(() => {
    if (ready) refresh();
  }, [ready, refresh]);

  // Веригите в избрания град (+ онлайн), които потребителят следи. Ключът е низ, за да не се
  // преизчислява всичко при всяка промяна в настройките.
  const chainsKey = useMemo(() => {
    const enabled = enabledChains(settings);
    const city = data?.cities.find((c) => c.code === settings.city);
    const here = new Set<string>(city?.chains ?? []);
    for (const [cid, m] of Object.entries(data?.meta.chains ?? {})) if (m.online) here.add(cid);
    return [...here].filter((c) => enabled.has(c)).sort().join(',');
  }, [data, settings]);
  const chainsHere = useMemo(() => new Set<string>(chainsKey ? chainsKey.split(',') : []), [chainsKey]);
  // Само продуктите на веригите тук: каталогът е 70 000+, а в един град са ~30 000 — двойно по-бързо.
  const index = useMemo(
    () =>
      data
        ? indexCatalog(
            data.catalog.filter((p) => chainsHere.has(p.c)),
            data.brochures.offers.filter((o) => chainsHere.has(o.c)),
            data.images,
            (data.last ?? []).filter((l) => chainsHere.has(l.c)),
          )
        : [],
    [data, chainsHere],
  );
  const byKey = useMemo(() => new Map(index.map((p) => [refKey(p), p])), [index]);
  const productsByItem = useMemo(
    () => new Map(basket.map((it) => [it.id, productsForItem(it, byKey, index)])),
    [basket, byKey, index],
  );
  const deals = useMemo(
    () =>
      computeDeals(
        basket, index, byKey, data?.promos ?? [], data?.brochures.offers ?? [], settings, productsByItem, data?.stats,
      ),
    [basket, index, byKey, data, settings, productsByItem],
  );
  const regular = useMemo(() => new Map((data?.prices ?? []).map((x) => [refKey(x), x.p])), [data]);
  // Продукт без грамаж („кашкавал Лакрима“): сравняваме по най-честата му разфасовка, на кг/л,
  // иначе 200 г пакет винаги би бил „по-евтин“ от 400 г.
  const compareItems = useMemo(
    () =>
      basket.map((it) => {
        if (it.size || !it.keywords) return it;
        const s = typicalSize((productsByItem.get(it.id) ?? []).filter((p) => chainsHere.has(p.c)));
        return s ? { ...it, size: s } : it;
      }),
    [basket, productsByItem, chainsHere],
  );
  const compare = useMemo(() => {
    // Следващата седмица: обичайните цени + брошурите, които вече са излезли (промоциите от КЗП са за днес).
    return {
      now: compareBasket(compareItems, productsByItem, regular, deals.best.now, chainsHere),
      next: compareBasket(compareItems, productsByItem, regular, deals.best.next, chainsHere),
      // Без никакви промоции: колко струва кошницата по обичайните цени в града.
      regular: compareBasket(compareItems, productsByItem, regular, new Map(), chainsHere),
    };
  }, [compareItems, productsByItem, regular, deals, chainsHere]);
  // Известието за четвъртък: разрешение веднъж и пренасрочване с новите цени при всяка промяна.
  const notifyOn = notificationsSupported && settings.notify !== false;
  const [notifyOk, setNotifyOk] = useState(false);
  useEffect(() => {
    if (!ready || !notifyOn) return;
    enableNotifications(true).then(setNotifyOk).catch(() => setNotifyOk(false));
  }, [ready, notifyOn]);
  useEffect(() => {
    if (!notifyOk || !notifyOn || !data) return;
    const t = setTimeout(() => {
      scheduleWeekly(dealsMessage(basket, deals, compare.now)).catch(() => {});
      if (!data.offline) notifyNewDeals(basket, deals).catch(() => {});
      remindApps().catch(() => {});
    }, 3000);
    return () => clearTimeout(t);
  }, [notifyOk, notifyOn, data, basket, deals, compare]);

  const cardAdvice = useCallback(
    () =>
      data
        ? adviseCards({ data, basket, compareItems, index, byKey, productsByItem, regular, chainsHere, settings })
        : [],
    [data, basket, compareItems, index, byKey, productsByItem, regular, chainsHere, settings],
  );
  const itemGroup = useCallback(
    (item: BasketItem): GroupId => {
      if (item.group) return item.group as GroupId;
      for (const r of item.products) {
        const p = byKey.get(refKey(r));
        if (p) return p.grp;
      }
      return groupFromText(item.title, item.keywords);
    },
    [byKey],
  );

  // ------------------------------------------------------------ промени в кошницата
  const withList = useCallback(
    (item: BasketItem): BasketItem => (uid ? { ...item, list: item.list ?? myList ?? undefined } : item),
    [uid, myList],
  );
  const saveItem = useCallback(
    (raw: BasketItem) => {
      const item = withList(raw);
      setBasket((prev) => applyOps(prev, [{ t: 'up', item }]));
      queue([{ t: 'up', item }]);
    },
    [withList, queue],
  );
  const addItems = useCallback(
    (raw: BasketItem[]) => {
      const items = raw.map(withList);
      setBasket((prev) => [...prev, ...items]);
      queue(items.map((item) => ({ t: 'up' as const, item })));
    },
    [withList, queue],
  );
  const removeItem = useCallback(
    (id: string) => {
      setBasket((prev) => prev.filter((x) => x.id !== id));
      queue([{ t: 'del', id }]);
    },
    [queue],
  );
  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const inbox = useMemo(() => {
    const seen = new Set(inboxSeen);
    return (data?.inbox ?? []).filter((x) => !seen.has(x.id));
  }, [data, inboxSeen]);
  const markInboxSeen = useCallback(
    (ids: string[]) => setInboxSeen((prev) => [...new Set([...prev, ...ids])].slice(-500)),
    [],
  );

  // ------------------------------------------------------------ акаунт: действия
  const sync = useCallback(async () => {
    if (uid) await pullAll(uid, false);
  }, [uid, pullAll]);

  const signOut = useCallback(async () => {
    const u = uid;
    await cloudSignOut();
    profileReady.current = false;
    pending.current = [];
    setPendingCount(0);
    setLists([]);
    setMyList(null);
    setBasket([]);
    // На споделен телефон следващият не бива да вижда чуждата кошница.
    if (u) await AsyncStorage.multiRemove([cacheKey(u), pendingKey(u)]).catch(() => {});
  }, [uid]);

  const inviteCode = useCallback((listId: string) => createInvite(listId), []);
  const joinWithCode = useCallback(
    async (code: string) => {
      await joinList(code);
      if (uid) await pullAll(uid, false);
    },
    [uid, pullAll],
  );
  const removeFromList = useCallback(
    async (listId: string, userId: string) => {
      await removeMember(listId, userId);
      if (uid) await pullAll(uid, false);
    },
    [uid, pullAll],
  );
  const listLabel = useCallback(
    (item: BasketItem) => {
      if (!uid || !item.list || item.list === myList) return null;
      const l = lists.find((x) => x.id === item.list);
      return l ? `от ${l.ownerName || 'споделена'}` : null;
    },
    [uid, myList, lists],
  );

  const account: Account = {
    enabled: !!cloud,
    checking,
    needsLogin: !!cloud && !checking && !session,
    email: session?.user.email ?? null,
    uid,
    lists,
    myList,
    syncing,
    syncError,
    pending: pendingCount,
  };

  const value: AppState = {
    ready, loading, error, data, index, byKey, basket, settings, deals, compare, chainsHere, regular, itemGroup, cardAdvice,
    refresh, saveItem, addItems, removeItem, updateSettings, inbox, markInboxSeen,
    account, sync, signOut, inviteCode, joinWithCode, removeFromList, listLabel,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
