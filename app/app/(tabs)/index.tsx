import { router } from 'expo-router';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { C, Card, ChainBadge, DiscountPill, Empty, Icon, ICONS, ProductImage, staleStyle } from '@/components/ui';
import { cardLabel, chainLabel } from '@/lib/chains';
import { eur } from '@/lib/deals';
import { groupEmoji, GROUPS, type GroupId } from '@/lib/groups';
import { stockUp } from '@/lib/history';
import { useApp } from '@/lib/store';
import { sizeLabel, unitLabel } from '@/lib/units';
import { refKey, type BasketItem } from '@/lib/types';

function Action({ title, icon, onPress }: { title: string; icon: { ios: string; android: string }; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}>
      <Icon name={icon} color={C.accent} size={22} />
      <Text style={styles.actionText}>{title}</Text>
    </Pressable>
  );
}

/** Най-горе: къде е най-евтина цялата кошница тази седмица + бързо добавяне. */
function Hero() {
  const { basket, compare, deals } = useApp();
  const best = compare.now.stores[0];
  const usual = best ? compare.regular.stores.find((s) => s.chain === best.chain)?.full : undefined;
  const saved = best && usual != null ? usual - best.full : 0;
  return (
    <View style={styles.hero}>
      {basket.length && best ? (
        <Pressable onPress={() => router.push('/stores')}>
          <Text style={styles.heroLabel}>Тази седмица кошницата е най-евтина в</Text>
          <View style={styles.heroRow}>
            <ChainBadge chain={best.chain} />
            <Text style={styles.heroPrice}>{best.stale || best.approx ? "≈ " : ""}{eur(best.full)}</Text>
          </View>
          <Text style={styles.heroSub}>
            {saved > 0.005 ? `спестяваш ${eur(saved)} от промоции · ` : ''}
            {basket.length} {basket.length === 1 ? 'продукт' : 'продукта'}, {deals.now.byItem.size} в промоция ›
          </Text>
        </Pressable>
      ) : (
        <>
          <Text style={styles.heroTitle}>Здравей! 👋</Text>
          <Text style={styles.heroSub}>Добави нещата, които купуваш всеки месец, и ще ти кажа къде е най-евтино.</Text>
        </>
      )}
      <View style={styles.actions}>
        <Action title="Продукт" icon={ICONS.add} onPress={() => router.push({ pathname: '/item/[id]', params: { id: 'new' } })} />
        <Action title="Списък" icon={ICONS.list} onPress={() => router.push('/bulk')} />
        <Action title="Баркод" icon={ICONS.barcode} onPress={() => router.push('/scan')} />
      </View>
    </View>
  );
}

