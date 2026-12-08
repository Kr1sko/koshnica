import { useCallback, useEffect, useState } from 'react';
import { Platform, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, C, Card } from '@/components/ui';
import { cleanCode, showCode } from '@/lib/circle';
import { createCircle, getCircle, joinCircle, leaveCircle, shareSupported } from '@/lib/share';

const invite = (code: string) =>
  `Влез в моя кръг в Инфлаченко: ${showCode(code)}\n\n` +
  'Настройки → Моите приложения → „Имам код“. Така виждаме офертите, прочетени от всички телефони.\n' +
  'Android: https://github.com/Kr1sko/koshnica/releases/latest/download/koshnica.apk\n' +
  'iPhone: https://kr1sko.github.io/koshnica/';

/** Кръгът: един код за семейството и приятелите; всеки чете приложенията, които има, и всички виждат всичко. */
export function CircleCard({ onChange }: { onChange: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => getCircle().then((c) => setCode(c?.code ?? null)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (!shareSupported) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await load();
      onChange();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const join = () => {
    const c = cleanCode(typed);
    if (!c) return setMsg('Кодът е 12 знака: цифри и букви от A до F.');
    run(() => joinCircle(c).then(() => { setTyped(''); setJoining(false); }));
  };
  const send = async (c: string) => {
    if (Platform.OS !== 'web') return Share.share({ message: invite(c) });
    await navigator.clipboard.writeText(invite(c));
    setMsg('Поканата е копирана. Постави я в съобщение.');
  };

  return (
    <Card>
      <Text style={styles.title}>Кръг за споделяне</Text>
      {code ? (
        <>
          <Text style={styles.text}>Офертите, прочетени от всеки телефон в кръга, се виждат от всички. Личните купони не се споделят.</Text>
          <Text selectable style={styles.code}>{showCode(code)}</Text>
          <View style={styles.gap}>
            <Button title="Покани човек" onPress={() => send(code).catch((e) => setMsg(String(e?.message ?? e)))} />
          </View>
          <Text style={[styles.link, styles.gap]} onPress={busy ? undefined : () => run(leaveCircle)}>
            Излез от кръга
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.text}>
            Един чете Ф Клуб, друг BILLA, а всички виждат офертите. Изпращат се само продукт, цена и срок — без личните купони и
            без данни за теб.
          </Text>
          <View style={styles.gap}>
            <Button title="Създай кръг" onPress={() => run(createCircle)} disabled={busy} />
          </View>
          {joining ? (
            <>
              <TextInput
                value={typed} onChangeText={setTyped} placeholder="Код или цялата покана" autoCapitalize="characters"
                autoCorrect={false} style={[styles.input, styles.gap]}
              />
              <View style={styles.gap}>
                <Button title="Влез" onPress={join} disabled={busy || !typed.trim()} />
              </View>
            </>
          ) : (
            <View style={styles.gap}>
              <Button title="Имам код" kind="secondary" onPress={() => setJoining(true)} />
            </View>
          )}
        </>
      )}
      {msg ? <Text style={[styles.text, styles.gap]}>{msg}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '800', color: C.text, marginBottom: 4 },
  text: { color: C.text, lineHeight: 20 },
  code: { fontSize: 22, fontWeight: '800', color: C.text, letterSpacing: 1, marginTop: 10, textAlign: 'center' },
  gap: { marginTop: 10 },
  link: { color: C.danger, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, fontSize: 16, color: C.text, backgroundColor: '#fff' },
});
