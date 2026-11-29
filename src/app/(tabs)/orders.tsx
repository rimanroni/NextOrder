import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowUp, Check, Download, ListFilter } from 'lucide-react-native';
import { EmptyState, LoadingState, OfflineBanner, SearchField, SyncStrip, WarningBanner, useDialog, useHapticFeedback } from '@/components';
import { OrderCard } from '@/components/cards';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { useOrders } from '@/hooks/useData';
import { getOrdersSince } from '@/database/repositories';
import { changeOrderStatus } from '@/services/actions';
import { shareOrdersCsv } from '@/services/export';
import { detectDuplicate } from '@/utils/duplicate';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';
import { type Order } from '@/types';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'processing', label: 'Processing' },
  { key: 'on-hold', label: 'On Hold' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

export default function OrdersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { activeStore, online, ordersRefreshing, ordersRevision, refreshOrders, pendingCount, refreshPendingCount } = useApp();
  const { showAlert, showConfirm } = useDialog();
  const feedback = useHapticFeedback();
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [status, setStatus] = useState('all');
  const [limit, setLimit] = useState(25);
  const { orders, total, loading, error, reload } = useOrders({ status, search: deferredSearch, limit });
  const needsFirstSync = !activeStore?.lastSyncOrders;
  const [recent, setRecent] = useState<Order[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkMode, setBulkMode] = useState(false);
  const listRef = useRef<FlatList<Order>>(null);
  const nearTop = useRef(true);
  const previousHead = useRef<{ key: string; id: number; date: number } | null>(null);
  const [newOrdersAvailable, setNewOrdersAvailable] = useState(false);
  const storeId = activeStore?.id;

  useEffect(() => {
    setSelected(new Set());
    setBulkMode(false);
  }, [activeStore?.id]);
  useEffect(() => { setLimit(25); setNewOrdersAvailable(false); previousHead.current = null; }, [storeId, deferredSearch, status]);

  useEffect(() => {
    if (!storeId) return;
    let current = true;
    getOrdersSince(storeId, Date.now() - 30 * 24 * 60 * 60 * 1000).then((items) => { if (current) setRecent(items); }).catch(() => undefined);
    return () => { current = false; };
  }, [storeId, ordersRevision]);

  useEffect(() => {
    const first = orders[0];
    if (!first) return;
    const key = JSON.stringify([storeId, status, deferredSearch]);
    const previous = previousHead.current;
    if (previous?.key === key && previous.id !== first.id && first.dateCreated >= previous.date && !nearTop.current) setNewOrdersAvailable(true);
    previousHead.current = { key, id: first.id, date: first.dateCreated };
  }, [orders, storeId, status, deferredSearch]);

  const duplicateIds = useMemo(() => {
    const ids = new Set<number>();
    for (const order of orders) {
      if (detectDuplicate(order, recent)) ids.add(order.id);
    }
    return ids;
  }, [orders, recent]);

  const toggleSelect = useCallback((id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const openOrder = useCallback((id: number) => router.push(`/order/${id}`), [router]);

  const runBulk = (newStatus: string) => {
    if (!activeStore || selected.size === 0) return;
    showConfirm(
      `Update ${selected.size} order${selected.size > 1 ? 's' : ''}?`,
      `This will change their status to ${newStatus}. Changes are saved locally first and synced when possible.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: 'destructive',
          onPress: async () => {
            await Promise.all([...selected].map((id) => changeOrderStatus(activeStore.id, id, newStatus)));
            await refreshPendingCount();
            feedback('success');
            setSelected(new Set());
            setBulkMode(false);
            await reload();
          },
        },
      ],
    );
  };

  const renderItem = useCallback(({ item, index }: { item: Order; index: number }) => (
    <OrderListRow order={item} index={index} bulkMode={bulkMode} selected={selected.has(item.id)} duplicate={duplicateIds.has(item.id)} onSelect={toggleSelect} onOpen={openOrder} />
  ), [bulkMode, selected, duplicateIds, toggleSelect, openOrder]);

  const showLatest = () => {
    setSearch('');
    setStatus('all');
    setLimit(25);
    setNewOrdersAvailable(false);
    nearTop.current = true;
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.head, { paddingTop: Math.max(insets.top, 8) + spacing.md, backgroundColor: theme.colors.background }]}>
        <View style={styles.titleRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: theme.colors.textStrong }]}>Orders</Text>
            <Text style={[styles.subtitle, { color: theme.colors.muted }]}>{needsFirstSync ? total ? `${total} downloaded · loading history` : 'Waiting for the first order sync' : `${total} on this device`}</Text>
          </View>
          <View style={styles.headActions}>
            <Pressable style={[styles.iconBtn, { backgroundColor: bulkMode ? theme.colors.primary : theme.colors.surface }]} onPress={() => setBulkMode((v) => !v)}>
              <ListFilter size={18} color={bulkMode ? '#FFFFFF' : theme.colors.primaryDark} />
            </Pressable>
            <Pressable
              style={[styles.iconBtn, { backgroundColor: theme.colors.surface }]}
              onPress={async () => {
                const ok = await shareOrdersCsv(orders);
                showAlert(
                  ok ? 'Export ready' : 'Export failed',
                  ok ? `${orders.length} orders saved to a CSV file.` : 'Could not create the CSV file on this device.',
                );
              }}
            >
              <Download size={18} color={theme.colors.primaryDark} />
            </Pressable>
          </View>
        </View>

        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Search order #, name or phone…"
          style={styles.search}
        />

        <View style={styles.filterWrap}>
          {FILTERS.map((item) => {
            const active = status === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setStatus(item.key)}
                style={({ pressed }) => [
                  styles.filterChip,
                  { backgroundColor: active ? theme.colors.primary : theme.colors.surface },
                  pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] },
                ]}
              >
                <Text style={[styles.filterText, { color: active ? '#FFFFFF' : theme.colors.muted }]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {bulkMode && (
        <View style={styles.bulkBar}>
          <Text style={styles.bulkCount}>{selected.size} selected</Text>
          <Pressable style={styles.bulkAction} onPress={() => runBulk('processing')}><Text style={styles.bulkActionText}>Processing</Text></Pressable>
          <Pressable style={styles.bulkAction} onPress={() => runBulk('completed')}><Text style={styles.bulkActionText}>Complete</Text></Pressable>
          <Pressable style={styles.bulkActionDanger} onPress={() => runBulk('cancelled')}><Text style={styles.bulkActionDangerText}>Cancel</Text></Pressable>
        </View>
      )}

      <OfflineBanner visible={!online} />
      <SyncStrip lastSync={activeStore?.lastSyncOrders ?? null} offline={!online} pending={pendingCount} scope="orders" />
      {error && <WarningBanner text={error} />}
      {newOrdersAvailable && (
        <Pressable accessibilityRole="button" onPress={showLatest} style={styles.newOrders}>
          <ArrowUp size={14} color={colors.primaryDark} />
          <Text style={styles.newOrdersText}>New orders available · Show latest</Text>
        </Pressable>
      )}

      {loading && orders.length === 0 ? <LoadingState label="Loading orders…" /> : (
        <FlatList
          ref={listRef}
          data={orders}
          renderItem={renderItem}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.list}
          initialNumToRender={6}
          maxToRenderPerBatch={8}
          windowSize={7}
          onEndReached={() => { if (!loading && orders.length >= limit && orders.length < total) setLimit((l) => l + 25); }}
          onEndReachedThreshold={0.5}
          refreshing={ordersRefreshing}
          onRefresh={() => { void refreshOrders(true).catch((failure: unknown) => showAlert('Could not refresh orders', failure instanceof Error ? failure.message : 'Please try again.')); }}
          onScroll={({ nativeEvent }) => { nearTop.current = nativeEvent.contentOffset.y < 60; if (nearTop.current) setNewOrdersAvailable(false); }}
          scrollEventThrottle={100}
          ListEmptyComponent={
            <EmptyState
              icon={ListFilter}
              title={needsFirstSync ? 'Orders not loaded yet' : 'No orders in this view'}
              message={needsFirstSync ? 'The first order download has not completed. Sync to load orders from your store.' : search ? 'Try a different search term or filter.' : 'No orders match this view in your saved store data. Refresh to check for new orders.'}
              actionLabel={needsFirstSync ? 'Sync orders' : !search ? 'Refresh now' : undefined}
              onAction={() => { void refreshOrders(true).catch((failure: unknown) => showAlert('Could not refresh orders', failure instanceof Error ? failure.message : 'Please try again.')); }}
              actionLoading={ordersRefreshing}
            />
          }
          ListFooterComponent={orders.length > 0 && orders.length < total ? (
            <Pressable onPress={() => setLimit((l) => l + 25)} style={styles.loadMore}>
              <Text style={styles.loadMoreText}>Load more orders</Text>
            </Pressable>
          ) : undefined}
        />
      )}
    </View>
  );
}

const OrderListRow = memo(function OrderListRow({ order, index, bulkMode, selected, duplicate, onSelect, onOpen }: {
  order: Order; index: number; bulkMode: boolean; selected: boolean; duplicate: boolean;
  onSelect: (id: number) => void; onOpen: (id: number) => void;
}) {
  return (
    <View style={styles.itemRow}>
      {bulkMode && <Pressable onPress={() => onSelect(order.id)} style={styles.checkBox}>{selected && <Check size={14} color={colors.white} strokeWidth={3} />}</Pressable>}
      <View style={{ flex: 1 }}><OrderCard order={order} index={index} compact={bulkMode} duplicate={duplicate} onPress={() => bulkMode ? onSelect(order.id) : onOpen(order.id)} /></View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  head: { paddingHorizontal: spacing.lg, backgroundColor: colors.background },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h1, fontFamily: FONT.extraBold },
  subtitle: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, marginTop: 2 },
  headActions: { flexDirection: 'row', gap: spacing.sm },
  iconBtn: { width: 38, height: 38, borderRadius: radius.sm, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', ...shadows.sm },
  search: { marginTop: spacing.md },
  filterWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: spacing.md },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: colors.white, ...shadows.sm },
  filterChipActive: { backgroundColor: colors.primary },
  filterText: { fontFamily: FONT.semibold, fontSize: 10.5, color: '#7C94A5' },
  filterTextActive: { color: colors.white },
  bulkBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.panel },
  bulkCount: { fontFamily: FONT.bold, fontSize: 11, color: colors.text, flex: 1 },
  bulkAction: { backgroundColor: colors.infoBg, borderRadius: radius.xs, paddingHorizontal: 9, paddingVertical: 7 },
  bulkActionText: { fontFamily: FONT.bold, fontSize: 10, color: colors.info },
  bulkActionDanger: { backgroundColor: colors.dangerBg, borderRadius: radius.xs, paddingHorizontal: 9, paddingVertical: 7 },
  bulkActionDangerText: { fontFamily: FONT.bold, fontSize: 10, color: colors.danger },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: 150 },
  newOrders: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, backgroundColor: colors.sky, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.sm },
  newOrdersText: { fontFamily: FONT.semibold, fontSize: 12, color: colors.primaryDark },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  checkBox: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  loadMore: { alignSelf: 'center', padding: spacing.md, marginBottom: spacing.lg },
  loadMoreText: { fontFamily: FONT.semibold, fontSize: 12, color: colors.primary },
});
