import { Tabs } from 'expo-router';

import { C, Icon, ICONS } from '@/components/ui';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';
import { useApp } from '@/lib/store';

export default function TabLayout() {
  const { deals } = useApp();
  const promoCount = deals.now.byItem.size;

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: C.accent,
        // Disable the static render of the header on web
        // to prevent a hydration error in React Navigation.
        headerShown: useClientOnlyValue(false, true),
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Моята кошница',
          tabBarLabel: 'Кошница',
          tabBarIcon: ({ color }) => <Icon name={ICONS.basket} color={color} size={26} />,
        }}
      />
      <Tabs.Screen
        name="stores"
        options={{
          title: 'Колко струва кошницата',
          tabBarLabel: 'Магазини',
          tabBarIcon: ({ color }) => <Icon name={ICONS.store} color={color} size={26} />,
        }}
      />
      <Tabs.Screen
        name="deals"
        options={{
          title: 'Промоции от кошницата',
          tabBarLabel: 'Промоции',
          tabBarBadge: promoCount > 0 ? promoCount : undefined,
          tabBarBadgeStyle: { backgroundColor: C.promo },
          tabBarIcon: ({ color }) => <Icon name={ICONS.tag} color={color} size={26} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Настройки',
          tabBarIcon: ({ color }) => <Icon name={ICONS.settings} color={color} size={26} />,
        }}
      />
    </Tabs>
  );
}
