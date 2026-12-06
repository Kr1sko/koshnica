import { router } from 'expo-router';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { Button, C, Card, ChainBadge, Empty, ICONS, ProductImage } from '@/components/ui';
import { cardLabel } from '@/lib/chains';
import { eur } from '@/lib/deals';
import { groupEmoji, GROUPS, type GroupId } from '@/lib/groups';
import { useApp } from '@/lib/store';
import { sizeLabel, unitLabel } from '@/lib/units';
import type { BasketItem } from '@/lib/types';

export default function BasketScreen() {
  const { basket, deals, compare, error, data, itemGroup, inbox, byKey, listLabel } = useApp();

  const byGroup = new Map<GroupId, BasketItem[]>();
  for (const it of basket) {
    const g = itemGroup(it);
    byGroup.set(g, [...(byGroup.get(g) ?? []), it]);
  }
  const sections = GROUPS.filter((g) => byGroup.has(g.id)).map((g) => ({
    key: g.id,
    title: `${g.emoji}  ${g.label}`,
    data: byGroup.get(g.id)!.sort((a, b) => a.title.localeCompare(b.title, 'bg')),
  }));

  return (
    <View style={styles.screen}>
      {error && !data ? <Text style={styles.error}>{error}</Text> : null}
      <SectionList
        sections={sections}
        keyExtractor={(it) => it.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 150 }}
        ListHeaderComponent={
          basket.length || inbox.length ? (
            <View>
              {inbox.length ? (
                <Pressable onPress={() => router.push({ pathname: '/bulk', params: { inbox: '1' } })}>
                  <View style={styles.inbox}>
                    <Text style={styles.inboxTitle}>
                      📷 {inbox.length} {inbox.length === 1 ? 'продукт' : 'продукта'} от снимки
                    </Text>
                    <Text style={styles.inboxText}>Прегледай и добави в кошницата ›</Text>
                  </View>
                </Pressable>
              ) : null}
              {basket.length ? (
                <Text style={styles.count}>
                  {basket.length} {basket.length === 1 ? 'продукт' : 'продукта'} · {deals.now.byItem.size} в промоция
                  тази седмица
                </Text>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <Empty
            title="Кошницата е празна"
            text="Добави нещата, които купуваш всеки месец. Най-бързо е с „Списък“: напиши или издиктувай всичко наведнъж, по едно на ред."
          />
        }
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item }) => {
          // Най-евтиното място тази седмица (промоция или обичайна цена) и дали от понеделник става по-евтино.
          const now = compare.now.items.get(item.id)?.best;
          const next = compare.next.items.get(item.id)?.best;
          // Снимка: своята (от баркода), на избран продукт, или на най-евтиния вариант.
          const img =
            item.img ??
            item.products.map((r) => byKey.get(`${r.c}|${r.k}`)?.img).find(Boolean) ??
            now?.product.img ??
            [...(compare.now.items.get(item.id)?.byChain.values() ?? [])].map((p) => p.product.img).find(Boolean);
          return (
            <Pressable onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}>
              <Card style={{ paddingVertical: 12, flexDirection: 'row', gap: 12 }}>
                <ProductImage uri={img} fallback={groupEmoji(itemGroup(item))} size={52} />
                <View style={{ flex: 1 }}>
                <View style={styles.row}>
                  <Text style={styles.title}>{item.title}</Text>
                  <Text style={styles.qty}>× {item.qty} / мес.</Text>
                </View>
                {listLabel(item) ? <Text style={styles.from}>👪 {listLabel(item)}</Text> : null}
                {item.size ? <Text style={styles.noPromo}>{sizeLabel(item.size)}{item.flex !== false ? ' или подобна' : ''}</Text> : null}
                {now ? (
                  <View style={styles.promoRow}>
                    <ChainBadge chain={now.product.c} small />
                    <Text style={now.promo ? styles.promoText : styles.regularText}>
                      {eur(now.cost)}
                      {item.size && now.unit != null ? ` (${eur(now.unit)}/${unitLabel(item.size.u)})` : ''}
                      {!item.size && now.size && !now.size.loose ? ` · ${sizeLabel(now.size)}` : ''}
                      {now.promo ? ` −${now.promo.discount}%` : ''}
                      {now.promo?.card ? ` с ${cardLabel(now.promo.card)}` : ''}
                    </Text>
                  </View>
                ) : null}
                {next && (!now || next.cost < now.cost - 0.005) ? (
                  <View style={styles.promoRow}>
                    <ChainBadge chain={next.product.c} small />
                    <Text style={styles.nextText}>от понеделник {eur(next.cost)}</Text>
                  </View>
                ) : null}
                {!now && !next ? <Text style={styles.noPromo}>не го намирам в магазините в града</Text> : null}
                </View>
              </Card>
            </Pressable>
          );
        }}
      />
      <View style={styles.fab}>
        <View style={{ flex: 1 }}>
          <Button title="Продукт" icon={ICONS.add} onPress={() => router.push({ pathname: '/item/[id]', params: { id: 'new' } })} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Списък" kind="secondary" icon={ICONS.list} onPress={() => router.push('/bulk')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Баркод" kind="secondary" icon={ICONS.barcode} onPress={() => router.push('/scan')} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  from: { color: C.accent, fontSize: 12, fontWeight: '600' },
  inbox: {
    marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12,
    backgroundColor: '#FFF7E0', borderWidth: 1, borderColor: '#F2D27A',
  },
  inboxTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  inboxText: { color: C.muted, fontSize: 13, marginTop: 2 },
  screen: { flex: 1, backgroundColor: C.bg },
  error: { color: C.danger, padding: 16 },
  count: { color: C.muted, fontSize: 13, marginHorizontal: 20, marginBottom: 4 },
  regularText: { color: C.text, fontSize: 14, fontWeight: '600' },
  section: { fontSize: 15, fontWeight: '800', color: C.text, marginHorizontal: 20, marginTop: 14, marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  title: { fontSize: 16, fontWeight: '700', color: C.text, flexShrink: 1 },
  qty: { fontSize: 12, color: C.muted },
  promoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  promoText: { color: C.promo, fontWeight: '700', flexShrink: 1 },
  nextText: { color: C.accent, fontWeight: '600', flexShrink: 1 },
  noPromo: { marginTop: 6, color: C.muted, fontSize: 13 },
  fab: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', gap: 8 },
});
