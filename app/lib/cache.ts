import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

// Каталогът с онлайн магазините е ~10 MB — не се побира в AsyncStorage (на Android ~6 MB общо,
// заедно с кошницата). На телефона кешът е във файлове; в браузъра големите не се пазят
// (localStorage е ~5 MB) — там ги пази HTTP кешът на браузъра.
const BIG = 400_000;
const cacheFile = (key: string) => new File(Paths.cache, `${key.replace(/[^a-z0-9_-]/gi, '_')}.json`);

export async function readCache<T>(key: string): Promise<T | null> {
  try {
    if (Platform.OS !== 'web') {
      const f = cacheFile(key);
      if (f.exists) return JSON.parse(await f.text()) as T;
    }
    const s = await AsyncStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

export async function writeCache(key: string, value: unknown) {
  try {
    const s = JSON.stringify(value);
    if (Platform.OS !== 'web') {
      const f = cacheFile(key);
      if (!f.exists) f.create();
      await f.write(s);
      await AsyncStorage.removeItem(key); // старият кеш от предишните версии
      return;
    }
    if (s.length > BIG) {
      await AsyncStorage.removeItem(key);
      return;
    }
    await AsyncStorage.setItem(key, s);
  } catch {
    // Кешът е само за офлайн режим; ако няма място, продължаваме без него.
    try {
      await AsyncStorage.removeItem(key);
    } catch {}
  }
}
