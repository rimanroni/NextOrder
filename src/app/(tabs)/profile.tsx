import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Bell, Check, ChevronRight, Database, Globe, KeyRound, LogOut, Package, Palette,
  ShieldCheck, ShoppingBag, Store, Truck, Users, Webhook, Wifi, WifiOff,
} from 'lucide-react-native';
import { Card, IconBadge, OfflineBanner, SyncStrip, useDialog, useHapticFeedback } from '@/components';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';
import { formatDate, initials, relativeTime } from '@/utils/format';
import { maskSecret } from '@/utils/url';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme, themes, themeId, setThemeId } = useTheme();
  const feedback = useHapticFeedback();
  const { activeStore, stores, online, pendingCount, disconnectStore } = useApp();
  const { showConfirm } = useDialog();

  const confirmDisconnect = () => {
    if (!activeStore) return;
    showConfirm(
      'Disconnect store?',
      'Your saved credentials for this store will be removed from this device. You can reconnect any time. Cached data is kept until you choose to delete it in Storage.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await disconnectStore(activeStore.id, false);
            if (stores.length <= 1) router.replace('/connect');
          },
        },
      ],
    );
  };

  if (!activeStore) {
    return (
      <View style={styles.centered}>
        <Text style={styles.centeredText}>No store connected.</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, 8) + spacing.md }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.hero}>
        <View style={[styles.avatar, { backgroundColor: theme.colors.primary }]}><Text style={styles.avatarText}>{initials(activeStore.name)}</Text></View>
        <View style={styles.heroText}>
          <Text style={[styles.heroName, { color: theme.colors.textStrong }]} numberOfLines={1}>{activeStore.name}</Text>
          <Text style={[styles.heroUrl, { color: theme.colors.muted }]} numberOfLines={1}>{activeStore.siteUrl.replace(/^https?:\/\//, '')}</Text>
          <View style={styles.heroBadges}>
            <View style={[styles.heroBadge, { backgroundColor: online ? theme.colors.successBg : theme.colors.warningBg }]}>
              {online ? <Wifi size={11} color={theme.colors.success} /> : <WifiOff size={11} color={theme.colors.warning} />}
              <Text style={[styles.heroBadgeText, { color: online ? theme.colors.success : theme.colors.warning }]}>
                {online ? 'Online' : 'Offline'}
              </Text>
            </View>
            <View style={[styles.heroBadge, { backgroundColor: theme.colors.surface }]}>
              <Text style={[styles.heroBadgeText, { color: theme.colors.muted }]}>{stores.length} store{stores.length > 1 ? 's' : ''}</Text>
            </View>
          </View>
        </View>
      </View>

      <OfflineBanner visible={!online} />
      <SyncStrip lastSync={activeStore.lastSyncOrders} offline={!online} pending={pendingCount} />

      <Card style={styles.infoCard}>
        <InfoRow icon={Globe} label="Store URL" value={activeStore.siteUrl.replace(/^https?:\/\//, '')} />
        <InfoRow icon={KeyRound} label="Login" value={activeStore.username || 'Not set'} />
        <InfoRow icon={ShieldCheck} label="Webhook secret" value={maskSecret(activeStore.bridgeSecret)} />
        <InfoRow icon={Database} label="Connected" value={formatDate(activeStore.createdAt)} />
        <InfoRow icon={Package} label="Last data refresh" value={relativeTime(activeStore.lastSyncOrders)} last />
      </Card>

      <Text style={[styles.sectionTitle, { color: theme.colors.textStrong }]}>App Theme ({themes.length})</Text>
      <Card style={styles.themeCard}>
        <View style={styles.themeHeader}>
          <IconBadge icon={Palette} tone="violet" size={16} box={32} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.themeHeaderTitle, { color: theme.colors.textStrong }]}>{theme.name}</Text>
            <Text style={[styles.themeHeaderSub, { color: theme.colors.muted }]}>{theme.isDark ? 'Dark theme' : 'Light theme'} · tap to preview instantly</Text>
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeList}>
          {themes.map((item) => {
            const selected = item.id === themeId;
            return (
              <Pressable
                key={item.id}
                onPress={() => { feedback(); setThemeId(item.id); }}
                style={({ pressed }) => [
                  styles.themeSwatch,
                  {
                    backgroundColor: item.colors.surface,
                    borderColor: selected ? theme.colors.primary : theme.colors.border,
                    borderWidth: selected ? 2 : 1,
                  },
                  pressed && { transform: [{ scale: 0.94 }] },
                ]}
              >
                <View style={styles.swatchDots}>
                  <View style={[styles.swatchDot, { backgroundColor: item.preview[0] }]} />
                  <View style={[styles.swatchDot, { backgroundColor: item.preview[1] }]} />
                  <View style={[styles.swatchDot, { backgroundColor: item.preview[2], borderWidth: 1, borderColor: 'rgba(128,128,128,0.25)' }]} />
                </View>
                <Text style={[styles.swatchName, { color: item.colors.text }]} numberOfLines={1}>{item.name}</Text>
                {selected && (
                  <View style={[styles.swatchCheck, { backgroundColor: theme.colors.primary }]}>
                    <Check size={10} color="#FFFFFF" strokeWidth={3} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </Card>

      <Text style={[styles.sectionTitle, { color: theme.colors.textStrong }]}>Manage</Text>
      <Card padded={false} style={styles.menuCard}>
        <MenuRow icon={Truck} tone="green" label="Courier setup" value="Steadfast, Pathao & RedX" onPress={() => router.push('/settings/courier')} />
        <MenuRow icon={Store} tone="blue" label="Switch store" value={`${stores.length} connected`} onPress={() => router.push('/store-selector')} />
        <MenuRow icon={ShoppingBag} tone="green" label="All orders" onPress={() => router.push('/(tabs)/orders')} />
        <MenuRow icon={Package} tone="amber" label="Inventory" onPress={() => router.push('/inventory')} />
        <MenuRow icon={Users} tone="violet" label="Customers" onPress={() => router.push('/customers')} />
        <MenuRow icon={Webhook} tone="cyan" label="Real-time notifications" value="Optional push service" onPress={() => router.push('/settings/webhook')} last />
      </Card>

      <Text style={[styles.sectionTitle, { color: theme.colors.textStrong }]}>Preferences</Text>
      <Card padded={false} style={styles.menuCard}>
        <MenuRow icon={Bell} tone="pink" label="Notifications" onPress={() => router.push('/settings/notifications')} />
        <MenuRow icon={ShieldCheck} tone="blue" label="Security & credentials" onPress={() => router.push('/settings/security')} />
        <MenuRow icon={Database} tone="green" label="Storage & data" onPress={() => router.push('/settings/storage')} />
        <MenuRow icon={Globe} tone="violet" label="All settings" last onPress={() => router.push('/settings')} />
      </Card>

      <Pressable onPress={confirmDisconnect} style={styles.disconnect}>
        <LogOut size={17} color={colors.danger} />
        <Text style={styles.disconnectText}>Disconnect this store</Text>
      </Pressable>

      <View style={styles.footer}>
        <Text style={styles.footerTitle}>NextOrder · local-first</Text>
        <Text style={styles.footerText}>
          Orders, products and customer details are cached on this device. Credentials use a separate secure storage layer.
        </Text>
      </View>
    </ScrollView>
  );
}

function InfoRow({ icon: Icon, label, value, last }: { icon: any; label: string; value: string; last?: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={[styles.infoRow, { borderBottomColor: theme.colors.divider }, last && styles.infoRowLast]}>
      <Icon size={15} color={theme.colors.primary} />
      <Text style={[styles.infoLabel, { color: theme.colors.muted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: theme.colors.text }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function MenuRow({ icon: Icon, tone, label, value, onPress, last }: {
  icon: any; tone: any; label: string; value?: string; onPress: () => void; last?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.menuRow, { borderBottomColor: theme.colors.divider }, last && styles.menuRowLast, pressed && { opacity: 0.7 }]}>
      <IconBadge icon={Icon} tone={tone} size={17} box={36} />
      <View style={styles.menuText}>
        <Text style={[styles.menuLabel, { color: theme.colors.text }]}>{label}</Text>
        {!!value && <Text style={[styles.menuValue, { color: theme.colors.muted }]}>{value}</Text>}
      </View>
      <ChevronRight size={17} color={theme.colors.mutedLight} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: 140 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  centeredText: { fontFamily: FONT.medium, fontSize: 13, color: colors.muted },

  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  avatar: { width: 62, height: 62, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white, ...shadows.md },
  avatarText: { fontFamily: FONT.extraBold, fontSize: 20, color: colors.white },
  heroText: { flex: 1, minWidth: 0 },
  heroName: { ...typography.h2, fontFamily: FONT.extraBold, color: colors.textStrong },
  heroUrl: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, marginTop: 2 },
  heroBadges: { flexDirection: 'row', gap: 6, marginTop: 7 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.white, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 4, ...shadows.sm },
  heroBadgeText: { fontFamily: FONT.bold, fontSize: 9.5, color: colors.muted },

  infoCard: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, marginBottom: spacing.sm },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { fontFamily: FONT.medium, fontSize: 11, color: colors.muted, width: 110 },
  infoValue: { flex: 1, fontFamily: FONT.semibold, fontSize: 11, color: colors.text, textAlign: 'right' },

  sectionTitle: { fontFamily: FONT.bold, fontSize: 13, color: colors.text, marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: 3 },
  themeCard: { padding: spacing.md, gap: spacing.md },
  themeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  themeHeaderTitle: { fontFamily: FONT.bold, fontSize: 13 },
  themeHeaderSub: { fontFamily: FONT.regular, fontSize: 10.5 },
  themeList: { gap: spacing.sm, paddingVertical: 2 },
  themeSwatch: { width: 92, padding: spacing.sm, borderRadius: radius.md, alignItems: 'center', gap: 6, position: 'relative' },
  swatchDots: { flexDirection: 'row', gap: 4 },
  swatchDot: { width: 16, height: 16, borderRadius: 8 },
  swatchName: { fontFamily: FONT.semibold, fontSize: 10.5, textAlign: 'center' },
  swatchCheck: { position: 'absolute', top: 5, right: 5, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  menuCard: { overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.divider },
  menuRowLast: { borderBottomWidth: 0 },
  menuText: { flex: 1 },
  menuLabel: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text },
  menuValue: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },

  disconnect: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.dangerBg, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.lg },
  disconnectText: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.danger },
  footer: { alignItems: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.md },
  footerTitle: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.text },
  footerText: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, textAlign: 'center', lineHeight: 15, marginTop: 5 },
});
