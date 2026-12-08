import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';

import type { BasketItem, Settings } from './types';

/**
 * Акаунти и споделени кошници (Supabase).
 *
 * Адресът и публичният ключ са в app.json → expo.extra.supabaseUrl / supabaseKey.
 * Публичният ключ е предвиден да стои в приложението: какво може да чете и пише всеки
 * потребител решават правилата в базата (supabase/schema.sql), не ключът.
 * Тайният ключ (service_role) никога не влиза в приложението.
 *
 * Без extra.accounts приложението работи без акаунт — кошницата е само на телефона. Споделянето на офертите
 * (share.ts) ползва същия проект и не иска вход.
 */
const extra = (Constants.expoConfig?.extra ?? {}) as { supabaseUrl?: string; supabaseKey?: string; accounts?: boolean };

export const cloud: SupabaseClient | null =
  extra.accounts && extra.supabaseUrl && extra.supabaseKey
    ? createClient(extra.supabaseUrl, extra.supabaseKey, {
        auth: {
          storage: AsyncStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

// На телефона: опресняваме входа само докато приложението е отворено.
if (cloud && Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') cloud.auth.startAutoRefresh();
    else cloud.auth.stopAutoRefresh();
  });
}

export type { Session };

export type ListInfo = {
  id: string;
  name: string;
  owner: string;
  ownerName: string;
  mine: boolean; // аз съм собственикът
  members: { id: string; name: string; role: 'owner' | 'editor' }[];
};

function need(): SupabaseClient {
  if (!cloud) throw new Error('Акаунтите не са настроени');
  return cloud;
}

/** Грешките от сървъра — на човешки език. */
export function humanError(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
  if (/token has expired|invalid/i.test(m) && /otp|token/i.test(m)) return 'Кодът е грешен или е изтекъл. Поискай нов.';
  if (/rate limit|security purposes|too many/i.test(m)) return 'Твърде много опити. Изчакай минута и опитай пак.';
  if (/network|fetch|Failed to fetch/i.test(m)) return 'Няма връзка с интернет.';
  if (/invalid.*email|email.*invalid/i.test(m)) return 'Провери имейла.';
  return m;
}

// ---------------------------------------------------------------- вход

export async function sendCode(email: string) {
  const { error } = await need().auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
  if (error) throw error;
}

export async function verifyCode(email: string, code: string): Promise<Session> {
  const { data, error } = await need().auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.trim(),
    type: 'email',
  });
  if (error) throw error;
  if (!data.session) throw new Error('Входът не успя. Опитай пак.');
  return data.session;
}

export async function signOut() {
  await need().auth.signOut();
}

// ---------------------------------------------------------------- профил и настройки

export async function loadProfile(uid: string): Promise<{ name: string; settings: Partial<Settings> } | null> {
  const { data, error } = await need().from('profiles').select('name, settings').eq('id', uid).maybeSingle();
  if (error) throw error;
  return data ? { name: data.name ?? '', settings: (data.settings ?? {}) as Partial<Settings> } : null;
}

export async function saveProfile(uid: string, patch: { name?: string; settings?: Settings }) {
  const { error } = await need().from('profiles').upsert({ id: uid, ...patch, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// ---------------------------------------------------------------- кошници

export async function loadLists(uid: string): Promise<ListInfo[]> {
  const c = need();
  const { data: lists, error } = await c.from('lists').select('id, name, owner, list_members(user_id, role)');
  if (error) throw error;
  const ids = new Set<string>();
  for (const l of lists ?? []) for (const m of l.list_members ?? []) ids.add(m.user_id);
  const { data: profiles } = await c.from('profiles').select('id, name').in('id', [...ids]);
  const names = new Map((profiles ?? []).map((p) => [p.id as string, (p.name as string) || 'без име']));
  return (lists ?? [])
    .map((l) => ({
      id: l.id as string,
      name: l.name as string,
      owner: l.owner as string,
      ownerName: names.get(l.owner) ?? '',
      mine: l.owner === uid,
      members: (l.list_members ?? []).map((m: { user_id: string; role: 'owner' | 'editor' }) => ({
        id: m.user_id,
        name: names.get(m.user_id) ?? 'без име',
        role: m.role,
      })),
    }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.ownerName.localeCompare(b.ownerName, 'bg'));
}

/** Собствената кошница; ако по някаква причина я няма (стар акаунт) — създава я. */
export async function ensureOwnList(uid: string, lists: ListInfo[]): Promise<string> {
  const own = lists.find((l) => l.mine);
  if (own) return own.id;
  const { data, error } = await need().from('lists').insert({ owner: uid, name: 'Моята кошница' }).select('id').single();
  if (error) throw error;
  return data.id as string;
}

export async function loadItems(): Promise<BasketItem[]> {
  const { data, error } = await need().from('items').select('id, list_id, data');
  if (error) throw error;
  return (data ?? []).map((r) => ({ ...(r.data as BasketItem), id: r.id as string, list: r.list_id as string }));
}

export async function upsertItems(items: BasketItem[]) {
  if (!items.length) return;
  const rows = items.map(({ list, ...rest }) => ({ id: rest.id, list_id: list, data: rest }));
  const { error } = await need().from('items').upsert(rows);
  if (error) throw error;
}

export async function deleteItem(id: string) {
  const { error } = await need().from('items').delete().eq('id', id);
  if (error) throw error;
}

/** Живо обновяване: вика onChange, когато някой промени продукт в моите кошници. */
export function watchItems(onChange: () => void): () => void {
  const c = need();
  const ch = c
    .channel('items')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, () => onChange())
    .subscribe();
  return () => {
    c.removeChannel(ch);
  };
}

// ---------------------------------------------------------------- споделяне

export async function createInvite(listId: string): Promise<string> {
  const { data, error } = await need().rpc('create_invite', { p_list: listId });
  if (error) throw error;
  return data as string;
}

export async function joinList(code: string): Promise<string> {
  const { data, error } = await need().rpc('join_list', { p_code: code });
  if (error) throw error;
  return data as string;
}

/** Напускам чужда кошница или (като собственик) махам член. */
export async function removeMember(listId: string, userId: string) {
  const { error } = await need().from('list_members').delete().eq('list_id', listId).eq('user_id', userId);
  if (error) throw error;
}
