import { useFonts } from 'expo-font';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { Login } from '@/components/Login';
import { C } from '@/components/ui';
import { AppProvider, useApp } from '@/lib/store';

/** С акаунти: без вход не се стига до кошницата. Без акаунти (не са настроени) — направо. */
function Gate({ children }: { children: React.ReactNode }) {
  const { account } = useApp();
  if (account.checking) return null;
  if (account.needsLogin) return <Login />;
  return <>{children}</>;
}

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: C.bg, primary: C.accent },
};

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);

  if (!loaded) return null;

  return (
    <AppProvider>
      <ThemeProvider value={theme}>
        <Gate>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="item/[id]" options={{ title: 'Продукт', presentation: 'modal' }} />
          <Stack.Screen name="bulk" options={{ title: 'Добави списък', presentation: 'modal' }} />
          <Stack.Screen name="scan" options={{ title: 'Сканирай баркод', presentation: 'modal' }} />
        </Stack>
        </Gate>
      </ThemeProvider>
    </AppProvider>
  );
}
