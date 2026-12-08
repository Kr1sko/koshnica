import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, C, ChainBadge, Icon, ICONS, ProductImage, StaleNote, staleStyle, TruthNote } from '@/components/ui';
import { chainLabel } from '@/lib/chains';
import { compareBasket, type PricePoint } from '@/lib/compare';
import { eur, productsForItem, promoLabel, typicalSize } from '@/lib/deals';
import { groupEmoji, GROUPS } from '@/lib/groups';
import { stockUp } from '@/lib/history';
import { matches, search, tokens, type IndexedItem } from '@/lib/search';
import { newId, useApp } from '@/lib/store';
import { refKey, type BasketItem, type ProductRef } from '@/lib/types';
import { parseSize, sizeFits, sizeLabel, stripSize, unitLabel, unitPrice, type Size } from '@/lib/units';

export default function ItemScreen() {
  const { id, q, ean, img, pick, unknown } = useLocalSearchParams<{
    id: string; q?: string; ean?: string; img?: string; pick?: string; unknown?: string;
  }>();
  const { basket, index, byKey, data, settings, deals, itemGroup, saveItem, removeItem, regular, chainsHere, account } = useApp();
  const existing = basket.find((b) => b.id === id);
  const isNew = !existing;

  const [title, setTitle] = useState(existing?.title ?? q ?? '');
  const [qty, setQty] = useState(existing?.qty ?? 1);
  // „Лакрима 500г“ -> търсим „Лакрима“, разфасовка 500 г.
  const [query, setQuery] = useState(stripSize(existing?.title ?? q ?? ''));
  const [sizeText, setSizeText] = useState(() => {
    if (existing) return existing.size ? sizeLabel(existing.size) : '';
    const s = parseSize(q);
    return s && !s.loose ? sizeLabel(s) : '';
  });
  // Пипнал ли е потребителят разфасовката. Ако не — взимаме я от името или от най-честата в магазините.
  const [sizeTouched, setSizeTouched] = useState(Boolean(existing?.size));
  const [queryTouched, setQueryTouched] = useState(Boolean(existing));
  const [flex, setFlex] = useState(existing?.flex !== false);
  const typed = useMemo(() => {
    const s = parseSize(sizeText);
    return s && !s.loose ? s : undefined;
  }, [sizeText]);
  const [group, setGroup] = useState<string>(existing?.group ?? '');
  // В коя кошница: моята или споделена с мен (когато имам повече от една).
  const [list, setList] = useState<string | undefined>(existing?.list ?? account.myList ?? undefined);
  const [selected, setSelected] = useState<Map<string, ProductRef>>(() => {
    const refs = existing?.products ?? [];
    // От баркода: продуктът във веригата, който има точно този баркод.
    if (!existing && pick) {
      const [c, k] = pick.split('|');
      return new Map([[pick, { c, k }]]);
    }
    return new Map(refs.map((r) => [refKey(r), r]));
  });
  // По подразбиране: всички продукти с тези думи във всички магазини. Конкретни продукти — по избор.
  const [autoTrack, setAutoTrack] = useState(existing ? Boolean(existing.keywords) : !pick);
  const [keywords, setKeywords] = useState(existing?.keywords ?? '');
  const [picking, setPicking] = useState(Boolean(pick) || (existing ? !existing.keywords : false));
  const kwText = keywords || stripSize(title);

  // Без грамаж: най-честата разфасовка сред намерените (сравнение на кг/л, с подобните).
  const typical = useMemo<Size | undefined>(() => {
    if (sizeTouched || typed) return undefined;
    const base: BasketItem = {
      id: 'typ', title, qty: 1, products: [...selected.values()], keywords: autoTrack ? kwText : '',
      group: group || undefined, createdAt: 0,
    };
    return typicalSize(productsForItem(base, byKey, index).filter((p) => chainsHere.has(p.c)));
  }, [sizeTouched, typed, title, selected, autoTrack, kwText, group, byKey, index, chainsHere]);
  const size = typed ?? typical;

  const promoByKey = deals.best.now;
  const draft: BasketItem = {
    id: existing?.id ?? 'draft', title, qty, products: [...selected.values()],
    keywords: autoTrack ? kwText : '', group: group || undefined, size, flex, createdAt: 0,
  };
  const autoGroup = itemGroup({ ...draft, group: undefined });

  // Къде е най-евтино тази седмица — смята се за черновата, докато я редактираш.
  const where = useMemo(() => {
    if (!draft.products.length && !draft.keywords.trim()) return [] as PricePoint[];
    const products = new Map([[draft.id, productsForItem(draft, byKey, index)]]);
    const cmp = compareBasket([draft], products, regular, deals.best.now, chainsHere);
    return [...(cmp.items.get(draft.id)?.byChain.values() ?? [])].sort(
      (a, b) => Number(!!a.stale) - Number(!!b.stale) || Number(a.approx) - Number(b.approx) || a.cost - b.cost,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.products.length, selected, draft.keywords, size?.q, size?.u, flex, qty, byKey, index, regular, deals, chainsHere]);

  const results = useMemo(() => search(index, query, settings.chains), [index, query, settings.chains]);
  const selectedItems = [...selected.keys()].map((k) => byKey.get(k)).filter(Boolean) as IndexedItem[];
  const kwCount = useMemo(() => {
    const kw = tokens(kwText);
    return autoTrack && kw.length ? index.filter((p) => settings.chains.includes(p.c) && matches(p, kw)).length : 0;
  }, [autoTrack, kwText, index, settings.chains]);

  const toggle = (p: IndexedItem) => {
    setSelected((prev) => {
      const next = new Map(prev);
      const k = refKey(p);
      if (next.has(k)) next.delete(k);
      else next.set(k, { c: p.c, k: p.k });
      return next;
    });
    // Отметнеш ли конкретен продукт — гледам само отметнатите (превключвателят по-долу връща „всички“).
    if (autoTrack && !selected.has(refKey(p))) setAutoTrack(false);
    if (!title.trim()) setTitle(query.trim());
  };

  const onTitle = (t: string) => {
    setTitle(t);
    if (!queryTouched) setQuery(stripSize(t));
    if (!sizeTouched) {
      const s = parseSize(t);
      setSizeText(s && !s.loose ? sizeLabel(s) : '');
    }
  };

  const canSave = title.trim().length > 0 && (selected.size > 0 || (autoTrack && kwCount > 0));

  const save = () => {
    const item: BasketItem = {
      id: existing?.id ?? newId(),
      title: title.trim(),
      qty,
      products: [...selected.values()],
      keywords: autoTrack ? stripSize(kwText).trim() : '',
      group: group || undefined,
      size,
      flex,
      ean: existing?.ean ?? (ean || undefined),
      img: existing?.img ?? (img || undefined),
      list,
      createdAt: existing?.createdAt ?? Date.now(),
    };
    saveItem(item);
    router.back();
  };

  const remove = () => {
    const doIt = () => {
      if (existing) removeItem(existing.id);
      router.back();
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Да махна ли „${title}“ от кошницата?`)) doIt();
    } else {
      Alert.alert('Премахване', `Да махна ли „${title}“ от кошницата?`, [
        { text: 'Отказ', style: 'cancel' },
        { text: 'Махни', style: 'destructive', onPress: doIt },
      ]);
    }
  };

  const renderProduct = (p: IndexedItem) => {
    const on = selected.has(refKey(p));
    const promo = promoByKey.get(refKey(p));
    const fits = !size || !p.size || sizeFits(size, p.size, flex);
    const per = p.size && !p.size.loose ? unitPrice(promo?.price ?? p.p, p.size) : null;
    return (
      <Pressable key={refKey(p)} onPress={() => toggle(p)} style={({ pressed }) => [styles.prod, pressed && { opacity: 0.6 }]}>
        <Icon name={on ? ICONS.checked : ICONS.unchecked} color={on ? C.accent : C.muted} size={24} />
        <ProductImage uri={p.img} fallback={groupEmoji(p.grp)} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[styles.prodName, !fits && { color: C.muted }]}>{p.n}</Text>
          <View style={styles.prodMeta}>
            <ChainBadge chain={p.c} small />
            {p.src === 'last' && p.last ? (
              <Text style={[styles.price, staleStyle]}>
                последно {eur(p.last.price)}{p.last.kind === 'promo' ? ' (промо)' : ''}
              </Text>
            ) : (
              <Text style={styles.price}>~{eur(p.p)}</Text>
            )}
            {per != null ? <Text style={styles.price}>{eur(per)}/{unitLabel(p.size!.u)}</Text> : null}
            {!fits ? <Text style={styles.price}>друга разфасовка</Text> : null}
            {promo ? (
              <Text style={styles.promo}>
                сега {eur(promo.price)} ({promoLabel(promo)}){promo.card ? ' с карта' : ''}
              </Text>
            ) : null}
            {p.src === 'brochure' ? <Text style={styles.price}>от брошура</Text> : null}
            {p.src === 'last' ? <Text style={styles.price}>бил в брошура, сега без обявена цена</Text> : null}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: isNew ? 'Нов продукт' : title || 'Продукт' }} />
      <ScrollView style={styles.screen} contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        {unknown && ean ? (
          <Text style={[styles.hint, { marginTop: 0 }]}>
            Баркод {ean} го няма в общата база. Напиши името (напр. „краве сирене Лакрима 500г“) — баркодът се запомня
            и следващия път продуктът се отваря направо.
          </Text>
        ) : null}
        <Text style={styles.label}>Какво купуваш</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={onTitle}
          placeholder="напр. кашкавал Лакрима, прясно мляко 1 л"
          placeholderTextColor={C.muted}
          autoFocus={isNew && !pick && !q}
        />
        <Text style={styles.hint}>
          {autoTrack
            ? kwText.trim()
              ? kwCount
                ? `Гледам всички ${kwCount} продукта с „${kwText.trim()}“ във всички магазини и избирам най-евтиния.`
                : `Не намирам продукти с „${kwText.trim()}“. Опитай с по-малко думи.`
              : 'Напиши какво купуваш. Не е нужно да избираш магазин или точен продукт.'
            : `Гледам само избраните продукти (${selected.size}).`}
        </Text>

        {where.length > 0 && (
          <>
            <Text style={styles.section}>Къде е най-евтино тази седмица</Text>
            <View style={styles.list}>
              {where.map((pt, i) => (
                <View key={pt.product.c} style={[styles.where, i === 0 && { backgroundColor: C.accentSoft }]}>
                  <ProductImage uri={pt.product.img} fallback={groupEmoji(pt.product.grp)} size={40} />
                  <ChainBadge chain={pt.product.c} small />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.whereName} numberOfLines={2}>
                      {pt.product.n}
                    </Text>
                    <Text style={styles.price}>
                      {eur(pt.price)}
                      {pt.unit != null && pt.size && !pt.size.loose ? ` · ${eur(pt.unit)}/${unitLabel(pt.size.u)}` : ''}
                      {pt.promo ? ` · ${pt.promo.discount || pt.promo.truth ? `промоция ${promoLabel(pt.promo)}` : 'в брошурата'}${pt.promo.card ? ' с карта' : ''}` : ''}
                      {pt.approx ? ' · грамажът не е посочен, сметнат като търсения' : ''}
                    </Text>
                    <StaleNote stale={pt.stale} />
                    {pt.promo ? (
                      <TruthNote
                        truth={pt.promo.truth}
                        stock={stockUp(pt.price, pt.product.grp, data?.stats[refKey(pt.product)])}
                      />
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.whereCost, pt.promo && { color: C.promo }, pt.stale && staleStyle]}>{eur(pt.cost)}</Text>
                    <Text style={styles.price}>{size ? `за ${sizeLabel({ ...size, q: size.q * qty })}` : `× ${qty}`}</Text>
                  </View>
                </View>
              ))}
            </View>
            <Text style={styles.hint}>
              {where.length > 1
                ? `В ${chainLabel(where[0].product.c)} е с ${eur(where[where.length - 1].cost - where[0].cost)} по-евтино от най-скъпия магазин.`
                : 'Само в един магазин в града.'}
            </Text>
          </>
        )}

        <Text style={styles.label}>Колко пъти на месец го купуваш</Text>
        <View style={styles.stepper}>
          <Pressable style={styles.stepBtn} onPress={() => setQty((q) => Math.max(1, q - 1))}>
            <Icon name={ICONS.remove} color={C.accent} />
          </Pressable>
          <Text style={styles.qty}>{qty}</Text>
          <Pressable style={styles.stepBtn} onPress={() => setQty((q) => Math.min(99, q + 1))}>
            <Icon name={ICONS.add} color={C.accent} />
          </Pressable>
        </View>

        <Text style={styles.label}>Разфасовка</Text>
        <TextInput
          style={styles.input}
          value={sizeText}
          onChangeText={(t) => {
            setSizeText(t);
            setSizeTouched(true);
          }}
          placeholder={typical ? `обичайно ${sizeLabel(typical)}` : 'напр. 500 г, 1 л, 10 бр.'}
          placeholderTextColor={C.muted}
          autoCorrect={false}
        />
        {sizeText.trim() && !typed ? (
          <Text style={[styles.hint, { color: C.danger }]}>Не разбирам разфасовката. Пример: 500 г, 1,5 л.</Text>
        ) : size ? (
          <View style={styles.auto}>
            <View style={{ flex: 1 }}>
              <Text style={styles.autoTitle}>{typed ? 'И подобни разфасовки' : `Сравнявам с ${sizeLabel(size)} и подобни`}</Text>
              <Text style={styles.hint}>
                {flex
                  ? `На цена за ${unitLabel(size.u)}: от ${sizeLabel({ ...size, q: size.q / 2 })} до ${sizeLabel({ ...size, q: size.q * 2.5 })}`
                  : `Само около ${sizeLabel(size)}`}
                {typed ? '' : '. Най-честата в магазините — напиши друга, ако купуваш друга.'}
              </Text>
            </View>
            <Switch value={flex} onValueChange={setFlex} trackColor={{ true: C.accent, false: C.line }} />
          </View>
        ) : null}

        {account.lists.length > 1 ? (
          <>
            <Text style={styles.label}>В коя кошница</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {account.lists.map((l) => {
                const on = list === l.id;
                return (
                  <Pressable key={l.id} onPress={() => setList(l.id)} style={[styles.chip, on && styles.chipOn]}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>
                      {l.mine ? '🧺 Моята' : `👪 на ${l.ownerName}`}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}

        <Text style={styles.label}>Раздел</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {GROUPS.map((g) => {
            const on = (group || autoGroup) === g.id;
            return (
              <Pressable key={g.id} onPress={() => setGroup(g.id)} style={[styles.chip, on && styles.chipOn]}>
                <Text style={[styles.chipText, on && styles.chipTextOn]}>
                  {g.emoji} {g.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Pressable onPress={() => setPicking((v) => !v)} style={({ pressed }) => [styles.pickHead, pressed && { opacity: 0.7 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.autoTitle}>Само определена марка или вкус</Text>
            <Text style={styles.hint}>По избор. Отметни продуктите, ако искаш само тях.</Text>
          </View>
          <Text style={styles.pickArrow}>{picking ? '▾' : '›'}</Text>
        </Pressable>

        {picking && (
          <>
            <View style={styles.auto}>
              <View style={{ flex: 1 }}>
                <Text style={styles.autoTitle}>Всички с тези думи</Text>
                <Text style={styles.hint}>
                  {autoTrack
                    ? `Включено: ${kwCount} продукта с „${kwText.trim()}“, вкл. нови`
                    : 'Изключено: гледам само отметнатите'}
                </Text>
              </View>
              <Switch value={autoTrack} onValueChange={setAutoTrack} trackColor={{ true: C.accent, false: C.line }} />
            </View>
            {autoTrack && (
              <TextInput
                style={styles.input}
                value={keywords}
                onChangeText={setKeywords}
                placeholder={`думи в името (сега: ${stripSize(title) || '—'})`}
                placeholderTextColor={C.muted}
              />
            )}

            {selectedItems.length > 0 && (
              <>
                <Text style={styles.section}>Избрани ({selectedItems.length})</Text>
                <View style={styles.list}>{selectedItems.map(renderProduct)}</View>
              </>
            )}

            <Text style={styles.section}>Търси в магазините</Text>
            <View style={styles.searchBox}>
              <Icon name={ICONS.search} color={C.muted} size={20} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={(t) => {
                  setQuery(t);
                  setQueryTouched(true);
                }}
                placeholder="мляко, кафе lavazza, олио 1л…"
                placeholderTextColor={C.muted}
                autoCorrect={false}
              />
              {query ? (
                <Pressable onPress={() => setQuery('')}>
                  <Icon name={ICONS.close} color={C.muted} size={18} />
                </Pressable>
              ) : null}
            </View>

            {!data ? (
              <Text style={styles.hint}>Зареждам продуктите…</Text>
            ) : query.trim() && results.length === 0 ? (
              <Text style={styles.hint}>Няма намерени продукти. Опитай с по-кратка дума.</Text>
            ) : (
              <View style={styles.list}>{results.filter((p) => !selected.has(refKey(p))).map(renderProduct)}</View>
            )}
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {!isNew && (
          <View style={{ flex: 1 }}>
            <Button title="Махни" kind="danger" icon={ICONS.trash} onPress={remove} />
          </View>
        )}
        <View style={{ flex: 2 }}>
          <Button title={isNew ? 'Добави в кошницата' : 'Запази'} onPress={save} disabled={!canSave} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  label: { fontSize: 13, color: C.muted, marginBottom: 6, marginTop: 12, fontWeight: '600' },
  section: { fontSize: 15, color: C.text, marginTop: 22, marginBottom: 8, fontWeight: '800' },
  input: {
    backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.text,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stepBtn: { backgroundColor: C.accentSoft, borderRadius: 10, padding: 8 },
  qty: { fontSize: 20, fontWeight: '800', minWidth: 28, textAlign: 'center', color: C.text },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: 10,
    borderWidth: 1, borderColor: C.line, paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 16, color: C.text },
  hint: { fontSize: 13, color: C.muted, marginTop: 6, lineHeight: 18 },
  auto: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, marginBottom: 8, padding: 12,
    backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
  },
  autoTitle: { fontWeight: '700', color: C.text },
  where: {
    flexDirection: 'row', gap: 10, padding: 10, alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  whereName: { fontSize: 14, color: C.text },
  whereCost: { fontSize: 16, fontWeight: '800', color: C.text },
  list: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, marginTop: 8 },
  prod: {
    flexDirection: 'row', gap: 10, padding: 12, alignItems: 'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  prodName: { fontSize: 15, color: C.text },
  prodMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  price: { fontSize: 13, color: C.muted },
  promo: { fontSize: 13, color: C.promo, fontWeight: '700' },
  chip: {
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: C.card,
    borderWidth: 1, borderColor: C.line,
  },
  chipOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  chipText: { color: C.muted, fontSize: 13 },
  chipTextOn: { color: C.accent, fontWeight: '700' },
  pickHead: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 22, padding: 12,
    backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
  },
  pickArrow: { fontSize: 22, color: C.accent, fontWeight: '800' },
  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, padding: 16,
    backgroundColor: C.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line,
  },
});
