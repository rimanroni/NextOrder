import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeBack } from '@/hooks/useSafeBack';
import {
  Activity, ArrowDownRight, ArrowUpRight, Box, CircleDollarSign, Clock3, RefreshCw, ShoppingBag, TrendingUp,
} from 'lucide-react-native';
import { Card, EmptyState, IconBadge, LoadingState, OfflineBanner, SectionHeader, SyncStrip, TopBar } from '@/components';
import { SalesChart } from '@/components/SalesChart';
import { useApp } from '@/context/AppContext';
import { useAnalytics } from '@/hooks/useData';
import type { AnalyticsPeriod } from '@/services/analytics';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';
import { compactNumber, formatDateTime, formatMoney } from '@/utils/format';

const PERIODS: { key: AnalyticsPeriod; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'month', label: 'This month' },
];

export default function AnalyticsScreen() {
  const safeBack = useSafeBack('/(tabs)');
  const { activeStore, online, ordersRefreshing, refreshOrders, pendingCount, settings, updateSetting } = useApp();
  const [period, setPeriod] = useState<AnalyticsPeriod>(() => {
    const p = settings.chartPeriod;
    return p === 'daily' ? 'today' : p === 'monthly' ? 'month' : '7d';
  });
  const { snapshot, loading, reload } = useAnalytics(period);

  const choosePeriod = (key: AnalyticsPeriod) => {
    setPeriod(key);
    const setting = key === 'today' ? 'daily' : key === 'month' ? 'monthly' : 'weekly';
    void updateSetting('chartPeriod', setting);
  };

  return (
    <View style={styles.root}>
      <TopBar
        title="Analytics"
        onBack={safeBack}
        right={
          <Pressable disabled={ordersRefreshing} onPress={async () => { await refreshOrders(true); await reload(); }} hitSlop={8}>
            <RefreshCw size={18} color={colors.primaryDark} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <OfflineBanner visible={!online} />
        <SyncStrip lastSync={activeStore?.lastSyncOrders ?? null} offline={!online} pending={pendingCount} scope="orders" />

        <Pressable style={styles.periodRow} onPress={() => {
          const index = PERIODS.findIndex((p) => p.key === period);
          choosePeriod(PERIODS[(index + 1) % PERIODS.length].key);
        }}>
          <Text style={styles.periodLabel}>{PERIODS.find((p) => p.key === period)?.label} report</Text>
          <Text style={styles.periodHint}>Tap to change</Text>
        </Pressable>
        <View style={styles.periodChips}>
          {PERIODS.map((p) => (
            <Pressable key={p.key} onPress={() => choosePeriod(p.key)} style={[styles.chip, period === p.key && styles.chipActive]}>
              <Text style={[styles.chipText, period === p.key && styles.chipTextActive]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>

        {!activeStore?.lastSyncOrders && !snapshot?.totalOrders && !snapshot?.cancelledOrders ? (
          <EmptyState icon={TrendingUp} title="Sales data not loaded yet" message="Analytics will appear after orders download. Your store's sales totals are not available yet." actionLabel="Sync orders" actionLoading={ordersRefreshing} onAction={() => { void refreshOrders(true); }} />
        ) : loading && !snapshot ? <LoadingState label="Computing analytics…" /> : snapshot && (
          <>
            <Card style={styles.salesCard}>
              <View style={styles.salesHead}>
                <View>
                  <Text style={styles.salesLabel}>Gross sales</Text>
                  <Text style={styles.salesValue}>{formatMoney(snapshot.totalSales, activeStore?.currencySymbol)}</Text>
                </View>
                <IconBadge icon={TrendingUp} tone="cyan" size={20} />
              </View>
              <SalesChart points={snapshot.points} currencySymbol={activeStore?.currencySymbol} />
              <Text style={styles.cacheNote}>
                Based on {snapshot.totalOrders} orders cached on this device · {formatDateTime(snapshot.computedAt)}
              </Text>
            </Card>

            <View style={styles.grid}>
              <MetricCard icon={CircleDollarSign} tone="blue" label="Net sales" value={formatMoney(snapshot.netSales, activeStore?.currencySymbol)} />
              <MetricCard icon={ShoppingBag} tone="green" label="Orders" value={String(snapshot.totalOrders)} />
              <MetricCard icon={Activity} tone="violet" label="Avg. order" value={formatMoney(snapshot.averageOrderValue, activeStore?.currencySymbol)} />
              <MetricCard icon={Box} tone="amber" label="Items sold" value={compactNumber(snapshot.productsSold)} />
            </View>

            <SectionHeader title="Order pipeline" />
            <Card>
              <StatusRow icon={Clock3} color={colors.warning} bg={colors.warningBg} label="Pending" value={snapshot.pendingOrders} total={snapshot.totalOrders} />
              <StatusRow icon={ArrowUpRight} color={colors.success} bg={colors.successBg} label="Completed" value={snapshot.completedOrders} total={snapshot.totalOrders} />
              <StatusRow icon={ArrowDownRight} color={colors.danger} bg={colors.dangerBg} label="Cancelled" value={snapshot.cancelledOrders} total={snapshot.totalOrders} />
            </Card>

            <SectionHeader title="Top products" />
            <Card padded={false}>
              {snapshot.topProducts.map((product, index) => (
                <View key={`${product.name}-${index}`} style={styles.productRow}>
                  <View style={[styles.rank, index === 0 && styles.rankFirst]}>
                    <Text style={styles.rankText}>{index + 1}</Text>
                  </View>
                  <View style={styles.productInfo}>
                    <Text style={styles.productName} numberOfLines={1}>{product.name}</Text>
                    <Text style={styles.productMeta}>{product.quantity} units sold</Text>
                  </View>
                  <Text style={styles.productRevenue}>{formatMoney(product.revenue, activeStore?.currencySymbol)}</Text>
                </View>
              ))}
              {snapshot.topProducts.length === 0 && (
                <Text style={styles.emptyText}>No product sales in this period yet.</Text>
              )}
            </Card>

            <Text style={styles.disclaimer}>
              Analytics are calculated from orders stored locally on this device. Sync to include the latest WooCommerce orders.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function MetricCard({ icon: Icon, tone, label, value }: { icon: any; tone: 'blue' | 'green' | 'violet' | 'amber'; label: string; value: string }) {
  const gradient = tone === 'blue' ? colors.infoBg : tone === 'green' ? colors.successBg : tone === 'violet' ? colors.violetBg : colors.warningBg;
  const color = tone === 'blue' ? colors.info : tone === 'green' ? colors.success : tone === 'violet' ? colors.violet : colors.warning;
  return (
    <View style={styles.metric}>
      <View style={[styles.metricIcon, { backgroundColor: gradient }]}><Icon size={16} color={color} /></View>
      <Text style={styles.metricValue} numberOfLines={1}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function StatusRow({ icon: Icon, color, bg, label, value, total }: { icon: any; color: string; bg: string; label: string; value: number; total: number }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <View style={styles.statusRow}>
      <View style={[styles.statusIcon, { backgroundColor: bg }]}><Icon size={15} color={color} /></View>
      <View style={styles.statusBody}>
        <View style={styles.statusTop}>
          <Text style={styles.statusLabel}>{label}</Text>
          <Text style={styles.statusValue}>{value} · {pct}%</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },
  periodRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.sm },
  periodLabel: { fontFamily: FONT.extraBold, fontSize: 19, color: colors.text },
  periodHint: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted },
  periodChips: { flexDirection: 'row', gap: 7, marginTop: spacing.md, marginBottom: spacing.md },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colors.white },
  chipActive: { backgroundColor: colors.primary },
  chipText: { fontFamily: FONT.semibold, fontSize: 10.5, color: colors.muted },
  chipTextActive: { color: colors.white },

  salesCard: { paddingBottom: spacing.md },
  salesHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  salesLabel: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted },
  salesValue: { ...typography.amount, fontFamily: FONT.extraBold, color: colors.textStrong, marginTop: 3 },
  cacheNote: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.muted, marginTop: spacing.sm, textAlign: 'center' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  metric: { width: '48%', backgroundColor: colors.white, borderRadius: radius.md, padding: spacing.md, ...shadows.sm },
  metricIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontFamily: FONT.extraBold, fontSize: 15, color: colors.textStrong, marginTop: 7 },
  metricLabel: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.muted, marginTop: 2 },

  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  statusIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  statusBody: { flex: 1 },
  statusTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  statusLabel: { fontFamily: FONT.semibold, fontSize: 11, color: colors.text },
  statusValue: { fontFamily: FONT.bold, fontSize: 10.5, color: colors.muted },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.divider, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },

  productRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rank: { width: 26, height: 26, borderRadius: 8, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  rankFirst: { backgroundColor: colors.primary },
  rankText: { fontFamily: FONT.bold, fontSize: 11, color: colors.primaryDark },
  productInfo: { flex: 1, minWidth: 0 },
  productName: { fontFamily: FONT.semibold, fontSize: 11.5, color: colors.text },
  productMeta: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  productRevenue: { fontFamily: FONT.bold, fontSize: 11, color: colors.text },
  emptyText: { padding: spacing.md, fontFamily: FONT.regular, fontSize: 11, color: colors.muted, textAlign: 'center' },
  disclaimer: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, textAlign: 'center', marginTop: spacing.xl, lineHeight: 15 },
});
