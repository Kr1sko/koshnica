import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { C, Card, ChainBadge, Empty, ProductImage, TruthNote } from '@/components/ui';
import { groupEmoji } from '@/lib/groups';
import { cardLabel, CHAIN_NOTE } from '@/lib/chains';
import { bestTotal, eur, promoLabel, weekRanges, type Deal, type Week } from '@/lib/deals';
import { useApp } from '@/lib/store';

type Mode = 'store' | 'item';

const fmt = (iso: string) => {
  const [, m, d] = iso.split('-');
  return `${d}.${m}`;
};

function whereText(d: Deal) {
  const o = d.offer;
  if (o.c === 'ebag') return 'онлайн';
  if (o.source === 'brochure') return `брошура ${fmt(o.from!)}–${fmt(o.to!)}${o.ai ? ' · прочетена с AI' : ''}`;
  if (o.nt === 1) return 'в 1 обект';
  return o.ns === o.nt ? `във всички ${o.nt} обекта` : `в ${o.ns} от ${o.nt} обекта`;
}

function DealRow({ d, showChain, showItem }: { d: Deal; showChain?: boolean; showItem?: boolean }) {
  const o = d.offer;
  return (
    <View style={styles.deal}>
      <ProductImage uri={d.product.img} fallback={groupEmoji(d.product.grp)} />
      <View style={{ flex: 1, gap: 2 }}>
        {showItem && <Text style={styles.itemTitle}>{d.item.title}</Text>}
        <Text style={styles.prodName} numberOfLines={2}>{d.product.n}</Text>
        <View style={styles.metaRow}>
          {showChain && <ChainBadge chain={o.c} small />}
          <Text style={styles.meta}>{whereText(d)}</Text>
        </View>
        {o.card ? <Text style={styles.card}>с {cardLabel(o.card)}</Text> : null}
        {o.note ? <Text style={styles.meta}>{o.note}</Text> : null}
        <TruthNote truth={o.truth} stock={d.stock} />
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.newPrice}>{eur(o.price)}</Text>
        {o.regular != null ? <Text style={styles.oldPrice}>{eur(o.regular)}</Text> : null}
        <Text style={[styles.pct, o.truth?.verdict === 'fake' && styles.pctFake]}>{promoLabel(o)}</Text>
      </View>
    </View>
  );
}

