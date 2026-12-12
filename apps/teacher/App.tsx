import { ROLE_LABELS } from '@coaching/types';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';
import { api } from './src/api';

// Minimal shell. Sign-in, today's classes, attendance and homework checking come in the mobile milestone.
export default function App() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Coaching Teacher</Text>
      <Text style={styles.subtitle}>For: {ROLE_LABELS.teacher}</Text>
      <Text style={styles.muted}>API: {api.baseUrl}</Text>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 24, fontWeight: '600' },
  subtitle: { fontSize: 16 },
  muted: { fontSize: 12, color: '#64748b' },
});
