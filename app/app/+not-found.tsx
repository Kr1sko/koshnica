import { Link, Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { C } from '@/components/ui';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Няма такава страница' }} />
      <View style={styles.container}>
        <Text style={styles.title}>Тази страница не съществува.</Text>
        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>Към кошницата</Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: C.bg },
  title: { fontSize: 18, fontWeight: '700', color: C.text },
  link: { marginTop: 15, paddingVertical: 15 },
  linkText: { fontSize: 15, color: C.accent },
});
