import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, C } from '@/components/ui';
import { groupEmoji, groupFromText } from '@/lib/groups';
import { dominantGroup, matches, phonetic, tokens } from '@/lib/search';
import { newId, useApp } from '@/lib/store';
import type { BasketItem } from '@/lib/types';
import { parseSize, sizeLabel, stripSize } from '@/lib/units';
import { typicalSize } from '@/lib/deals';

/** „кафе lavazza x2“, „2 бр. олио“, „мляко ×4“ -> { title, qty } */
function parseLine(line: string): { title: string; qty: number } {
  let s = line.replace(/^[\s\-•*·]+/, '').trim();
  let qty = 1;
  const tail = s.match(/\s*[x×х]\s*(\d{1,2})\s*$/i) || s.match(/\s+(\d{1,2})\s*бр\.?\s*$/i);
  const head = s.match(/^(\d{1,2})\s*(?:бр\.?|[x×х])\s+/i);
  if (tail) {
    qty = parseInt(tail[1], 10);
    s = s.slice(0, tail.index).trim();
  } else if (head) {
    qty = parseInt(head[1], 10);
    s = s.slice(head[0].length).trim();
  }
  return { title: s.charAt(0).toUpperCase() + s.slice(1), qty: Math.max(1, Math.min(99, qty)) };
}

export default function BulkScreen() {
  const { index, settings, addItems, basket, inbox, markInboxSeen } = useApp();
  const params = useLocalSearchParams<{ inbox?: string }>();
  // Отворено от банера „от снимки“: списъкът идва попълнен и може да се поправи преди добавяне.
  const fromInbox = params.inbox === '1' ? inbox : [];
  const [text, setText] = useState(() =>
    fromInbox.map((x) => (x.qty && x.qty > 1 ? `${x.title} x${x.qty}` : x.title)).join('\n'),
  );

  const rows = useMemo(() => {
    // „кафе лаваца“ и „Кафе Lavazza“ са едно и също.
    const key = (s: string) => tokens(s).map(phonetic).join(' ');
    const existing = new Set(basket.map((b) => key(b.title)));
    return text
      .split(/\n|;/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const { title, qty } = parseLine(l);
        const ps = parseSize(title);
        const size = ps && !ps.loose ? ps : undefined;
        const words = stripSize(title);
        const kw = tokens(words);
        const found = kw.length ? index.filter((p) => settings.chains.includes(p.c) && matches(p, kw)) : [];
        // Продуктите, чието име започва с думата от списъка, казват най-точно какво е („Банани кг“, а не „пюре с банани“).
        const stem = kw[0]?.slice(0, 4) ?? '';
        const phStem = phonetic(kw[0] ?? '').slice(0, 4);
        const head = found.filter(
          (p) => p.words.slice(0, 2).some((w) => w.startsWith(stem)) || p.phWords.slice(0, 2).some((w) => w.startsWith(phStem)),
        );
        const grp = dominantGroup(head.length ? head : found) ?? groupFromText(title);
        // Без грамаж: сравняваме по най-честата разфасовка (и подобните), на кг/л.
        const sized = size ?? typicalSize(found.filter((p) => p.grp === grp));
        return { title, qty, words, size: sized, count: found.length, grp, dup: existing.has(key(title)) };
      })
      .filter((r) => r.title.length > 1);
  }, [text, index, settings.chains, basket]);

  const add = () => {
    const now = Date.now();
    const items: BasketItem[] = rows
      .filter((r) => !r.dup)
      .map((r, i) => ({
        id: newId(), title: r.title, qty: r.qty, products: [], keywords: r.words, group: r.grp, size: r.size, createdAt: now + i,
      }));
    addItems(items);
    if (fromInbox.length) markInboxSeen(fromInbox.map((x) => x.id));
    router.back();
  };

  const dismissInbox = () => {
    markInboxSeen(fromInbox.map((x) => x.id));
    router.back();
  };

  const newCount = rows.filter((r) => !r.dup).length;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: fromInbox.length ? 'От снимките' : 'Добави списък', presentation: 'modal' }} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.hint}>
          Напиши, постави или издиктувай (микрофонът на клавиатурата) всичко, което купуваш, по едно на ред. Количество:
          „мляко x4“ или „2 бр олио“.
        </Text>
        <TextInput
          style={styles.area}
          value={text}
          onChangeText={setText}
          multiline
          placeholder={'прясно мляко Верея 1л x4\nкраве сирене Лакрима 500г\nкафе Lavazza\nолио 1л x2\nбанани'}
          placeholderTextColor={C.muted}
          textAlignVertical="top"
          autoFocus={!fromInbox.length}
        />
        {fromInbox.length ? (
          <Text style={styles.hint}>
            Прочетено от снимките: {[...new Set(fromInbox.map((x) => x.note).filter(Boolean))].join(', ') || 'без бележка'}.
            Поправи или изтрий редовете, които не искаш.
          </Text>
        ) : null}
        {rows.length > 0 && (
          <View style={styles.list}>
            {rows.map((r, i) => (
              <View key={i} style={styles.row}>
                <Text style={styles.emoji}>{groupEmoji(r.grp)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>
                    {r.title} {r.qty > 1 ? <Text style={styles.qty}>× {r.qty}</Text> : null}
                  </Text>
                  <Text style={[styles.meta, r.count === 0 && { color: C.danger }]}>
                    {r.dup ? 'вече е в кошницата' : r.count ? `${r.count} продукта в магазините` : 'не намирам — опитай по-кратко'}
                    {r.size && !r.dup ? ` · сравнявам на ${r.size.u === 'pc' ? 'брой' : r.size.u === 'g' ? 'кг' : 'л'} (${sizeLabel(r.size)})` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
        <Text style={styles.hint}>
          Всеки ред се добавя с „марката няма значение“. После можеш да отвориш продукта и да отметнеш точно твоите марки.
        </Text>
      </ScrollView>
      <View style={styles.footer}>
        <Button title={newCount ? `Добави ${newCount} в кошницата` : 'Добави'} onPress={add} disabled={!newCount} />
        {fromInbox.length ? (
          <Text style={styles.dismiss} onPress={dismissInbox}>
            Не ги добавяй
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  hint: { color: C.muted, fontSize: 13, lineHeight: 19, marginBottom: 10 },
  area: {
    minHeight: 160, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line,
    padding: 12, fontSize: 16, color: C.text, lineHeight: 22,
  },
  list: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, marginVertical: 12 },
  row: {
    flexDirection: 'row', gap: 10, padding: 10, alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  emoji: { fontSize: 20 },
  title: { color: C.text, fontSize: 15, fontWeight: '600' },
  qty: { color: C.muted, fontWeight: '400' },
  meta: { color: C.muted, fontSize: 12, marginTop: 2 },
  dismiss: { color: C.muted, textAlign: 'center', marginTop: 10, fontSize: 14 },
  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: C.bg,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line,
  },
});
