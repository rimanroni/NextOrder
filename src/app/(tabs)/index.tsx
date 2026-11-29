import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ArrowUpRight, Bell, Box, CheckCircle2, ClipboardList, Clock3, Package,
  ShoppingBag, XCircle,
} from 'lucide-react-native';
import {
  Card, IconBadge, InstallAppButton, LoadingState, OfflineBanner, OrderCard, SalesChart,
  ScrollScreen, SectionHeader, SyncStrip, type IconTone,
} from '@/components';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { countOrdersByStatus, getRecentOrders } from '@/database/repositories';
import { computeAnalytics, type AnalyticsPeriod } from '@/services/analytics';
import type { AnalyticsSnapshot, Order } from '@/types';
import { colors, FONT, gradients, radius, shadows, spacing, typography } from '@/theme';
import { formatMoney, initials } from '@/utils/format';

const PERIODS: { key: 'daily' | 'weekly' | 'monthly'; label: string; analytics: AnalyticsPeriod }[] = [
  { key: 'daily', label: 'Daily', analytics: 'today' },
  { key: 'weekly', label: 'Weekly', analytics: '7d' },
  { key: 'monthly', label: 'Monthly', analytics: 'month' },
];

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { activeStore, online, syncing, refresh, ordersRevision, settings, updateSetting, pendingCount, lastResult } = useApp();
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>(settings.chartPeriod);
  const storeId = activeStore?.id;
  const ordersSynced = !!activeStore?.lastSyncOrders;
  const [data, setData] = useState<{ storeId: string; stats: Record<string, number>; snapshots: Record<'daily' | 'weekly' | 'monthly', AnalyticsSnapshot> } | null>(null);
  const sequence = useRef(0);
  const storeRef = useRef(storeId);
  storeRef.current = storeId;
  const current = data?.storeId === storeId ? data : null;
  const stats = current?.stats ?? {};
  const snapshot = current?.snapshots[period] ?? null;
  const loading = !snapshot;
  const summary = { today: current?.snapshots.daily.totalSales ?? 0, weekly: current?.snapshots.weekly.totalSales ?? 0, monthly: current?.snapshots.monthly.totalSales ?? 0 };

  const loadStats = useCallback(async () => {
    const request = ++sequence.current;
    if (!storeId) return;
    const [counts, today, weekly, monthly] = await Promise.all([
      countOrdersByStatus(storeId),
      computeAnalytics(storeId, 'today'),
      computeAnalytics(storeId, '7d'),
      computeAnalytics(storeId, 'month'),
    ]);
    if (request === sequence.current && storeRef.current === storeId) setData({ storeId, stats: counts, snapshots: { daily: today, weekly, monthly } });
  }, [storeId, ordersRevision, ordersSynced]);

  useFocusEffect(useCallback(() => {
    void loadStats().catch(() => undefined);
    return () => { sequence.current++; };
  }, [loadStats]));

  const changePeriod = async (key: 'daily' | 'weekly' | 'monthly') => {
    setPeriod(key);
    await updateSetting('chartPeriod', key);
  };

  if (!activeStore) return <LoadingState label="Opening your store…" />;
  const ordersReady = !!activeStore.lastSyncOrders || Object.values(stats).some((count) => count > 0);

  return (
    <ScrollScreen refresh={() => refresh(true)} refreshing={syncing}>
      <View style={styles.header}>
        <Pressable style={styles.storeChip} onPress={() => router.push('/store-selector')}>
          <View style={styles.storeBadge}><Text style={styles.storeBadgeText}>{initials(activeStore.name)}</Text></View>
          <Text style={styles.storeName} numberOfLines={1}>{activeStore.name}</Text>
          <Text style={styles.chevron}>⌄</Text>
        </Pressable>
        <View style={styles.headerRow}>
          <View style={styles.greeting}>
            <Text style={[styles.hello, { color: theme.colors.muted }]}>Hay, {activeStore.name.split(' ')[0]} 👋</Text>
            <Text style={[styles.headline, { color: theme.colors.textStrong }]}>Manage your store{'\n'}Grow your business</Text>
          </View>
          <View style={styles.headerActions}>
            <InstallAppButton />
            <Pressable style={styles.roundBtn} onPress={() => router.push('/notifications')}>
              <Bell size={20} color={colors.primaryDark} strokeWidth={2.2} />
              <View style={styles.bellDot} />
            </Pressable>
            <Pressable onPress={() => router.push('/(tabs)/profile')}>
              <View style={styles.avatar}><Text style={styles.avatarText}>{initials(activeStore.username || activeStore.name)}</Text></View>
            </Pressable>
          </View>
        </View>
      </View>

      <OfflineBanner visible={!online} />

      <LinearGradient colors={[...theme.gradients.primaryWide]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.salesCard}>
        <View style={styles.salesTop}>
          <View>
            <Text style={styles.salesLabel}>{activeStore.lastSyncOrders ? 'Total Sales' : 'Cached Sales'} · This {period}</Text>
            <Text style={styles.salesAmount}>{ordersReady && snapshot ? formatMoney(snapshot.totalSales, activeStore.currencySymbol) : '—'}</Text>
          </View>
          <View style={styles.trendPill}>
            <ArrowUpRight size={13} color={colors.white} />
            <Text style={styles.trendText}>{syncing ? 'Syncing' : !ordersReady ? 'Not synced' : !online || lastResult?.ok === false ? 'Cached' : 'Synced'}</Text>
          </View>
        </View>
        <View style={styles.salesStats}>
          <View style={styles.salesStat}><Text style={styles.salesStatLabel}>Today</Text><Text style={styles.salesStatValue}>{ordersReady ? formatMoney(summary.today, activeStore.currencySymbol) : '—'}</Text></View>
          <View style={styles.salesStat}><Text style={styles.salesStatLabel}>Weekly</Text><Text style={styles.salesStatValue}>{ordersReady ? formatMoney(summary.weekly, activeStore.currencySymbol) : '—'}</Text></View>
          <View style={styles.salesStat}><Text style={styles.salesStatLabel}>Monthly</Text><Text style={styles.salesStatValue}>{ordersReady ? formatMoney(summary.monthly, activeStore.currencySymbol) : '—'}</Text></View>
        </View>
      </LinearGradient>

      <Card style={styles.chartCard}>
        <View style={styles.chartHeader}>
          <Text style={styles.cardTitle}>Sales Overview</Text>
          <View style={styles.periodTabs}>
            {PERIODS.map((p) => (
              <Pressable key={p.key} onPress={() => changePeriod(p.key)} style={[styles.periodTab, period === p.key && styles.periodTabActive]}>
                <Text style={[styles.periodTabText, period === p.key && styles.periodTabTextActive]}>{p.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {!ordersReady ? <View style={styles.chartWaiting}><Text style={styles.noOrdersText}>Sales data has not downloaded yet. Sync your orders to build this chart.</Text></View> : loading && !snapshot ? <LoadingState label="Building chart…" /> : (
          <SalesChart points={snapshot?.points ?? []} currencySymbol={activeStore.currencySymbol} />
        )}
      </Card>

      <SectionHeader title="Quick Actions" action="View all" onPress={() => router.push('/analytics')} />
      <View style={styles.quickGrid}>
        <QuickAction icon={ShoppingBag} tone="blue" label="Orders" onPress={() => router.push('/(tabs)/orders')} />
        <QuickAction icon={Box} tone="green" label="Inventory" onPress={() => router.push('/inventory')} />
        <QuickAction icon={Package} tone="amber" label="Products" onPress={() => router.push('/(tabs)/products')} />
        <QuickAction icon={ClipboardList} tone="violet" label="Analytics" onPress={() => router.push('/analytics')} />
      </View>

      <SectionHeader title="Order Statistics" />
      <View style={styles.statsGrid}>
        <Stat icon={Clock3} value={ordersReady ? stats.pending ?? 0 : '—'} label="Pending" tone="amber" />
        <Stat icon={ShoppingBag} value={ordersReady ? stats.processing ?? 0 : '—'} label="Processing" tone="blue" />
        <Stat icon={CheckCircle2} value={ordersReady ? stats.completed ?? 0 : '—'} label="Completed" tone="green" />
        <Stat icon={XCircle} value={ordersReady ? stats.cancelled ?? 0 : '—'} label="Cancelled" tone="red" />
      </View>

      <Card style={styles.syncFooter}>
        <SyncStrip lastSync={activeStore.lastSyncOrders} offline={!online} pending={pendingCount} scope="orders" />
      </Card>

      <SectionHeader title="Recent Orders" action="See all" onPress={() => router.push('/(tabs)/orders')} />
      <RecentOrders />
      <View style={{ height: spacing.md }} />
    </ScrollScreen>
  );
}

function QuickAction({ icon, tone, label, onPress }: { icon: any; tone: IconTone; label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.quickItem} onPress={onPress}>
      <IconBadge icon={icon} tone={tone} size={22} box={46} />
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}

function Stat({ icon, value, label, tone }: { icon: any; value: number | string; label: string; tone: IconTone }) {
  return (
    <View style={styles.statCard}>
      <IconBadge icon={icon} tone={tone} size={16} box={34} />
      <Text style={styles.statValue}>{typeof value === 'number' ? String(value).padStart(2, '0') : value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function RecentOrders() {
  const router = useRouter();
  const { activeStore, ordersRevision } = useApp();
  const storeId = activeStore?.id;
  const ordersSynced = !!activeStore?.lastSyncOrders;
  const [orders, setOrders] = useState<Order[]>([]);
  useEffect(() => {
    if (!storeId) return;
    let current = true;
    getRecentOrders(storeId, 3).then((items) => { if (current) setOrders(items); }).catch(() => undefined);
    return () => { current = false; };
  }, [storeId, ordersRevision, ordersSynced]);
  if (!orders.length) {
    return (
      <Card style={styles.noOrders}>
        <Text style={styles.noOrdersText}>{!activeStore?.lastSyncOrders ? 'Orders have not downloaded yet. Sync your store to load recent orders.' : 'No recent orders in your saved store data. Refresh to check for updates.'}</Text>
      </Card>
    );
  }
  return (
    <>
      {orders.map((order, index) => (
        <OrderCard key={order.id} order={order} index={index} compact onPress={() => router.push(`/order/${order.id}`)} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  header: { marginTop: spacing.sm },
  storeChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, backgroundColor: 'rgba(255,255,255,.9)', borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 6, marginBottom: spacing.md, ...shadows.sm },
  storeBadge: { width: 20, height: 20, borderRadius: 7, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  storeBadgeText: { fontFamily: FONT.bold, fontSize: 9, color: colors.white },
  storeName: { fontFamily: FONT.bold, fontSize: 11, color: '#2C4E63', maxWidth: 160 },
  chevron: { fontSize: 13, color: colors.muted, marginTop: -4 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  greeting: { flex: 1 },
  hello: { fontFamily: FONT.semibold, fontSize: 13, color: colors.muted },
  headline: { ...typography.h1, fontFamily: FONT.extraBold, color: colors.textStrong, marginTop: 4 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: 4 },
  roundBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.9)', alignItems: 'center', justifyContent: 'center', ...shadows.sm },
  bellDot: { position: 'absolute', top: 9, right: 10, width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF6B6B', borderWidth: 1.5, borderColor: colors.white },
  avatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white, ...shadows.sm },
  avatarText: { fontFamily: FONT.bold, fontSize: 14, color: colors.white },

  salesCard: { borderRadius: radius.xl, padding: spacing.xl, marginTop: spacing.md, ...shadows.primary },
  salesTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  salesLabel: { fontFamily: FONT.medium, fontSize: 11.5, color: 'rgba(255,255,255,.88)' },
  salesAmount: { fontFamily: FONT.extraBold, fontSize: 30, color: colors.white, marginTop: 5, letterSpacing: -1 },
  trendPill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(255,255,255,.22)', borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 6 },
  trendText: { fontFamily: FONT.bold, fontSize: 10.5, color: colors.white },
  salesStats: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  salesStat: { flex: 1, backgroundColor: 'rgba(255,255,255,.18)', borderRadius: radius.sm, padding: spacing.sm },
  salesStatLabel: { fontFamily: FONT.regular, fontSize: 9.5, color: 'rgba(255,255,255,.85)' },
  salesStatValue: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.white, marginTop: 2 },

  chartCard: { marginTop: spacing.md, paddingHorizontal: spacing.md, paddingTop: spacing.md },
  chartWaiting: { minHeight: 160, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  chartHeader: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  cardTitle: { fontFamily: FONT.bold, fontSize: 15, color: colors.text },
  periodTabs: { flexDirection: 'row', backgroundColor: colors.panel, borderRadius: radius.xs, padding: 3 },
  periodTab: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 7 },
  periodTabActive: { backgroundColor: colors.white, ...shadows.sm },
  periodTabText: { fontFamily: FONT.semibold, fontSize: 10, color: colors.muted },
  periodTabTextActive: { color: colors.primary },

  quickGrid: { flexDirection: 'row', gap: spacing.sm },
  quickItem: { flex: 1, alignItems: 'center', gap: 7, backgroundColor: colors.white, borderRadius: radius.md, paddingVertical: spacing.md, ...shadows.sm },
  quickLabel: { fontFamily: FONT.bold, fontSize: 10, color: '#35566B' },

  syncFooter: { marginTop: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  statsGrid: { flexDirection: 'row', gap: spacing.sm },
  statCard: { flex: 1, alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.md, paddingVertical: spacing.md, gap: 5, ...shadows.sm },
  statValue: { fontFamily: FONT.extraBold, fontSize: 16, color: colors.text },
  statLabel: { fontFamily: FONT.semibold, fontSize: 9, color: colors.muted, marginTop: 1 },

  noOrders: { alignItems: 'center', padding: spacing.xl },
  noOrdersText: { fontFamily: FONT.regular, fontSize: 12, color: colors.muted, textAlign: 'center' },
});
