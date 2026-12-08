import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { AccountCard } from '@/components/AccountCard';
import { Button, C, Card, ChainBadge, Icon, ICONS } from '@/components/ui';
import { ALL_CHAINS, CARDS, CHAIN_NOTE, chainLabel } from '@/lib/chains';
import { readerSupported } from '@/lib/appsync';
import { eur } from '@/lib/deals';
import { shareSupported } from '@/lib/share';
import { disableNotifications, enableNotifications, notificationsSupported } from '@/lib/notify';
import { normalize } from '@/lib/search';
import { useApp } from '@/lib/store';

export default function SettingsScreen() {
  const { data, settings, updateSettings, refresh, loading, cardAdvice, basket } = useApp();
  // Смята се, само когато потребителят поиска (прекалкулира кошницата за всяка карта).
  const [adviceOn, setAdviceOn] = useState(false);
  const [notifyMsg, setNotifyMsg] = useState<string | null>(null);
  const advice = useMemo(() => (adviceOn ? cardAdvice() : []), [adviceOn, cardAdvice]);
  const [cityQuery, setCityQuery] = useState('');
  const [pickCity, setPickCity] = useState(false);
  const cities = useMemo(() => data?.cities ?? [], [data]);
  const city = cities.find((c) => c.code === settings.city);

  const filtered = useMemo(() => {
    const q = normalize(cityQuery);
    return (q ? cities.filter((c) => normalize(c.name).includes(q)) : cities).slice(0, 40);
  }, [cities, cityQuery]);

  const toggleChain = (c: string, on: boolean) => {
    const next = on ? [...new Set([...settings.chains, c])] : settings.chains.filter((x) => x !== c);
    updateSettings({ chains: ALL_CHAINS.filter((x) => next.includes(x)) });
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingVertical: 12 }} keyboardShouldPersistTaps="handled">
      <AccountCard />

      <Text style={styles.section}>Град</Text>
      <Card>
        <Pressable onPress={() => setPickCity((v) => !v)} style={styles.cityRow}>
          <Text style={styles.cityName}>{city?.name ?? 'Избери град'}</Text>
          <Text style={styles.link}>{pickCity ? 'Затвори' : 'Смени'}</Text>
        </Pressable>
        {city ? (
          <Text style={styles.muted}>
            {city.stores} обекта на следените вериги. Промоциите на eBag се показват навсякъде.
          </Text>
        ) : null}
        {pickCity && (
          <View style={{ marginTop: 10 }}>
            <View style={styles.searchBox}>
              <Icon name={ICONS.search} color={C.muted} size={18} />
              <TextInput
                style={styles.searchInput}
                value={cityQuery}
                onChangeText={setCityQuery}
                placeholder="Търси град"
                placeholderTextColor={C.muted}
              />
            </View>
            {filtered.map((c) => (
              <Pressable
                key={c.code}
                onPress={() => {
                  updateSettings({ city: c.code });
                  setPickCity(false);
                  setCityQuery('');
                }}
                style={({ pressed }) => [styles.cityItem, pressed && { opacity: 0.6 }]}>
                <Text style={[styles.cityItemText, c.code === settings.city && { color: C.accent, fontWeight: '800' }]}>
                  {c.name}
                </Text>
                <Text style={styles.muted}>{c.stores} обекта</Text>
              </Pressable>
            ))}
          </View>
        )}
      </Card>

      <Text style={styles.section}>Магазини</Text>
      <Card>
        {/* Веригите в избрания град първо; останалите (регионални) — след тях. */}
        {[...ALL_CHAINS]
          .sort((a, b) => Number(!city || b === 'ebag' || city.chains.includes(b)) - Number(!city || a === 'ebag' || city.chains.includes(a)))
          .map((c) => {
          const m = data?.meta.chains[c];
          const inCity = c === 'ebag' || !city || city.chains.includes(c);
          return (
            <View key={c} style={styles.chainRow}>
              <View style={{ flex: 1, gap: 3 }}>
                <ChainBadge chain={c} />
                <Text style={styles.muted}>
                  {m ? `${m.products} продукта` : '—'}
                  {data?.brochures.chains[c]?.offers
                    ? ` · брошура: ${data.brochures.chains[c].offers} оферти`
                    : c === 'fantastico'
                      ? ' · брошура: скоро'
                      : ' · цени и промоции от КЗП'}
                  {CHAIN_NOTE[c] ? ` · ${CHAIN_NOTE[c]}` : ''}
                  {!inCity ? ' · няма обект в града' : ''}
                </Text>
              </View>
              <Switch
                value={settings.chains.includes(c)}
                onValueChange={(v) => toggleChain(c, v)}
                trackColor={{ true: C.accent, false: C.line }}
              />
            </View>
          );
        })}
      </Card>

      <Text style={styles.section}>Моите карти за лоялност</Text>
      <Card>
        <Text style={[styles.muted, { marginBottom: 6 }]}>
          Отметни картите, които имаш. Не ни трябват номер или парола: цената с карта е еднаква за всички картодържатели и
          я взимаме от брошурата.
        </Text>
        {CARDS.map((card) => (
          <View key={card.id} style={styles.chainRow}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.cardName}>{card.label}</Text>
              {card.note ? <Text style={styles.muted}>{card.note}</Text> : null}
            </View>
            <Switch
              value={settings.cards.includes(card.id)}
              onValueChange={(v) =>
                updateSettings({
                  cards: v ? [...new Set([...settings.cards, card.id])] : settings.cards.filter((x) => x !== card.id),
                })
              }
              trackColor={{ true: C.accent, false: C.line }}
            />
          </View>
        ))}
      </Card>

      {readerSupported || shareSupported ? (
        <>
          <Text style={styles.section}>Моите приложения</Text>
          <Card>
            <Text style={[styles.muted, { marginBottom: 8 }]}>
              Офертите от Ф Клуб, BILLA, Kaufland и Lidl Plus — {readerSupported ? 'прочетени от приложенията на този телефон' : ''}
              {readerSupported && shareSupported ? ' и ' : ''}
              {shareSupported ? 'споделени от хората в твоя кръг' : ''}.
            </Text>
            <Button title="Отвори" icon={ICONS.refresh} onPress={() => router.push('/apps')} />
          </Card>
        </>
      ) : null}

      <Text style={styles.section}>Известия</Text>
      <Card>
        {notificationsSupported ? (
          <View style={styles.chainRow}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.cardName}>Намаления от кошницата</Text>
              <Text style={styles.muted}>
                {notifyMsg ?? 'Щом нещо от кошницата се намали, обобщение всеки четвъртък в 18:00 и напомняне кога да обновиш приложенията на магазините.'}
              </Text>
            </View>
            <Switch
              value={settings.notify !== false}
              onValueChange={async (v) => {
                updateSettings({ notify: v });
                if (!v) {
                  await disableNotifications();
                  setNotifyMsg(null);
                } else if (!(await enableNotifications(true))) {
                  setNotifyMsg('Известията са забранени в настройките на телефона — разреши ги за Инфлаченко.');
                }
              }}
              trackColor={{ true: C.accent, false: C.line }}
            />
          </View>
        ) : (
          <Text style={styles.muted}>
            В браузъра няма известия. На Android ги дава приложението (APK файлът).
          </Text>
        )}
      </Card>

      <Text style={styles.section}>Коя карта ми се изплаща?</Text>
      <Card>
        {!adviceOn ? (
          <>
            <Text style={styles.muted}>
              Сметка за твоята кошница с цените тази седмица: колко спестява всяка карта на месец.
            </Text>
            <View style={{ marginTop: 8 }}>
              <Button
                title={basket.length ? 'Сметни' : 'Първо добави продукти в кошницата'}
                onPress={() => setAdviceOn(true)}
                disabled={!basket.length || !data}
              />
            </View>
          </>
        ) : advice.length === 0 ? (
          <Text style={styles.muted}>Няма карти за веригите в твоя град.</Text>
        ) : (
          advice.map((a) => {
            const card = CARDS.find((c) => c.id === a.card)!;
            const text =
              a.chain === 'metro'
                ? a.withCard != null
                  ? `С нея кошницата в Metro е ${eur(a.withCard)}${a.bestOther ? ` (най-евтиният друг магазин: ${chainLabel(a.bestOther.chain)} ${eur(a.bestOther.full)})` : ''}.`
                  : 'Продуктите от кошницата ги няма в Metro.'
                : a.saving >= 0.01
                  ? `${a.has ? 'Спестява ти' : 'Би ти спестила'} ${eur(a.saving)} на месец в ${chainLabel(a.chain)} (${a.items} ${a.items === 1 ? 'продукт' : 'продукта'} с цена с карта тази седмица).`
                  : `Тази седмица няма цени с карта за продуктите от кошницата.`;
            return (
              <View key={a.card} style={styles.chainRow}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.cardName}>
                    {card.label}
                    {a.has ? ' ✓' : ''}
                  </Text>
                  <Text style={styles.muted}>{text}</Text>
                </View>
              </View>
            );
          })
        )}
        {adviceOn ? (
          <Text style={[styles.muted, { marginTop: 6 }]}>
            Картите на Kaufland, Lidl и Billa се регистрират безплатно в приложенията им. Сметката е само за една седмица —
            промоциите с карта се сменят.
          </Text>
        ) : null}
      </Card>

      <Text style={styles.section}>Данни</Text>
      <Card>
        <Text style={styles.text}>
          Промоциите идват от брошурите на веригите (текущата и следващата седмица) и от отворените данни на КЗП
          (kolkostruva.bg), които веригите подават всеки ден.
        </Text>
        {data ? (
          <Text style={[styles.muted, { marginTop: 6 }]}>
            Обновено: {new Date(data.meta.generated).toLocaleString('bg-BG')}
            {data.offline ? ' (офлайн копие)' : ''}
          </Text>
        ) : null}
        <View style={{ marginTop: 12 }}>
          <Button title={loading ? 'Обновявам…' : 'Обнови сега'} kind="secondary" icon={ICONS.refresh} onPress={refresh} disabled={loading} />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  section: { fontSize: 13, fontWeight: '700', color: C.muted, marginHorizontal: 20, marginBottom: 6, marginTop: 6, textTransform: 'uppercase' },
  cityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cityName: { fontSize: 18, fontWeight: '800', color: C.text },
  link: { color: C.accent, fontWeight: '700' },
  muted: { color: C.muted, fontSize: 13 },
  text: { color: C.text, lineHeight: 20 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 10,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 15, color: C.text },
  cityItem: {
    flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  cityItemText: { fontSize: 15, color: C.text },
  cardName: { fontSize: 15, fontWeight: '700', color: C.text },
  chainRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
});
