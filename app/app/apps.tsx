import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { Button, C, Card, ChainBadge, ICONS } from '@/components/ui';
import {
  forgetApp, importPending, loadStore, readerSupported, sampleText, storeApps, type AppInfo, type ImportResult, type StoreApp,
} from '@/lib/appsync';
import { nextUpdate } from '@/lib/appdue';
import { eur } from '@/lib/deals';
import { remindApps } from '@/lib/notify';
import { useApp } from '@/lib/store';
import type { BrochureOffer } from '@/lib/types';
import StoreReader from '@/modules/store-reader';

const when = (t: number) => new Date(t).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function AppsScreen() {
  const { data, index, settings, updateSettings, refresh } = useApp();
  const [enabled, setEnabled] = useState(false);
  const [apps, setApps] = useState<ReturnType<typeof storeApps>>([]);
  const [info, setInfo] = useState<Record<string, AppInfo>>({});
  const [offers, setOffers] = useState<(BrochureOffer & { pkg: string; seen: string; guess?: boolean })[]>([]);
  const [last, setLast] = useState<ImportResult[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    const s = await loadStore();
    setInfo(s.apps);
    setOffers(s.offers);
  }, []);

  const check = useCallback(async () => {
    if (!StoreReader) return;
    setEnabled(StoreReader.isEnabled());
    setApps(storeApps());
    if (busy.current || !data) return; // каталогът още се зарежда — трябва за разпознаването
    busy.current = true;
    try {
      const res = await importPending(index);
      if (res.length) {
        setLast(res);
        const cards = res.filter((r) => r.offers > 0).map((r) => r.app.card);
        if (cards.some((c) => !settings.cards.includes(c))) updateSettings({ cards: [...new Set([...settings.cards, ...cards])] });
        await refresh();
        if (settings.notify !== false) remindApps().catch(() => {});
      }
      await reload();
      setError(null);
    } catch (e) {
      setError(`Не можах да обработя прочетеното: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busy.current = false;
    }
  }, [data, index, settings.cards, settings.notify, updateSettings, refresh, reload]);

  useFocusEffect(
    useCallback(() => {
      check();
    }, [check]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  if (!readerSupported) {
    return (
      <View style={[styles.screen, { padding: 20 }]}>
        <Text style={styles.text}>Четенето от приложенията работи само на Android, с инсталираното приложение (APK).</Text>
      </View>
    );
  }

  const start = (a: StoreApp) => {
    setLast([]);
    setError(StoreReader!.start(a.pkg) ? null : `${a.label} не се отвори.`);
  };
  const share = async (a: StoreApp) => {
    const s = await sampleText(a.pkg);
    if (s) await Share.share({ message: s, title: `Проба от ${a.label}` });
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingVertical: 12 }}>
      {!enabled ? (
        <Card>
          <Text style={styles.title}>Разреши четеца (веднъж)</Text>
          <Text style={styles.text}>
            1. Натисни „Отвори настройките“ → „Инсталирани приложения“ → „Инфлаченко: четец на оферти“ → включи.
          </Text>
          <View style={styles.gap}>
            <Button title="Отвори настройките" onPress={() => StoreReader!.openAccessibilitySettings()} />
          </View>
          <Text style={[styles.text, styles.gap]}>
            2. Ако пише „Ограничена настройка“: натисни долния бутон, после ⋮ горе вдясно → „Разреши ограничените настройки“ и
            повтори стъпка 1.
          </Text>
          <View style={styles.gap}>
            <Button title="Информация за приложението" kind="secondary" onPress={() => StoreReader!.openAppInfo()} />
          </View>
          <Text style={[styles.muted, styles.gap]}>
            Android ще предупреди, че четецът вижда екрана. Инфлаченко го ползва само в приложенията по-долу и само след
            „Обнови“. Прочетеното остава на телефона. Можеш да го изключиш по всяко време от същото място.
          </Text>
        </Card>
      ) : null}

      {error ? (
        <Card>
          <Text style={{ color: C.danger }}>{error}</Text>
        </Card>
      ) : null}

      {apps.map((a) => {
        const i = info[a.pkg];
        const res = last.find((r) => r.app.pkg === a.pkg);
        const today = new Date().toLocaleDateString('sv-SE');
        // Брошурата от сайта на веригата вече е в данните — не трябва да се чете от приложението.
        const web = (data?.brochures.offers ?? []).filter((o) => o.c === a.chain && !('pkg' in o) && o.to >= today);
        const due = i ? nextUpdate(i.at, offers.filter((o) => o.pkg === a.pkg)).at : null;
        const mine = offers.filter((o) => o.pkg === a.pkg && o.to >= today);
        return (
          <Card key={a.pkg}>
            <View style={styles.row}>
              <Text style={styles.title}>{a.label}</Text>
              <ChainBadge chain={a.chain} small />
            </View>
            <Text style={styles.muted}>
              {!a.installed
                ? 'Не е инсталирано на този телефон.'
                : i
                  ? `Прочетено ${when(i.at)} · ${mine.length} действащи оферти`
                  : a.menu
                    ? 'Натисни „Обнови“ и остави телефона: минава сам през всички категории. Може да отнеме десетина минути и повече.'
                    : `Натисни „Обнови“, отвори ${a.where} и натисни „▶ Чети“. Превъртането е автоматично.`}
            </Text>
            {due ? (
              <Text style={[styles.muted, due.getTime() <= Date.now() && { color: C.danger, fontWeight: '700' }]}>
                {due.getTime() <= Date.now()
                  ? 'Време е за обновяване.'
                  : `Следващо обновяване: ${due.toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit' })}${settings.notify !== false ? ' (ще ти напомня)' : ''}`}
              </Text>
            ) : null}
            {web.length ? (
              <Text style={[styles.muted, { marginTop: 4 }]}>
                Седмичната брошура вече е в Инфлаченко ({web.length} оферти) — не я разлиствай. Оттук се четат само ваучерите и
                личните оферти.
              </Text>
            ) : null}
            {res ? (
              <Text style={[styles.text, styles.gap]}>
                {res.offers
                  ? `Готово: ${res.offers} оферти${res.cats ? ` от ${res.cats} категории` : ''}.`
                  : res.lines
                    ? 'Прочетох екрана, но не разпознах оферти. Изпрати проба, за да се настрои.'
                    : 'На екрана нямаше текст за четене.'}
              </Text>
            ) : null}
            {res && res.app.menu && !res.complete ? (
              <Text style={[styles.text, { color: C.danger }]}>
                {res.missed.length ? `Не се отвориха: ${res.missed.join(', ')}.` : 'Не стигна до края на категориите.'} Натисни „Обнови“ пак.
              </Text>
            ) : null}
            {a.installed ? (
              <View style={styles.gap}>
                <Button title="Обнови" icon={ICONS.refresh} onPress={() => start(a)} disabled={!enabled} />
              </View>
            ) : null}
            {i ? (
              <View style={[styles.row, styles.gap]}>
                <Pressable onPress={() => setOpen(open === a.pkg ? null : a.pkg)}>
                  <Text style={styles.link}>{open === a.pkg ? 'Скрий офертите' : 'Виж офертите'}</Text>
                </Pressable>
                <Pressable onPress={() => share(a)}>
                  <Text style={styles.link}>Изпрати проба</Text>
                </Pressable>
                <Pressable onPress={() => forgetApp(a.pkg).then(refresh).then(reload)}>
                  <Text style={[styles.link, { color: C.danger }]}>Изтрий</Text>
                </Pressable>
              </View>
            ) : null}
            {open === a.pkg
              ? mine.slice(0, 300).map((o) => (
                  <View key={o.k} style={styles.offer}>
                    <Text style={[styles.text, { flex: 1 }]}>
                      {o.t} {o.u}
                    </Text>
                    <Text style={styles.price}>
                      {o.cp != null ? eur(o.cp) : `−${o.cd}%`}
                      {o.op != null ? <Text style={styles.old}> {eur(o.op)}</Text> : null}
                    </Text>
                  </View>
                ))
              : null}
          </Card>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  title: { fontSize: 17, fontWeight: '800', color: C.text, marginBottom: 4 },
  text: { color: C.text, lineHeight: 20 },
  muted: { color: C.muted, fontSize: 13 },
  gap: { marginTop: 10 },
  link: { color: C.accent, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  offer: {
    flexDirection: 'row', gap: 10, paddingVertical: 8, marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line,
  },
  price: { fontWeight: '800', color: C.promo },
  old: { fontWeight: '400', color: C.muted, textDecorationLine: 'line-through' },
});
