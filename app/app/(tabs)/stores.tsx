import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { C, Card, ChainBadge, Empty, ProductImage, StaleNote, staleStyle } from '@/components/ui';
import { groupEmoji } from '@/lib/groups';
import { CHAIN_NOTE, chainLabel } from '@/lib/chains';
import { twoStorePlan, type TwoStorePlan } from '@/lib/advice';
import type { BasketCompare, StoreTotal } from '@/lib/compare';
import { eur, promoLabel, weekRanges, type Week } from '@/lib/deals';
import { useApp } from '@/lib/store';
import { sizeLabel, unitLabel } from '@/lib/units';

const fmt = (iso: string) => {
  const [, m, d] = iso.split('-');
  return `${d}.${m}`;
};

function StoreCard({ s, cheapest, open, onToggle, count, regular }: {
  s: StoreTotal; cheapest: boolean; open: boolean; onToggle: () => void; count: number; regular?: number;
}) {
  const promos = s.lines.filter((l) => l.point.promo).length;
  return (
    <Pressable onPress={onToggle}>
      <Card style={cheapest ? { borderColor: C.accent, borderWidth: 2 } : undefined}>
        <View style={styles.head}>
          <ChainBadge chain={s.chain} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[styles.total, cheapest && { color: C.accent }]}>
              {s.approx || s.stale ? '≈ ' : ''}
              {eur(s.full)}
            </Text>
            {regular != null && regular - s.full > 0.005 ? (
              <Text style={styles.meta}>
                обичайно {eur(regular)} · −{eur(regular - s.full)}
              </Text>
            ) : null}
            {cheapest ? <Text style={styles.best}>най-евтино</Text> : null}
          </View>
        </View>
        <Text style={styles.meta}>
          {s.missing.length === 0 ? `всички ${count} продукта` : `${s.lines.length} от ${count} продукта`}
          {promos ? ` · ${promos} в промоция` : ''}
        </Text>
        {s.stale ? (
          <Text style={[styles.meta, staleStyle, { alignSelf: 'flex-start', marginTop: 2 }]}>
            ⚠ {s.stale === 1 ? '1 цена не е потвърдена' : `${s.stale} цени не са потвърдени`} — последни от брошура
          </Text>
        ) : null}
        {s.elsewhere.length > 0 ? (
          <Text style={styles.missing} numberOfLines={open ? undefined : 2}>
            {eur(s.total)} тук + {eur(s.full - s.total)} другаде:{' '}
            {s.elsewhere.map((l) => `${l.item.title} (${chainLabel(l.point.product.c)})`).join(', ')}
          </Text>
        ) : null}
        {CHAIN_NOTE[s.chain] ? <Text style={styles.meta}>{CHAIN_NOTE[s.chain]}</Text> : null}
        {open ? (
          <View style={{ marginTop: 6 }}>
            {s.lines.map(({ item, point }) => (
              <Pressable
                key={item.id}
                onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}
                style={styles.line}>
                <ProductImage uri={item.img ?? point.product.img} fallback={groupEmoji(point.product.grp)} size={40} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.prod} numberOfLines={2}>
                    {point.product.n}
                  </Text>
                  <Text style={styles.meta}>
                    {eur(point.price)}
                    {item.size && point.unit != null ? ` · ${eur(point.unit)}/${unitLabel(item.size.u)}` : ''}
                    {point.approx ? ' · грамажът не е посочен' : ''}
                  </Text>
                  <StaleNote stale={point.stale} />
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.cost, point.promo && { color: C.promo }, point.stale && staleStyle]}>
                    {eur(point.cost)}
                  </Text>
                  <Text style={styles.meta}>
                    {item.size ? sizeLabel({ ...item.size, q: item.size.q * item.qty }) : `× ${item.qty}`}
                  </Text>
                  {point.promo ? <Text style={styles.pct}>{promoLabel(point.promo)}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text style={styles.more}>Покажи продуктите ›</Text>
        )}
      </Card>
    </Pressable>
  );
}

