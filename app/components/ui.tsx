import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type ColorValue, type ViewStyle } from 'react-native';

import { CHAIN_STYLE } from '@/lib/chains';
import type { PromoTruth } from '@/lib/history';
import type { LastPrice } from '@/lib/types';

export const C = {
  bg: '#F2F5F4',
  card: '#FFFFFF',
  text: '#1B1F24',
  muted: '#6B7280',
  line: '#E5E7EB',
  accent: '#0E7C66',
  accentDark: '#0A5E4E',
  accentSoft: '#E3F4EF',
  promo: '#D6336C',
  danger: '#C62828',
};

type IconName = { ios: string; android: string };

export function Icon({ name, size = 22, color = C.text }: { name: IconName; size?: number; color?: ColorValue }) {
  const n = { ios: name.ios, android: name.android, web: name.android } as SymbolViewProps['name'];
  return <SymbolView name={n} size={size} tintColor={color} />;
}

export const ICONS = {
  basket: { ios: 'basket', android: 'shopping_basket' },
  tag: { ios: 'tag', android: 'sell' },
  settings: { ios: 'gearshape', android: 'settings' },
  add: { ios: 'plus', android: 'add' },
  remove: { ios: 'minus', android: 'remove' },
  search: { ios: 'magnifyingglass', android: 'search' },
  checked: { ios: 'checkmark.square.fill', android: 'check_box' },
  unchecked: { ios: 'square', android: 'check_box_outline_blank' },
  trash: { ios: 'trash', android: 'delete' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
  store: { ios: 'storefront', android: 'storefront' },
  close: { ios: 'xmark', android: 'close' },
  list: { ios: 'list.bullet', android: 'format_list_bulleted' },
  barcode: { ios: 'barcode.viewfinder', android: 'barcode_scanner' },
  camera: { ios: 'camera', android: 'photo_camera' },
  card: { ios: 'creditcard', android: 'credit_card' },
} satisfies Record<string, IconName>;

export function ChainBadge({ chain, small }: { chain: string; small?: boolean }) {
  const s = CHAIN_STYLE[chain] ?? { label: chain, bg: '#999', fg: '#fff' };
  return (
    <View style={[styles.badge, { backgroundColor: s.bg }, small && styles.badgeSmall]}>
      <Text style={[styles.badgeText, { color: s.fg }, small && styles.badgeTextSmall]}>{s.label}</Text>
    </View>
  );
}

/** Снимка на продукта; ако няма (или не се зареди) — иконата на раздела. */
export function ProductImage({ uri, fallback, size = 44 }: { uri?: string; fallback?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size, borderRadius: Math.round(size / 5) };
  if (!uri || failed) {
    return (
      <View style={[box, styles.imgEmpty]}>
        <Text style={{ fontSize: size * 0.5 }}>{fallback ?? '🛒'}</Text>
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={[box, { backgroundColor: '#fff' }]}
      resizeMode="contain"
      onError={() => setFailed(true)}
      accessibilityIgnoresInvertColors
    />
  );
}

/** Червен етикет за отстъпка: „−27%“. */
export function DiscountPill({ text }: { text: string }) {
  return (
    <View style={styles.pill}>
      <Text style={styles.pillText}>{text}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  title, onPress, kind = 'primary', icon, disabled,
}: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; icon?: IconName; disabled?: boolean;
}) {
  const bg = kind === 'primary' ? C.accent : kind === 'danger' ? '#FDECEC' : C.accentSoft;
  const fg = kind === 'primary' ? '#fff' : kind === 'danger' ? C.danger : C.accent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.btn, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      {icon && <Icon name={icon} size={18} color={fg} />}
      <Text style={[styles.btnText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {text ? <Text style={styles.emptyText}>{text}</Text> : null}
    </View>
  );
}

const money = (v: number) => `€${v.toFixed(2)}`;

/** Жълто: цена, която магазинът не е потвърдил тази седмица (последната известна от брошура). */
export const STALE = { bg: '#FFE98A', fg: '#5C4400' };
export const staleStyle = { backgroundColor: STALE.bg, color: STALE.fg, borderRadius: 4, paddingHorizontal: 4, overflow: 'hidden' as const };

const ddmm = (iso?: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '');

export function staleText(st: LastPrice): string {
  const until = st.date ? ` (брошура до ${ddmm(st.date)})` : '';
  return st.kind === 'regular'
    ? `последна обявена цена${until} — сега не е потвърдена`
    : `последна промо цена${st.card ? ' с карта' : ''}${until}; обичайната не е обявена — сега не е потвърдена`;
}

/** Бележка под непотвърдена цена. */
export function StaleNote({ stale }: { stale?: LastPrice | null }) {
  if (!stale) return null;
  return <Text style={[styles.truth, staleStyle, { alignSelf: 'flex-start' }]}>⚠ {staleText(stale)}</Text>;
}

/** Истинска ли е промоцията (спрямо цените за 3 месеца) и дали да се заредиш. */
export function TruthNote({ truth, stock }: { truth?: PromoTruth | null; stock?: boolean }) {
  if (!truth) return null;
  return (
    <View style={{ gap: 1 }}>
      {truth.verdict === 'fake' ? (
        <Text style={[styles.truth, { color: C.danger }]}>
          ⚠ Не е истинска промоция — обикновено струва {money(truth.usual)}
        </Text>
      ) : truth.verdict === 'weak' ? (
        <Text style={[styles.truth, { color: '#B26A00' }]}>
          Реално −{truth.real}% (обикновено {money(truth.usual)})
        </Text>
      ) : (
        <Text style={[styles.truth, { color: C.accent }]}>
          ✓ Истинска: −{truth.real}% спрямо обичайните {money(truth.usual)}
          {truth.lowest ? ' · най-ниска от 3 месеца' : ''}
        </Text>
      )}
      {stock ? <Text style={[styles.truth, { color: C.accentDark }]}>📦 Зареди се за 2–3 месеца</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  truth: { fontSize: 12, fontWeight: '600' },
  imgEmpty: { backgroundColor: '#F2F4F3', alignItems: 'center', justifyContent: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' },
  badgeSmall: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  badgeText: { fontWeight: '800', fontSize: 13 },
  badgeTextSmall: { fontSize: 11 },
  card: {
    backgroundColor: C.card, borderRadius: 16, padding: 14, marginHorizontal: 16, marginBottom: 10,
    boxShadow: '0px 1px 3px rgba(16, 40, 32, 0.08), 0px 4px 12px rgba(16, 40, 32, 0.04)',
  },
  pill: { backgroundColor: C.promo, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-end' },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12,
  },
  btnText: { fontWeight: '700', fontSize: 15 },
  empty: { padding: 32, alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: C.text, textAlign: 'center' },
  emptyText: { fontSize: 14, color: C.muted, textAlign: 'center', marginTop: 8, lineHeight: 20 },
});
