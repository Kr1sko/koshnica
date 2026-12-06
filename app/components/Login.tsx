import { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, C } from '@/components/ui';
import { humanError, sendCode, verifyCode } from '@/lib/cloud';

/** Вход без парола: имейл → код от 6 цифри по имейла → вътре. Първият вход създава акаунта. */
export function Login() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

  const askCode = async () => {
    if (!okEmail || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await sendCode(email);
      setStep('code');
      setCode('');
    } catch (e) {
      setMsg(humanError(e));
    } finally {
      setBusy(false);
    }
  };

  const enter = async () => {
    if (code.length < 6 || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await verifyCode(email, code); // сесията идва в store през onAuthStateChange
    } catch (e) {
      setMsg(humanError(e));
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.box}>
        <Image source={require('@/assets/images/icon.png')} style={styles.logo} />
        <Text style={styles.title}>Инфлаченко</Text>
        <Text style={styles.sub}>Къде е най-евтина твоята кошница тази седмица.</Text>

        {step === 'email' ? (
          <>
            <Text style={styles.label}>Имейл</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="ime@primer.bg"
              placeholderTextColor={C.muted}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              returnKeyType="send"
              onSubmitEditing={askCode}
              autoFocus
            />
            <Button title={busy ? 'Изпращам…' : 'Изпрати код'} onPress={askCode} disabled={!okEmail || busy} />
            <Text style={styles.hint}>Без парола: пращаме ти код по имейла. Първият вход създава акаунта.</Text>
          </>
        ) : (
          <>
            <Text style={styles.label}>Код от имейла ({email.trim()})</Text>
            <TextInput
              style={[styles.input, styles.code]}
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 8))}
              placeholder="123456"
              placeholderTextColor={C.muted}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              returnKeyType="done"
              onSubmitEditing={enter}
              autoFocus
            />
            <Button title={busy ? 'Влизам…' : 'Влез'} onPress={enter} disabled={code.length < 6 || busy} />
            <View style={styles.row}>
              <Button title="Друг имейл" kind="secondary" onPress={() => { setStep('email'); setMsg(null); }} />
              <Button title="Нов код" kind="secondary" onPress={askCode} disabled={busy} />
            </View>
            <Text style={styles.hint}>Ако го няма, виж в „Спам“ или „Промоции“.</Text>
          </>
        )}
        {busy ? <ActivityIndicator color={C.accent} /> : null}
        {msg ? <Text style={styles.err}>{msg}</Text> : null}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 20 },
  box: { backgroundColor: C.card, borderRadius: 16, padding: 22, gap: 12, maxWidth: 440, width: '100%', alignSelf: 'center' },
  logo: { width: 84, height: 84, borderRadius: 20, alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '800', textAlign: 'center', color: C.text },
  sub: { color: C.muted, textAlign: 'center', marginBottom: 8 },
  label: { color: C.muted, fontSize: 13, fontWeight: '600' },
  input: {
    backgroundColor: C.bg, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: C.text,
  },
  code: { fontSize: 24, letterSpacing: 6, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, justifyContent: 'center' },
  hint: { color: C.muted, fontSize: 12, textAlign: 'center' },
  err: { color: C.danger, textAlign: 'center' },
});