/** Пазаруване в 2 магазина: кое откъде и колко се спестява спрямо един. */
function PlanCard({ plan }: { plan: TwoStorePlan }) {
  const [open, setOpen] = useState(false);
  const [A, B] = plan.chains;
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)}>
        <Text style={styles.planTitle}>
          🛒 План за 2 магазина: {chainLabel(A)} + {chainLabel(B)} — {eur(plan.total)}
        </Text>
        <Text style={styles.sumText}>
          {plan.worth
            ? `С ${eur(plan.saving)} по-малко, отколкото само в ${chainLabel(plan.single.chain)} (${eur(plan.single.full)}).`
            : `Само ${eur(Math.max(0, plan.saving))} по-малко от ${chainLabel(plan.single.chain)} — не си струва втори магазин.`}
          {plan.rest.length ? ` ${plan.rest.length} продукта ги няма в нито един от двата.` : ''}
        </Text>
        <Text style={styles.more}>{open ? 'Скрий' : 'Кое откъде да купя ›'}</Text>
      </Pressable>
      {open
        ? ([A, B] as const).map((c) => (
            <View key={c} style={{ marginTop: 8, gap: 2 }}>
              <View style={styles.head}>
                <ChainBadge chain={c} small />
                <Text style={styles.meta}>
                  {plan.byChain[c].length} продукта · {eur(plan.byChain[c].reduce((s, l) => s + l.point.cost, 0))}
                </Text>
              </View>
              {plan.byChain[c].map(({ item, point }) => (
                <View key={item.id} style={styles.planLine}>
                  <Text style={[styles.prod, { flex: 1 }]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={[styles.meta, point.promo && { color: C.promo }, point.stale && staleStyle]}>
                    {eur(point.cost)}
                  </Text>
                </View>
              ))}
            </View>
          ))
        : null}
      {open && plan.rest.length ? (
        <View style={{ marginTop: 8, gap: 2 }}>
          <Text style={styles.meta}>Другаде:</Text>
          {plan.rest.map(({ item, point }) => (
            <View key={item.id} style={styles.planLine}>
              <Text style={[styles.prod, { flex: 1 }]} numberOfLines={1}>
                {item.title} · {chainLabel(point.product.c)}
              </Text>
              <Text style={[styles.meta, point.stale && staleStyle]}>{eur(point.cost)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

type View_ = Week | 'regular';
type Mode = 'store' | 'item';

/** За всеки продукт: къде е най-евтин и колко струва в останалите магазини. */
function ByItem({ cmp }: { cmp: BasketCompare }) {
  return (
    <>
      {[...cmp.items.values()]
        .sort((a, b) => a.item.title.localeCompare(b.item.title, 'bg'))
        .map(({ item, byChain, best }) => {
          const all = [...byChain.values()].sort((a, b) => a.cost - b.cost);
          return (
            <Pressable key={item.id} onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}>
              <Card>
                <View style={styles.head}>
                  <Text style={[styles.itemTitle, { flex: 1 }]}>{item.title}</Text>
                  <Text style={styles.meta}>
                    {item.size ? sizeLabel({ ...item.size, q: item.size.q * item.qty }) : `× ${item.qty}`}
                  </Text>
                </View>
                {!best ? <Text style={styles.missing}>не го намирам в магазините в града</Text> : null}
                {all.slice(0, 4).map((pt, i) => (
                  <View key={pt.product.c} style={styles.line}>
                    <ProductImage uri={pt.product.img} fallback={groupEmoji(pt.product.grp)} size={36} />
                    <ChainBadge chain={pt.product.c} small />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.prod} numberOfLines={1}>
                        {pt.product.n}
                      </Text>
                      <Text style={styles.meta}>
                        {eur(pt.price)}
                        {pt.unit != null && pt.size && !pt.size.loose ? ` · ${eur(pt.unit)}/${unitLabel(pt.size.u)}` : ''}
                        {pt.approx ? ' · грамажът не е посочен' : ''}
                      </Text>
                      <StaleNote stale={pt.stale} />
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text
                        style={[
                          styles.cost, i === 0 && { color: C.accent }, pt.promo && { color: C.promo }, pt.stale && staleStyle,
                        ]}>
                        {eur(pt.cost)}
                      </Text>
                      {pt.promo ? <Text style={styles.pct}>{promoLabel(pt.promo)}</Text> : null}
                    </View>
                  </View>
                ))}
                {all.length > 4 ? <Text style={styles.meta}>и още {all.length - 4} магазина, по-скъпо</Text> : null}
              </Card>
            </Pressable>
          );
        })}
    </>
  );
}

export default function StoresScreen() {
  const { basket, compare, data, settings, loading, refresh } = useApp();
  const [week, setWeek] = useState<View_>('now');
  const [mode, setMode] = useState<Mode>('store');
  const [open, setOpen] = useState<string | null>(null);
  const ranges = weekRanges();
  const cmp = compare[week];
  // Колко се спестява от промоциите спрямо обичайните цени в същия магазин.
  const regularOf = (chain: string) => compare.regular.stores.find((s) => s.chain === chain)?.full;
  const city = data?.cities.find((c) => c.code === settings.city);
  const stores = cmp.stores;
  const cheapest = stores[0]?.chain;
  const plan = useMemo(() => twoStorePlan(cmp), [cmp]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingVertical: 12, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}>
      <View style={styles.toggle}>
        {(['now', 'next', 'regular'] as View_[]).map((w) => (
          <Pressable key={w} onPress={() => setWeek(w)} style={[styles.tBtn, week === w && styles.tBtnOn]}>
            <Text style={[styles.tText, week === w && styles.tTextOn]}>
              {w === 'now' ? 'Тази седмица' : w === 'next' ? 'Следващата' : 'Без промоции'}
            </Text>
            <Text style={styles.tSub}>
              {w === 'regular' ? 'обичайни цени' : `${fmt(ranges[w][0])}–${fmt(ranges[w][1])}`}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.toggle}>
        {(['store', 'item'] as Mode[]).map((m) => (
          <Pressable key={m} onPress={() => setMode(m)} style={[styles.tBtn, mode === m && styles.tBtnOn]}>
            <Text style={[styles.tText, mode === m && styles.tTextOn]}>
              {m === 'store' ? 'Цялата кошница' : 'Всеки продукт'}
            </Text>
          </Pressable>
        ))}
      </View>

      {basket.length === 0 ? (
        <Empty title="Кошницата е празна" text="Добави продукти и тук ще видиш колко струва цялата кошница във всеки магазин." />
      ) : (
        <>
          <View style={styles.header}>
            <Text style={styles.headerText}>
              {city?.name ?? '—'} · месечната кошница ({basket.length} продукта), ако пазаруваш само в един магазин
            </Text>
            {week === 'next' ? (
              <Text style={styles.headerText}>Обичайни цени + брошурите за следващата седмица, които вече са излезли.</Text>
            ) : week === 'regular' ? (
              <Text style={styles.headerText}>Само обичайните цени в града, без нито една промоция.</Text>
            ) : null}
          </View>

          {mode === 'item' ? <ByItem cmp={cmp} /> : null}
          {mode === 'store' && stores.length > 1 ? (
            <Card>
              <Text style={styles.sumTitle}>
                Най-евтино: {chainLabel(stores[0].chain)} — {eur(stores[0].full)}
              </Text>
              <Text style={styles.sumText}>
                С {eur(stores[stores.length - 1].full - stores[0].full)} по-малко от {chainLabel(stores[stores.length - 1].chain)}.
                {cmp.mixed < stores[0].full - 0.5
                  ? ` Ако купиш всеки продукт там, където е най-евтин: ${eur(cmp.mixed)}.`
                  : ''}
                {cmp.mixedFound < basket.length ? ` ${basket.length - cmp.mixedFound} продукта не намирам в града.` : ''}
              </Text>
            </Card>
          ) : null}

          {mode === 'store' && plan ? <PlanCard plan={plan} /> : null}

          {mode === 'store' && stores.map((s) => (
            <StoreCard
              key={s.chain}
              regular={week === 'regular' ? undefined : regularOf(s.chain)}
              s={s}
              count={basket.length}
              cheapest={s.chain === cheapest}
              open={open === s.chain}
              onToggle={() => setOpen(open === s.chain ? null : s.chain)}
            />
          ))}

          <Text style={styles.footnote}>
            Сумата е за количеството на месец и за цялата кошница: каквото липсва в даден магазин, е добавено по
            най-ниската цена другаде. Ако си задал разфасовка (напр. 500 г), цената е сметната на кг/л и може да
            е от по-голяма опаковка. „≈“ значи, че за някой продукт магазинът не посочва грамажа. Обичайните цени са медианата
            за обектите в града (kolkostruva.bg), а промоциите — от КЗП и брошурите, с твоите карти.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: 16, paddingBottom: 10, gap: 2 },
  headerText: { color: C.muted, fontSize: 13 },
  sumTitle: { fontSize: 16, fontWeight: '800', color: C.accent },
  sumText: { marginTop: 4, color: C.text },
  planTitle: { fontSize: 15, fontWeight: '800', color: C.text },
  planLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 2 },
  toggle: {
    flexDirection: 'row', marginHorizontal: 16, marginBottom: 12, backgroundColor: C.line, borderRadius: 10, padding: 3,
  },
  tBtn: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: 'center' },
  tBtnOn: { backgroundColor: C.card },
  tText: { color: C.muted, fontWeight: '600' },
  tTextOn: { color: C.text },
  tSub: { color: C.muted, fontSize: 11 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  total: { fontSize: 22, fontWeight: '800', color: C.text },
  best: { color: C.accent, fontSize: 12, fontWeight: '700' },
  meta: { color: C.muted, fontSize: 12, marginTop: 2 },
  missing: { color: C.danger, fontSize: 12, marginTop: 2 },
  more: { color: C.accent, fontSize: 13, marginTop: 6, fontWeight: '600' },
  line: {
    flexDirection: 'row', gap: 10, paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line,
  },
  itemTitle: { fontWeight: '700', color: C.text },
  prod: { color: C.text, fontSize: 13 },
  cost: { fontWeight: '800', fontSize: 15, color: C.text },
  pct: { color: C.promo, fontSize: 12, fontWeight: '700' },
  footnote: { color: C.muted, fontSize: 12, paddingHorizontal: 16, paddingTop: 4, lineHeight: 17 },
});
