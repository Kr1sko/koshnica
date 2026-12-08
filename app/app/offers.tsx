import { Stack, useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { C, Empty, ProductImage } from '@/components/ui';
import { cardLabel, chainLabel } from '@/lib/chains';
import { eur } from '@/lib/deals';
import { filterOffers, groupOffers } from '@/lib/offers';
import { useApp } from '@/lib/store';
import type { BrochureOffer } from '@/lib/types';

/** Всичко прочетено за един магазин, с търсене — за да се вижда какво има и да се сравни с брошурата. */
export default function OffersScreen() {
  const { chain = '' } = useLocalSearchParams<{ chain: string }>();
  const { data } = useApp();
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed);
  const today = new Date().toLocaleDateString('sv-SE');
  const all = useMemo(
    () => (data?.brochures.offers ?? []).filter((o) => o.c === chain && o.to >= today),
    [data, chain, today],
  );
  const found = useMemo(() => filterOffers(all, query), [all, query]);
  const sections = useMemo(() => groupOffers(found, today), [found, today]);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: `Оферти: ${chainLabel(chain)}` }} />
      <View style={styles.head}>
        <TextInput
          value={typed} onChangeText={setTyped} placeholder="Търси: кашкавал, шампоан…" placeholderTextColor={C.muted}
          autoCorrect={false} clearButtonMode="while-editing" style={styles.input}
        />
        <Text style={styles.muted}>
          {query.trim() ? `${found.length} от ${all.length} оферти` : `${all.length} оферти, действащи и предстоящи`}
        </Text>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(o, i) => `${o.k}|${o.from}|${i}`}
        renderItem={({ item }) => <Row o={item} />}
        renderSectionHeader={({ section }) => (
          <Text style={styles.section}>
            {section.title} · {section.data.length}
          </Text>
        )}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={15}
        ListEmptyComponent={
          <Empty title={!data ? 'Зареждам…' : query.trim() ? 'Няма такава оферта' : 'Още няма прочетени оферти'} />
        }
      />
    </View>
  );
}

function Row({ o }: { o: BrochureOffer }) {
  const withCard = o.cp != null || o.cd != null;
  const price = o.cp ?? o.p;
  const pct = o.cp != null ? o.cd : o.d;
  return (
    <View style={styles.row}>
      <ProductImage uri={o.img ?? undefined} fallback="🏷️" size={40} />
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>
          {o.t} {o.u}
        </Text>
        {withCard && o.card ? <Text style={styles.card}>с {cardLabel(o.card)}</Text> : null}
        {o.cp != null && o.p != null ? <Text style={styles.muted}>без карта {eur(o.p)}</Text> : null}
        {o.note ? <Text style={styles.muted}>{o.note}</Text> : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.price}>{price != null ? eur(price) : `−${o.cd ?? o.d}%`}</Text>
        {!o.reg && o.op != null ? <Text style={styles.old}>{eur(o.op)}</Text> : null}
        {o.reg ? <Text style={styles.muted}>обичайна</Text> : price != null && pct ? <Text style={styles.pct}>−{pct}%</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  head: { padding: 12, gap: 6 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, fontSize: 16, color: C.text, backgroundColor: '#fff' },
  muted: { color: C.muted, fontSize: 13 },
  section: { backgroundColor: C.bg, color: C.text, fontWeight: '800', paddingHorizontal: 14, paddingVertical: 8 },
  row: {
    flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  name: { color: C.text, fontSize: 15 },
  card: { color: C.accent, fontSize: 13, fontWeight: '700' },
  price: { fontWeight: '800', color: C.promo, fontSize: 16 },
  old: { color: C.muted, textDecorationLine: 'line-through', fontSize: 13 },
  pct: { color: C.promo, fontWeight: '700', fontSize: 13 },
});