export default function DealsScreen() {
  const { basket, deals, data, settings, loading, refresh, error } = useApp();
  const [mode, setMode] = useState<Mode>('store');
  const [week, setWeek] = useState<Week>('now');
  const ranges = weekRanges();
  const wd = deals[week];
  const city = data?.cities.find((c) => c.code === settings.city);
  const hasHistory = useMemo(() => Boolean(data && Object.keys(data.stats).length), [data]);
  // Продукт, на който и най-добрата оферта е фалшива промоция.
  const fakeCount = [...wd.byItem.values()].filter((ds) => ds.every((d) => d.offer.truth?.verdict === 'fake')).length;
  const stockItems = basket.filter((b) => wd.byItem.get(b.id)?.some((d) => d.stock)).map((b) => b.title);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingVertical: 12 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}>
      <View style={styles.toggle}>
        {(['now', 'next'] as Week[]).map((w) => (
          <Pressable key={w} onPress={() => setWeek(w)} style={[styles.tBtn, week === w && styles.tBtnOn]}>
            <Text style={[styles.tText, week === w && styles.tTextOn]}>
              {w === 'now' ? 'Тази седмица' : 'Следващата'} ({deals[w].byItem.size})
            </Text>
            <Text style={styles.tSub}>
              {fmt(ranges[w][0])}–{fmt(ranges[w][1])}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.header}>
        <Text style={styles.headerText}>
          {city?.name ?? '—'}
          {settings.cards.length ? ` · карти: ${settings.cards.map(cardLabel).join(', ')}` : ' · без карти за лоялност'}
          {data?.offline ? ' · офлайн' : ''}
        </Text>
        {week === 'next' ? (
          <Text style={styles.headerText}>Само от брошурите, които вече са излезли.</Text>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>

      {basket.length === 0 ? (
        <Empty title="Първо добави продукти в кошницата" text="Тук ще видиш кои от тях са в промоция и в кой магазин." />
      ) : wd.byItem.size === 0 ? (
        <Empty
          title={data ? 'Нищо от кошницата не е в промоция' : 'Зареждам промоциите…'}
          text={data ? 'Новите брошури излизат обикновено в понеделник и четвъртък.' : undefined}
        />
      ) : (
        <>
          <Card style={{ backgroundColor: C.accentSoft, borderColor: C.accentSoft }}>
            <Text style={styles.sumTitle}>
              {wd.byItem.size} от {basket.length} продукта в кошницата са в промоция
            </Text>
            {bestTotal(wd.byItem) >= 0.01 ? (
              <Text style={styles.sumText}>
                Ако купиш всеки на най-добрата цена, спестяваш до {eur(bestTotal(wd.byItem))} за месечното количество
                {hasHistory ? ' (спрямо цените, които се плащат обикновено).' : '.'}
              </Text>
            ) : null}
            {[...wd.byItem.values()].some((ds) => ds.some((d) => promoLabel(d.offer) === 'в брошурата')) ? (
              <Text style={styles.sumText}>
                „В брошурата“: магазинът не е обявил старата цена, затова не знаем с колко е намалено.
              </Text>
            ) : null}
            {fakeCount ? (
              <Text style={styles.sumText}>
                ⚠ {fakeCount} {fakeCount === 1 ? 'промоция не е истинска' : 'промоции не са истински'}: цената е като
                обичайната през последните 3 месеца.
              </Text>
            ) : null}
            {stockItems.length ? (
              <Text style={styles.sumText}>
                📦 Зареди се сега: {stockItems.join(', ')} — най-ниската цена от 3 месеца.
              </Text>
            ) : null}
          </Card>

          <View style={styles.toggle}>
            {(['store', 'item'] as Mode[]).map((m) => (
              <Pressable key={m} onPress={() => setMode(m)} style={[styles.tBtn, mode === m && styles.tBtnOn]}>
                <Text style={[styles.tText, mode === m && styles.tTextOn]}>{m === 'store' ? 'По магазин' : 'По продукт'}</Text>
              </Pressable>
            ))}
          </View>

          {mode === 'store'
            ? wd.byStore.map((s) => (
                <Card key={s.chain}>
                  <View style={styles.storeHead}>
                    <ChainBadge chain={s.chain} />
                    <Text style={styles.storeCount}>
                      {s.deals.length} {s.deals.length === 1 ? 'продукт' : 'продукта'}{s.saving >= 0.01 ? ` · −${eur(s.saving)}` : ''}
                    </Text>
                  </View>
                  {CHAIN_NOTE[s.chain] ? <Text style={styles.note}>{CHAIN_NOTE[s.chain]}</Text> : null}
                  {s.deals.map((d) => (
                    <DealRow key={d.item.id} d={d} showItem />
                  ))}
                </Card>
              ))
            : basket
                .filter((b) => wd.byItem.has(b.id))
                .map((b) => (
                  <Pressable key={b.id} onPress={() => router.push({ pathname: '/item/[id]', params: { id: b.id } })}>
                    <Card>
                      <Text style={styles.itemHead}>{b.title}</Text>
                      {wd.byItem.get(b.id)!.slice(0, 6).map((d) => (
                        <DealRow key={`${d.offer.c}|${d.offer.k}`} d={d} showChain />
                      ))}
                    </Card>
                  </Pressable>
                ))}
          <Text style={styles.footnote}>
            Източници: брошурите на веригите и kolkostruva.bg (КЗП). Цените от брошурите са национални, а тези от КЗП са за
            твоя град. В отделен обект може да се различават. Брошурите на Billa и листовките на Lidl се четат с AI, затова при голяма разлика
            провери цената в брошурата.
          </Text>
        </>
      )}
      <AllOffers />
    </ScrollView>
  );
}

/** Всичко прочетено, не само за кошницата: по магазини, с търсене. */
function AllOffers() {
  const { data } = useApp();
  const today = new Date().toLocaleDateString('sv-SE');
  const count = new Map<string, number>();
  for (const o of data?.brochures.offers ?? []) if (o.to >= today) count.set(o.c, (count.get(o.c) ?? 0) + 1);
  if (!count.size) return null;
  return (
    <Card>
      <Text style={styles.allTitle}>Всички оферти по магазин</Text>
      {[...count.entries()].sort((a, b) => b[1] - a[1]).map(([chain, n]) => (
        <Pressable key={chain} style={styles.allRow} onPress={() => router.push({ pathname: '/offers', params: { chain } })}>
          <ChainBadge chain={chain} small />
          <Text style={styles.allText}>{n} оферти ›</Text>
        </Pressable>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  allTitle: { fontSize: 16, fontWeight: '800', color: C.text, marginBottom: 4 },
  allRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  allText: { color: C.accent, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: 16, paddingBottom: 10, gap: 2 },
  headerText: { color: C.muted, fontSize: 13 },
  error: { color: C.danger, marginTop: 4 },
  sumTitle: { fontSize: 16, fontWeight: '800', color: C.accent },
  sumText: { marginTop: 4, color: C.text },
  toggle: {
    flexDirection: 'row', marginHorizontal: 16, marginBottom: 12, backgroundColor: C.line, borderRadius: 10, padding: 3,
  },
  tBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  tBtnOn: { backgroundColor: C.card },
  tText: { color: C.muted, fontWeight: '600' },
  tTextOn: { color: C.text },
  tSub: { color: C.muted, fontSize: 11 },
  storeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  storeCount: { color: C.accent, fontWeight: '700' },
  note: { color: C.muted, fontSize: 12, marginBottom: 2 },
  itemHead: { fontSize: 16, fontWeight: '800', color: C.text, marginBottom: 2 },
  deal: {
    flexDirection: 'row', gap: 10, paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line,
  },
  itemTitle: { fontWeight: '700', color: C.text },
  prodName: { color: C.text, fontSize: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { color: C.muted, fontSize: 12 },
  card: { color: C.accent, fontSize: 12, fontWeight: '700' },
  newPrice: { color: C.promo, fontWeight: '800', fontSize: 16 },
  oldPrice: { color: C.muted, textDecorationLine: 'line-through', fontSize: 12 },
  pct: { color: C.promo, fontSize: 12, fontWeight: '700' },
  pctFake: { color: C.muted, textDecorationLine: 'line-through' },
  footnote: { color: C.muted, fontSize: 12, paddingHorizontal: 16, paddingTop: 4, lineHeight: 17 },
});
