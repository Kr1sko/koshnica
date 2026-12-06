import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { ALL_CHAINS } from './chains';
import { loadData, type DataBundle, type InboxItem } from './data';
import { compareBasket, type BasketCompare } from './compare';
import { computeDeals, enabledChains, productsForItem, type AllDeals, type Week } from './deals';
import { groupFromText, type GroupId } from './groups';
import { indexCatalog, type IndexedItem } from './search';
import { refKey, type BasketItem, type Settings } from './types';

const BASKET_KEY = 'user:basket';
const SETTINGS_KEY = 'user:settings';
const INBOX_SEEN_KEY = 'user:inboxSeen';
const DEFAULT_SETTINGS: Settings = { city: '68134', chains: ALL_CHAINS, cards: [], known: ALL_CHAINS };
// Веригите от първата версия; всички по-нови се включват автоматично при първото пускане след обновяване.
const FIRST_CHAINS = ['lidl', 'kaufland', 'billa', 'fantastico', 'metro', 'ebag'];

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
  refresh: () => Promise<void>;
  saveItem: (item: BasketItem) => void;
  addItems: (items: BasketItem[]) => void;
  removeItem: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Прочетени от снимки, но още не добавени (или отказани) на това устройство. */
  inbox: InboxItem[];
  markInboxSeen: (ids: string[]) => void;
};

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp извън AppProvider');
  return v;
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DataBundle | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [inboxSeen, setInboxSeen] = useState<string[]>([]);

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

  useEffect(() => {
    if (ready) AsyncStorage.setItem(BASKET_KEY, JSON.stringify(basket)).catch(() => {});
  }, [basket, ready]);
  useEffect(() => {
    if (ready) AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
  }, [settings, ready]);
  useEffect(() => {
    if (ready) AsyncStorage.setItem(INBOX_SEEN_KEY, JSON.stringify(inboxSeen)).catch(() => {});
  }, [inboxSeen, ready]);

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

  const index = useMemo(() => (data ? indexCatalog(data.catalog, data.brochures.offers, data.images) : []), [data]);
  const byKey = useMemo(() => new Map(index.map((p) => [refKey(p), p])), [index]);
  const productsByItem = useMemo(
    () => new Map(basket.map((it) => [it.id, productsForItem(it, byKey, index)])),
    [basket, byKey, index],
  );
  const deals = useMemo(
    () => computeDeals(basket, index, byKey, data?.promos ?? [], data?.brochures.offers ?? [], settings, productsByItem),
    [basket, index, byKey, data, settings, productsByItem],
  );
  const regular = useMemo(() => new Map((data?.prices ?? []).map((x) => [refKey(x), x.p])), [data]);
  const chainsHere = useMemo(() => {
    const enabled = enabledChains(settings);
    const city = data?.cities.find((c) => c.code === settings.city);
    const here = new Set<string>(city?.chains ?? []);
    for (const [cid, m] of Object.entries(data?.meta.chains ?? {})) if (m.online) here.add(cid);
    return new Set([...here].filter((c) => enabled.has(c)));
  }, [data, settings]);
  const compare = useMemo(() => {
    // Следващата седмица: обичайните цени + брошурите, които вече са излезли (промоциите от КЗП са за днес).
    return {
      now: compareBasket(basket, productsByItem, regular, deals.best.now, chainsHere),
      next: compareBasket(basket, productsByItem, regular, deals.best.next, chainsHere),
      // Без никакви промоции: колко струва кошницата по обичайните цени в града.
      regular: compareBasket(basket, productsByItem, regular, new Map(), chainsHere),
    };
  }, [basket, productsByItem, regular, deals, chainsHere]);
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

  const saveItem = useCallback((item: BasketItem) => {
    setBasket((prev) => {
      const i = prev.findIndex((x) => x.id === item.id);
      if (i < 0) return [...prev, item];
      const next = prev.slice();
      next[i] = item;
      return next;
    });
  }, []);
  const addItems = useCallback((items: BasketItem[]) => setBasket((prev) => [...prev, ...items]), []);
  const removeItem = useCallback((id: string) => setBasket((prev) => prev.filter((x) => x.id !== id)), []);
  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const inbox = useMemo(() => {
    const seen = new Set(inboxSeen);
    return (data?.inbox ?? []).filter((x) => !seen.has(x.id));
  }, [data, inboxSeen]);
  const markInboxSeen = useCallback(
    (ids: string[]) => setInboxSeen((prev) => [...new Set([...prev, ...ids])].slice(-500)),
    [],
  );

  const value: AppState = {
    ready, loading, error, data, index, byKey, basket, settings, deals, compare, chainsHere, regular, itemGroup,
    refresh, saveItem, addItems, removeItem, updateSettings, inbox, markInboxSeen,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
