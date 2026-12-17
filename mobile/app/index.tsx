import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { colors, glow, radii } from '../src/theme';

/**
 * Sitio web de Bara Bara. El mapa 3D, el modo repartidor y el rastreo en vivo ya funcionan en la web
 * desde el celular (GPS del navegador); la app los abre ahí mientras llega la versión nativa.
 */
const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? 'https://bara-bara-j5cs.vercel.app').replace(/\/+$/, '');

const LINKS = [
  { path: '/mapa', title: 'Mapa de tu colonia', body: 'Ventas, rentas, intercambios, chambas y repartidores en 3D. Zonas aproximadas, nunca domicilios.', critical: true },
  { path: '/repartidor', title: 'Modo repartidor', body: 'Ponte en línea, acepta entregas cerca y comparte tu recorrido solo mientras vas en camino.', critical: false },
  { path: '/mensajes', title: 'Mis chats y entregas', body: 'Cierra tratos, pide repartidor y sigue el pedido en vivo.', critical: false },
] as const;

export default function Home() {
  const open = (path: string) => void Linking.openURL(`${SITE_URL}${path}`);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Bara Bara' }} />
      <Text style={styles.kicker}>BARA BARA</Text>
      <Text style={styles.title}>Tu colonia, en el mapa</Text>
      {LINKS.map((l) => (
        <Pressable
          key={l.path}
          accessibilityRole="link"
          accessibilityHint="Se abre en el navegador"
          onPress={() => open(l.path)}
          style={({ pressed }) => [glow.card, styles.card, l.critical && styles.critical, pressed && styles.pressed]}
        >
          <Text style={styles.cardTitle}>{l.title}</Text>
          <Text style={styles.body}>{l.body}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 16, justifyContent: 'center', gap: 12 },
  kicker: { color: colors.violet, fontWeight: '700', letterSpacing: 1.2, fontSize: 12 },
  title: { color: colors.text, fontWeight: '900', fontSize: 26, marginBottom: 4 },
  card: { padding: 18, gap: 6, minHeight: 44 },
  critical: { borderColor: colors.bolt, borderRadius: radii.md },
  pressed: { opacity: 0.8 },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 18 },
  body: { color: colors.textMuted, fontSize: 15 },
});
