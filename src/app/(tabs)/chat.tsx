import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowUpRight, CircleHelp, Copy, MessageCircle, Phone, PlugZap, Truck, Users,
} from 'lucide-react-native';
import { Button, Card, IconBadge, OfflineBanner, SectionHeader, SyncStrip, useDialog } from '@/components';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { getCourierConfigs, getRecentOrders } from '@/database/repositories';
import { copyText } from '@/services/export';
import { colors, FONT, radius, spacing, typography } from '@/theme';
import { formatDate, initials, whatsappUrl } from '@/utils/format';
import type { Order } from '@/types';

export default function ChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { activeStore, online, pendingCount, ordersRevision, ordersRefreshing, refreshOrders } = useApp();
  const { showAlert } = useDialog();
  const storeId = activeStore?.id;
  const ordersSynced = !!activeStore?.lastSyncOrders;
  const [recent, setRecent] = useState<Order[]>([]);
  const [couriers, setCouriers] = useState<{ provider: string; enabled: boolean }[]>([]);

  useEffect(() => {
    if (!storeId) return;
    let current = true;
    getRecentOrders(storeId, 6).then((items) => { if (current) setRecent(items); }).catch(() => undefined);
    return () => { current = false; };
  }, [storeId, ordersRevision, ordersSynced]);
  useEffect(() => {
    if (!storeId) return;
    let current = true;
    getCourierConfigs(storeId).then((items) => { if (current) setCouriers(items); }).catch(() => undefined);
    return () => { current = false; };
  }, [storeId]);

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, 8) + spacing.md }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.head}>
        <Text style={[styles.title, { color: theme.colors.textStrong }]}>Messages</Text>
        <Text style={[styles.subtitle, { color: theme.colors.muted }]}>Contact customers and track courier updates</Text>
      </View>

      <OfflineBanner visible={!online} />
      <SyncStrip lastSync={activeStore?.lastSyncOrders ?? null} offline={!online} pending={pendingCount} scope="orders" />

      <Card style={styles.archCard}>
        <View style={styles.archTop}>
          <IconBadge icon={PlugZap} tone="violet" size={20} />
          <View style={styles.archText}>
            <Text style={styles.archTitle}>Messaging architecture</Text>
            <Text style={styles.archSub}>Call and WhatsApp shortcuts</Text>
          </View>
        </View>
        <View style={styles.archRow}>
          <Users size={15} color={colors.primary} />
          <Text style={styles.archRowText}>Customer chat: use Call or WhatsApp below. Message history is not stored centrally.</Text>
        </View>
        <View style={styles.archRow}>
          <Truck size={15} color={colors.warning} />
          <Text style={styles.archRowText}>Courier integration is optional ({couriers.length ? couriers.map((c) => c.provider).join(', ') : 'none configured'}).</Text>
        </View>
        <Pressable onPress={() => router.push('/settings/courier')} style={styles.archLink}>
          <Text style={[styles.archLinkText, { color: theme.colors.primaryDark }]}>Configure Steadfast, Pathao & RedX couriers</Text>
          <ArrowUpRight size={14} color={theme.colors.primary} />
        </Pressable>
      </Card>

      <SectionHeader title="Recent customers" action="All orders" onPress={() => router.push('/(tabs)/orders')} />
      {recent.length === 0 ? (
        <Card style={styles.emptyCard}>
          <CircleHelp size={20} color={colors.muted} />
          <Text style={styles.emptyText}>{!activeStore?.lastSyncOrders ? 'Order data has not downloaded yet. Sync your store to load customer contact shortcuts.' : 'No recent customers in your saved orders. Refresh to check your store.'}</Text>
          <Button title={ordersRefreshing ? 'Refreshing orders…' : 'Sync orders'} variant="secondary" loading={ordersRefreshing} onPress={() => { void refreshOrders(true).catch((error: unknown) => showAlert('Could not refresh orders', error instanceof Error ? error.message : 'Please try again.')); }} />
        </Card>
      ) : recent.map((order) => (
        <Card key={order.id} style={styles.customerCard}>
          <View style={styles.customerTop}>
            <View style={styles.customerAvatar}><Text style={styles.customerInitials}>{initials(order.customerName)}</Text></View>
            <View style={styles.customerInfo}>
              <Text style={styles.customerName} numberOfLines={1}>{order.customerName}</Text>
              <Text style={styles.customerMeta}>{order.number} · {formatDate(order.dateCreated)}</Text>
            </View>
            <Pressable onPress={() => router.push(`/order/${order.id}`)} style={styles.viewBtn}>
              <Text style={styles.viewBtnText}>View</Text>
            </Pressable>
          </View>
          {!!order.customerPhone && (
            <View style={styles.actions}>
              <Pressable style={styles.action} onPress={() => Linking.openURL(`tel:${order.customerPhone}`)}>
                <Phone size={13} color={colors.primary} /><Text style={styles.actionText}>Call</Text>
              </Pressable>
              <Pressable
                style={styles.action}
                onPress={() => {
                  const url = whatsappUrl(order.customerPhone);
                  if (url) void Linking.openURL(url);
                }}
              >
                <MessageCircle size={13} color={colors.primary} /><Text style={styles.actionText}>WhatsApp</Text>
              </Pressable>
              <Pressable style={styles.action} onPress={() => copyText(order.customerPhone)}>
                <Copy size={13} color={colors.primary} /><Text style={styles.actionText}>Copy</Text>
              </Pressable>
            </View>
          )}
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: 140 },
  head: { marginBottom: spacing.md },
  title: { ...typography.h1, fontFamily: FONT.extraBold },
  subtitle: { fontFamily: FONT.regular, fontSize: 11.5, color: colors.muted, marginTop: 2 },

  archCard: { backgroundColor: colors.panel, marginBottom: spacing.sm },
  archTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  archText: { flex: 1 },
  archTitle: { fontFamily: FONT.bold, fontSize: 13, color: colors.text },
  archSub: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  archRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', paddingVertical: 7 },
  archRowText: { flex: 1, fontFamily: FONT.regular, fontSize: 10.5, color: '#4B6B80', lineHeight: 15 },
  archLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  archLinkText: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark },

  emptyCard: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl },
  emptyText: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, textAlign: 'center', lineHeight: 16 },
  customerCard: { marginBottom: spacing.sm },
  customerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  customerAvatar: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.sky, alignItems: 'center', justifyContent: 'center' },
  customerInitials: { fontFamily: FONT.bold, fontSize: 12, color: colors.primaryDark },
  customerInfo: { flex: 1, minWidth: 0 },
  customerName: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text },
  customerMeta: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  viewBtn: { backgroundColor: colors.panel, borderRadius: radius.xs, paddingHorizontal: 11, paddingVertical: 7 },
  viewBtnText: { fontFamily: FONT.bold, fontSize: 10, color: colors.primary },
  actions: { flexDirection: 'row', gap: 6, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: colors.panel, borderRadius: radius.xs, paddingVertical: 8 },
  actionText: { fontFamily: FONT.bold, fontSize: 10, color: colors.primaryDark },
});
