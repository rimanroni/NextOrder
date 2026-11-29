import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, Plus, Store, Trash2, Wifi, WifiOff } from 'lucide-react-native';
import { Card, IconBadge, TopBar, useDialog } from '@/components';
import { useApp } from '@/context/AppContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';
import { formatDate, initials, relativeTime } from '@/utils/format';

export default function StoreSelectorScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/(tabs)');
  const { stores, activeStore, switchStore, disconnectStore, online } = useApp();
  const { showConfirm } = useDialog();

  const removeStore = (id: string, name: string) => {
    const finish = async (removeData: boolean) => {
      await disconnectStore(id, removeData);
      if (stores.length <= 1) router.replace('/connect');
    };
    showConfirm(
      'Remove store?',
      `${name} will be disconnected and its credentials deleted from this device. Choose whether to also delete its cached orders and products.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove credentials only',
          onPress: () => finish(false),
        },
        {
          text: 'Remove everything',
          style: 'destructive',
          onPress: () => finish(true),
        },
      ],
    );
  };

  return (
    <View style={styles.root}>
      <TopBar
        title="Switch store"
        onBack={safeBack}
        right={
          <Pressable onPress={() => router.push('/connect')} hitSlop={8}>
            <Plus size={20} color={colors.primaryDark} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          Each store has its own orders, products and credentials. App preferences apply across stores.
        </Text>

        {stores.map((store) => {
          const active = store.id === activeStore?.id;
          return (
            <Card key={store.id} style={[styles.storeCard, active && styles.storeCardActive]}>
              <View style={styles.storeTop}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{initials(store.name)}</Text></View>
                <View style={styles.storeInfo}>
                  <Text style={styles.storeName} numberOfLines={1}>{store.name}</Text>
                  <Text style={styles.storeUrl} numberOfLines={1}>{store.siteUrl.replace(/^https?:\/\//, '')}</Text>
                </View>
                {active && (
                  <View style={styles.activePill}>
                    <Check size={12} color={colors.white} strokeWidth={3} />
                    <Text style={styles.activePillText}>Active</Text>
                  </View>
                )}
              </View>

              <View style={styles.meta}>
                <View style={styles.metaItem}>
                  {online ? <Wifi size={12} color={colors.success} /> : <WifiOff size={12} color={colors.warning} />}
                  <Text style={styles.metaText}>{online ? 'Online' : 'Offline'}</Text>
                </View>
                <Text style={styles.metaText}>Last sync {relativeTime(store.lastSyncOrders).toLowerCase()}</Text>
                <Text style={styles.metaText}>Added {formatDate(store.createdAt)}</Text>
              </View>

              <View style={styles.actions}>
                <Pressable
                  onPress={async () => {
                    try {
                      await switchStore(store.id);
                      safeBack();
                    } catch (error: unknown) {
                      showConfirm('Reconnect this store', error instanceof Error ? error.message : 'Saved credentials are unavailable.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Reconnect', onPress: () => router.push({ pathname: '/connect', params: { url: store.siteUrl, username: store.username || '' } }) },
                      ]);
                    }
                  }}
                  style={[styles.button, active && styles.buttonActive]}
                  disabled={active}
                >
                  <Text style={[styles.buttonText, active && styles.buttonTextActive]}>
                    {active ? 'Currently active' : 'Use this store'}
                  </Text>
                </Pressable>
                <Pressable onPress={() => removeStore(store.id, store.name)} style={styles.removeButton} hitSlop={8}>
                  <Trash2 size={16} color={colors.danger} />
                </Pressable>
              </View>
            </Card>
          );
        })}

        {stores.length === 0 && (
          <Card style={styles.empty}>
            <IconBadge icon={Store} tone="blue" size={22} />
            <Text style={styles.emptyTitle}>No stores connected</Text>
            <Text style={styles.emptyText}>Connect your WooCommerce store to start managing orders on this device.</Text>
          </Card>
        )}

        <Pressable onPress={() => router.push('/connect')} style={styles.addStore}>
          <Plus size={18} color={colors.primaryDark} />
          <Text style={styles.addStoreText}>Connect another store</Text>
        </Pressable>

        <Text style={styles.footer}>
          Credentials are saved securely on this device, one entry per store. Disconnecting removes that store’s saved credentials.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },
  intro: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, lineHeight: 16, marginBottom: spacing.md },
  storeCard: { marginBottom: spacing.sm },
  storeCardActive: { borderColor: colors.primary, borderWidth: 1.5 },
  storeTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 46, height: 46, borderRadius: 15, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: FONT.bold, fontSize: 14, color: colors.white },
  storeInfo: { flex: 1, minWidth: 0 },
  storeName: { ...typography.h3, fontFamily: FONT.bold, color: colors.textStrong },
  storeUrl: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  activePill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 4 },
  activePillText: { fontFamily: FONT.bold, fontSize: 9, color: colors.white },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.muted },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  button: { flex: 1, backgroundColor: colors.sky, borderRadius: radius.sm, paddingVertical: 11, alignItems: 'center' },
  buttonActive: { backgroundColor: colors.panel },
  buttonText: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark },
  buttonTextActive: { color: colors.muted },
  removeButton: { width: 42, borderRadius: radius.sm, backgroundColor: colors.dangerBg, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: spacing.xl },
  emptyTitle: { fontFamily: FONT.bold, fontSize: 14, color: colors.text, marginTop: spacing.md },
  emptyText: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 5 },
  addStore: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.white, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md, ...shadows.sm },
  addStoreText: { fontFamily: FONT.bold, fontSize: 12, color: colors.primaryDark },
  footer: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, textAlign: 'center', marginTop: spacing.lg, lineHeight: 15 },
});
