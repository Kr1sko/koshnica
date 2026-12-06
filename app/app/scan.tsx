import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, C, ICONS } from '@/components/ui';
import { useApp } from '@/lib/store';

/**
 * Как работи баркодът. В него няма име или цена — само номер (380… = регистриран в България).
 * Затова го търсим на три места, в този ред:
 *  1. в кошницата — ако вече си сканирал този продукт, отваряме го;
 *  2. в каталога на веригите — Жанет подава в КЗП баркода като код на продукта;
 *  3. в Open Food Facts (свободна база; знае ~10% от българските баркодове) — взима име и снимка.
 * Ако никъде го няма, продуктът се добавя с името, което напишеш, и баркодът се запомня.
 * Към Open Food Facts се изпраща само баркодът.
 */
async function lookupBarcode(code: string): Promise<{ name: string; img?: string } | null> {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_bg,brands,quantity,image_front_small_url`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const j = await res.json();
  const p = j?.product;
  if (!p) return null;
  const name = (p.product_name_bg || p.product_name || '').trim();
  const brand = (p.brands || '').split(',')[0].trim();
  const qty = (p.quantity || '').trim();
  const text = [brand && !name.toLowerCase().includes(brand.toLowerCase()) ? brand : '', name, qty]
    .filter(Boolean)
    .join(' ');
  return text ? { name: text, img: p.image_front_small_url || undefined } : null;
}

export default function ScanScreen() {
  const { basket, index } = useApp();
  const [perm, requestPerm] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const handled = useRef(false);

  const handle = async (code: string) => {
    if (handled.current) return;
    handled.current = true;
    setBusy(true);
    setMsg(null);
    try {
      // 1. Вече е в кошницата.
      const mine = basket.find((b) => b.ean === code);
      if (mine) {
        router.replace({ pathname: '/item/[id]', params: { id: mine.id } });
        return;
      }
      // 2. Веригата подава баркода като код на продукта.
      const direct = index.find((p) => p.k === code);
      if (direct) {
        router.replace({
          pathname: '/item/[id]',
          params: { id: 'new', q: direct.n, ean: code, pick: `${direct.c}|${direct.k}`, img: direct.img ?? '' },
        });
        return;
      }
      // 3. Open Food Facts.
      let found: { name: string; img?: string } | null = null;
      try {
        found = await lookupBarcode(code);
      } catch {
        found = null; // без връзка — продължаваме с ръчно име
      }
      router.replace({
        pathname: '/item/[id]',
        params: { id: 'new', q: found?.name ?? '', ean: code, img: found?.img ?? '', unknown: found ? '' : '1' },
      });
      return;
    } finally {
      setBusy(false);
      handled.current = false;
    }
  };

  const onScan = (r: BarcodeScanningResult) => {
    if (!busy) handle(r.data);
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Сканирай баркод', presentation: 'modal' }} />
      {perm?.granted ? (
        <View style={styles.camWrap}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
            onBarcodeScanned={busy ? undefined : onScan}
          />
          <View style={styles.frame} pointerEvents="none" />
        </View>
      ) : (
        <View style={styles.permBox}>
          <Text style={styles.text}>Трябва достъп до камерата, за да сканираш баркода на продукта.</Text>
          <Button title="Разреши камерата" icon={ICONS.camera} onPress={requestPerm} />
        </View>
      )}

      <View style={styles.bottom}>
        {busy ? <ActivityIndicator color={C.accent} /> : null}
        {msg ? <Text style={styles.msg}>{msg}</Text> : null}
        <Text style={styles.label}>Или въведи баркода ръчно</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            style={styles.input}
            value={manual}
            onChangeText={(t) => setManual(t.replace(/\D/g, ''))}
            placeholder="3800123456789"
            placeholderTextColor={C.muted}
            keyboardType="number-pad"
            maxLength={14}
            returnKeyType="search"
            onSubmitEditing={() => manual.length >= 8 && !busy && handle(manual)}
          />
          <Button title="Търси" onPress={() => manual.length >= 8 && handle(manual)} disabled={manual.length < 8 || busy} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  camWrap: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  frame: { width: '75%', height: 160, borderWidth: 3, borderColor: '#fff', borderRadius: 16, opacity: 0.85 },
  permBox: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
  text: { color: C.text, fontSize: 15, textAlign: 'center', lineHeight: 21 },
  bottom: { padding: 16, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, backgroundColor: C.bg },
  msg: { color: C.danger },
  label: { color: C.muted, fontSize: 13, fontWeight: '600' },
  input: {
    flex: 1, backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.text,
  },
});