export default function BasketScreen() {
  const { basket, compare, error, data, itemGroup, inbox, byKey, listLabel } = useApp();

  const byGroup = new Map<GroupId, BasketItem[]>();
  for (const it of basket) {
    const g = itemGroup(it);
    byGroup.set(g, [...(byGroup.get(g) ?? []), it]);
  }
  const sections = GROUPS.filter((g) => byGroup.has(g.id)).map((g) => ({
    key: g.id,
    emoji: g.emoji,
    title: g.label,
    data: byGroup.get(g.id)!.sort((a, b) => a.title.localeCompare(b.title, 'bg')),
  }));

  return (
    <View style={styles.screen}>
      <SectionList
        sections={sections}
        keyExtractor={(it) => it.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={
          <View>
            <Hero />
            {error && !data ? <Text style={styles.error}>{error}</Text> : null}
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
          </View>
        }
        ListEmptyComponent={
          <Empty
            title="Кошницата е празна"
            text="Най-бързо е със „Списък“: напиши или издиктувай всичко наведнъж, по едно на ред. Или сканирай баркода у дома."
          />
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.section}>
            <View style={styles.sectionIcon}>
              <Text style={{ fontSize: 15 }}>{section.emoji}</Text>
            </View>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionCount}>{section.data.length}</Text>
          </View>
        )}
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
          const from = listLabel(item);
          const detail = now
            ? [
                item.size && now.unit != null ? `${eur(now.unit)}/${unitLabel(item.size.u)}` : '',
                !item.size && now.size && !now.size.loose ? sizeLabel(now.size) : '',
                now.promo?.card ? `с ${cardLabel(now.promo.card)}` : '',
                now.stale ? 'последна цена, непотвърдена' : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : '';
          return (
            <Pressable onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}>
              {({ pressed }) => (
                <Card style={pressed ? { ...styles.row, opacity: 0.85 } : styles.row}>
                  <ProductImage uri={img} fallback={groupEmoji(itemGroup(item))} size={64} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={styles.title} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <Text style={styles.meta}>
                      {item.size ? `${sizeLabel(item.size)}${item.flex !== false ? ' или подобна' : ''} · ` : ''}
                      {item.qty}× на месец
                    </Text>
                    {from ? <Text style={styles.from}>👪 {from}</Text> : null}
                    {now ? (
                      <View style={styles.chainRow}>
                        <ChainBadge chain={now.product.c} small />
                        {detail ? (
                          <Text style={styles.meta} numberOfLines={1}>
                            {detail}
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <Text style={styles.meta}>{next ? '' : 'не го намирам в магазините в града'}</Text>
                    )}
                    {now?.promo?.truth?.verdict === 'fake' ? (
                      <Text style={styles.fake}>⚠ промоцията не е истинска — обикновено е толкова</Text>
                    ) : now?.promo && stockUp(now.price, now.product.grp, data?.stats[refKey(now.product)]) ? (
                      <Text style={styles.stock}>📦 най-ниска цена от 3 месеца — зареди се</Text>
                    ) : null}
                    {next && (!now || next.cost < now.cost - 0.005) ? (
                      <Text style={styles.next}>
                        от понеделник {eur(next.cost)}
                        {next.product.c !== now?.product.c ? ` в ${chainLabel(next.product.c)}` : ''}
                      </Text>
                    ) : null}
                  </View>
                  {now ? (
                    <View style={styles.priceCol}>
                      <Text style={[styles.price, now.promo && { color: C.promo }, now.stale && staleStyle]}>
                        {now.stale ? '≈ ' : ''}
                        {eur(now.cost)}
                      </Text>
                      {now.promo && now.promo.truth?.verdict !== 'fake' ? (
                        <DiscountPill pct={now.promo.truth ? now.promo.truth.real : now.promo.discount} />
                      ) : null}
                    </View>
                  ) : null}
                </Card>
              )}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fake: { color: C.danger, fontSize: 12, fontWeight: '600' },
  stock: { color: C.accentDark, fontSize: 12, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: C.bg },
  hero: {
    backgroundColor: C.accent, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18,
    borderBottomLeftRadius: 24, borderBottomRightRadius: 24, marginBottom: 6, gap: 6,
  },
  heroTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  heroLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  heroPrice: { color: '#fff', fontSize: 32, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  action: {
    flex: 1, backgroundColor: '#fff', borderRadius: 14, paddingVertical: 10, alignItems: 'center', gap: 4,
  },
  actionText: { color: C.accent, fontWeight: '800', fontSize: 13 },
  inbox: {
    marginHorizontal: 16, marginTop: 8, padding: 12, borderRadius: 14,
    backgroundColor: '#FFF7E0', borderWidth: 1, borderColor: '#F2D27A',
  },
  inboxTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  inboxText: { color: C.muted, fontSize: 13, marginTop: 2 },
  error: { color: C.danger, padding: 16 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 14, marginBottom: 8 },
  sectionIcon: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: C.text, flex: 1 },
  sectionCount: { color: C.muted, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12 },
  title: { fontSize: 15, fontWeight: '700', color: C.text },
  meta: { fontSize: 12, color: C.muted, flexShrink: 1 },
  from: { color: C.accent, fontSize: 12, fontWeight: '600' },
  chainRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  next: { color: C.accent, fontSize: 12, fontWeight: '700' },
  priceCol: { alignItems: 'flex-end', gap: 4, minWidth: 64 },
  price: { fontSize: 18, fontWeight: '900', color: C.text },
});
