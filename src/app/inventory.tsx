import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Boxes, Package, TriangleAlert, XCircle } from 'lucide-react-native';
import { EmptyState, LoadingState, OfflineBanner, SearchField, SyncStrip, TopBar } from '@/components';
import { ProductCard } from '@/components/cards';
import { useApp } from '@/context/AppContext';
import { countProducts } from '@/database/repositories';
import { useProducts } from '@/hooks/useData';
import { useSafeBack } from '@/hooks/useSafeBack';
import { colors, FONT, radius, shadows, spacing } from '@/theme';

type StockFilter = 'all' | 'low' | 'out';

export default function InventoryScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/(tabs)');
  const { activeStore, online, pendingCount, refresh, syncing } = useApp();
  const needsFirstSync = !activeStore?.lastSyncProducts;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [counts, setCounts] = useState({ total: 0, low: 0, out: 0 });
  const [limit, setLimit] = useState(80);
  const { products, total, loading, reload } = useProducts({
    search,
    stock: filter === 'out' ? 'outofstock' : filter,
    limit,
  });

  useEffect(() => { setLimit(80); }, [activeStore?.id, search, filter]);

  const loadCounts = useCallback(async () => {
    if (!activeStore) return;
    setCounts(await countProducts(activeStore.id));
  }, [activeStore]);

  useFocusEffect(useCallback(() => { void loadCounts(); }, [loadCounts]));

  return (
    <View style={styles.root}>
      <TopBar title="Inventory" onBack={safeBack} />
      <View style={styles.head}>
        <StatCard icon={Package} tone="blue" label="Products" value={needsFirstSync ? '—' : String(counts.total)} />
        <StatCard icon={TriangleAlert} tone="amber" label="Low stock" value={needsFirstSync ? '—' : String(counts.low)} />
        <StatCard icon={XCircle} tone="pink" label="Out of stock" value={needsFirstSync ? '—' : String(counts.out)} />
      </View>

      <View style={styles.controls}>
        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Search products…"
        />
        <View style={styles.filters}>
          {(['all', 'low', 'out'] as StockFilter[]).map((key) => (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              style={[styles.filterChip, filter === key && styles.filterChipActive]}
            >
              <Text style={[styles.filterText, filter === key && styles.filterTextActive]}>
                {key === 'all' ? 'All' : key === 'low' ? 'Low stock' : 'Out of stock'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <OfflineBanner visible={!online} />
      <SyncStrip lastSync={activeStore?.lastSyncProducts ?? null} offline={!online} pending={pendingCount} />

      {loading && products.length === 0 ? <LoadingState label="Loading inventory…" /> : (
        <FlatList
          data={products}
          keyExtractor={(item) => String(item.id)}
          numColumns={2}
          onEndReached={() => { if (!loading && products.length < total) setLimit((value) => value + 80); }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={products.length < total ? (
            <Pressable accessibilityRole="button" onPress={() => setLimit((value) => value + 80)} style={{ alignSelf: 'center', padding: spacing.md }}>
              <Text style={{ fontFamily: FONT.semibold, color: colors.primary, fontSize: 12 }}>Load more products</Text>
            </Pressable>
          ) : undefined}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          refreshing={syncing}
          onRefresh={async () => { await refresh(true); await loadCounts(); await reload(); }}
          ListEmptyComponent={
            <EmptyState
              icon={Boxes}
              title={needsFirstSync ? 'Inventory not loaded yet' : 'Nothing in this view'}
              message={needsFirstSync ? 'The first catalog download has not completed. Sync your store to load inventory.' : search ? 'Try another search.' : 'No products match this view in your saved catalog.'}
              actionLabel={needsFirstSync ? 'Sync inventory' : undefined}
              actionLoading={syncing}
              onAction={() => { void refresh(true); }}
            />
          }
          renderItem={({ item, index }) => (
            <ProductCard
              product={item}
              index={index}
              symbol={activeStore?.currencySymbol}
              onPress={() => router.push(`/product/${item.id}`)}
            />
          )}
        />
      )}
    </View>
  );
}

function StatCard({ icon: Icon, tone, label, value }: { icon: any; tone: 'blue' | 'amber' | 'pink'; label: string; value: string }) {
  const bg = tone === 'blue' ? colors.infoBg : tone === 'amber' ? colors.warningBg : colors.dangerBg;
  const color = tone === 'blue' ? colors.info : tone === 'amber' ? colors.warning : colors.danger;
  return (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: bg }]}><Icon size={16} color={color} /></View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, backgroundColor: colors.background },
  statCard: { flex: 1, backgroundColor: colors.white, borderRadius: radius.md, padding: spacing.md, alignItems: 'center', ...shadows.sm },
  statIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontFamily: FONT.extraBold, fontSize: 20, color: colors.textStrong, marginTop: 5 },
  statLabel: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.muted, marginTop: 1, textAlign: 'center' },
  controls: { paddingHorizontal: spacing.lg, marginTop: spacing.md, backgroundColor: colors.background },
  filters: { flexDirection: 'row', gap: 7, marginTop: spacing.md },
  filterChip: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.white, ...shadows.sm },
  filterChipActive: { backgroundColor: colors.primary },
  filterText: { fontFamily: FONT.semibold, fontSize: 10.5, color: '#7C94A5' },
  filterTextActive: { color: colors.white },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: 40 },
  row: { gap: spacing.md },
});
