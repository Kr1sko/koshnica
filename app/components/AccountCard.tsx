import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, C, Card } from '@/components/ui';
import { humanError } from '@/lib/cloud';
import { useApp } from '@/lib/store';

function ask(title: string, text: string, ok: string, run: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${text}`)) run();
    return;
  }
  Alert.alert(title, text, [
    { text: 'Отказ', style: 'cancel' },
    { text: ok, style: 'destructive', onPress: run },
  ]);
}

/**
 * Акаунт и споделяне. Всеки има своя кошница; може да я сподели с код. Който въведе кода,
 * вижда кошницата в своя акаунт и добавя в нея — основата се въвежда веднъж за цялото семейство,
 * а всеки си добавя и свои неща в своята кошница.
 */
export function AccountCard() {
  const { account, basket, inviteCode, joinWithCode, removeFromList, signOut, sync } = useApp();
  const [code, setCode] = useState<string | null>(null);
  const [join, setJoin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!account.enabled) return null;
  const mine = account.lists.find((l) => l.mine);
  const shared = account.lists.filter((l) => !l.mine);
  const count = (listId: string) => basket.filter((b) => b.list === listId).length;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(humanError(e));
    } finally {
      setBusy(false);
    }
  };

  const makeCode = () =>
    run(async () => {
      if (!mine) return;
      const c = await inviteCode(mine.id);
      setCode(c);
    });

  const shareCode = (c: string) =>
    Share.share({
      message: `Сподели кошницата ми в „Инфлаченко“: Настройки → Споделяне → „Имам код“ → ${c} (важи 7 дни)`,
    }).catch(() => {});

  return (
    <>
      <Text style={styles.section}>Акаунт</Text>
      <Card>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.strong}>{account.email}</Text>
            <Text style={styles.muted}>
              {account.syncing
                ? 'Синхронизирам…'
                : account.pending
                  ? `${account.pending} промени чакат интернет`
                  : account.syncError
                    ? account.syncError
                    : 'Кошницата е запазена в акаунта'}
            </Text>
          </View>
          <Pressable onPress={() => run(sync)} hitSlop={8}>
            <Text style={styles.link}>Обнови</Text>
          </Pressable>
        </View>
        <View style={{ marginTop: 10 }}>
          <Button
            title="Изход"
            kind="danger"
            onPress={() => ask('Изход', 'Кошницата остава в акаунта. Влизаш пак с код по имейла.', 'Изход', () => signOut())}
          />
        </View>
      </Card>

      <Text style={styles.section}>Споделяне със семейството</Text>
      <Card>
        <Text style={styles.text}>
          Сподели кошницата си и семейството добавя в нея от своите акаунти. Основата се въвежда веднъж, а всеки си има и
          своя кошница за личните неща.
        </Text>

        {mine ? (
          <View style={styles.block}>
            <Text style={styles.strong}>
              Моята кошница · {count(mine.id)} продукта
            </Text>
            {mine.members.filter((m) => m.role !== 'owner').length ? (
              mine.members
                .filter((m) => m.role !== 'owner')
                .map((m) => (
                  <View key={m.id} style={styles.member}>
                    <Text style={styles.memberName}>👤 {m.name}</Text>
                    <Pressable
                      hitSlop={8}
                      onPress={() =>
                        ask('Спиране на споделянето', `${m.name} вече няма да вижда кошницата ти.`, 'Спри', () =>
                          run(() => removeFromList(mine.id, m.id)),
                        )
                      }>
                      <Text style={styles.danger}>Спри</Text>
                    </Pressable>
                  </View>
                ))
            ) : (
              <Text style={styles.muted}>Още не е споделена.</Text>
            )}
            {code ? (
              <View style={styles.codeBox}>
                <Text style={styles.muted}>Код за покана (важи 7 дни):</Text>
                <Text style={styles.code} selectable>
                  {code}
                </Text>
                <Button title="Изпрати кода" kind="secondary" onPress={() => shareCode(code)} />
              </View>
            ) : (
              <Button title="Покани член на семейството" kind="secondary" onPress={makeCode} disabled={busy} />
            )}
          </View>
        ) : null}

        {shared.map((l) => (
          <View key={l.id} style={styles.block}>
            <View style={styles.member}>
              <Text style={styles.strong}>
                Кошницата на {l.ownerName || 'друг'} · {count(l.id)} продукта
              </Text>
              <Pressable
                hitSlop={8}
                onPress={() =>
                  ask('Напускане', `Кошницата на ${l.ownerName} изчезва от твоя акаунт. Тя самата остава.`, 'Напусни', () =>
                    run(() => removeFromList(l.id, account.uid!)),
                  )
                }>
                <Text style={styles.danger}>Напусни</Text>
              </Pressable>
            </View>
            <Text style={styles.muted}>Продуктите ѝ са в кошницата ти с надпис „от {l.ownerName}“.</Text>
          </View>
        ))}

        <View style={styles.block}>
          <Text style={styles.strong}>Имам код</Text>
          <View style={styles.row}>
            <TextInput
              style={styles.input}
              value={join}
              onChangeText={(t) => setJoin(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="ABC234"
              placeholderTextColor={C.muted}
              autoCapitalize="characters"
              returnKeyType="done"
              onSubmitEditing={() => join.length === 6 && run(async () => { await joinWithCode(join); setJoin(''); })}
            />
            <Button
              title="Влез"
              onPress={() => run(async () => { await joinWithCode(join); setJoin(''); })}
              disabled={join.length !== 6 || busy}
            />
          </View>
        </View>

        {busy ? <ActivityIndicator color={C.accent} style={{ marginTop: 8 }} /> : null}
        {msg ? <Text style={[styles.danger, { marginTop: 8 }]}>{msg}</Text> : null}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: 13, fontWeight: '700', color: C.muted, marginHorizontal: 20, marginBottom: 6, marginTop: 6, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  strong: { fontSize: 15, fontWeight: '700', color: C.text },
  muted: { color: C.muted, fontSize: 13 },
  text: { color: C.text, lineHeight: 20 },
  link: { color: C.accent, fontWeight: '700' },
  danger: { color: C.danger, fontWeight: '700' },
  block: { marginTop: 14, gap: 8 },
  member: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  memberName: { color: C.text, fontSize: 15 },
  codeBox: { backgroundColor: C.accentSoft, borderRadius: 10, padding: 12, gap: 6, alignItems: 'center' },
  code: { fontSize: 30, fontWeight: '800', letterSpacing: 6, color: C.accent },
  input: {
    flex: 1, backgroundColor: C.bg, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 18, letterSpacing: 4, color: C.text,
  },
});
