import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Box, Package, SlidersHorizontal } from 'lucide-react-native';
import { EmptyState, LoadingState, OfflineBanner, SearchField, SyncStrip } from '@/components';
import { ProductCard } from '@/components/cards';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { useProducts } from '@/hooks/useData';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';

const STOCK_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'instock', label: 'In stock' },
  { key: 'low', label: 'Low stock' },
  { key: 'outofstock', label: 'Out of stock' },
] as const;

type StockFilter = typeof STOCK_FILTERS[number]['key'];

export default function ProductsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { activeStore, online, syncing, refresh, pendingCount } = useApp();
  const [search, setSearch] = useState('');
  const [stock, setStock] = useState<StockFilter>('all');
  const [limit, setLimit] = useState(60);
  const { products, total, loading, reload } = useProducts({ search, stock, limit });
  const needsFirstSync = !activeStore?.lastSyncProducts;
  useEffect(() => { setLimit(60); }, [activeStore?.id, search, stock]);

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.head, { paddingTop: Math.max(insets.top, 8) + spacing.md, backgroundColor: theme.colors.background }]}>
        <View style={styles.titleRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: theme.colors.textStrong }]}>Products</Text>
            <Text style={[styles.subtitle, { color: theme.colors.muted }]}>{needsFirstSync ? 'Waiting for the first catalog sync' : `${total} in local catalog`}</Text>
          </View>
          <Pressable style={[styles.iconBtn, { backgroundColor: theme.colors.surface }]} onPress={() => router.push('/inventory')}>
            <SlidersHorizontal size={18} color={theme.colors.primaryDark} />
          </Pressable>
        </View>

        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Search name or SKU…"
          style={styles.search}
        />

        <View style={styles.filterWrap}>
          {STOCK_FILTERS.map((item) => {
            const active = stock === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setStock(item.key)}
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

      <OfflineBanner visible={!online} />
      <SyncStrip lastSync={activeStore?.lastSyncProducts ?? null} offline={!online} pending={pendingCount} />

      {loading && products.length === 0 ? <LoadingState label="Loading products…" /> : (
        <FlatList
          data={products}
          keyExtractor={(item) => String(item.id)}
          numColumns={2}
          onEndReached={() => { if (!loading && products.length < total) setLimit((value) => value + 60); }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={products.length < total ? (
            <Pressable accessibilityRole="button" onPress={() => setLimit((value) => value + 60)} style={{ alignSelf: 'center', padding: spacing.md }}>
              <Text style={{ fontFamily: FONT.semibold, color: colors.primary, fontSize: 12 }}>Load more products</Text>
            </Pressable>
          ) : undefined}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          refreshing={syncing}
          onRefresh={async () => { await refresh(true); await reload(); }}
          ListEmptyComponent={
            <EmptyState
              icon={Package}
              title={needsFirstSync ? 'Products not loaded yet' : 'No products found'}
              message={needsFirstSync ? 'The first catalog download has not completed. Sync to load products from your store.' : search ? 'Try a different search or stock filter.' : 'No products match this view in your saved catalog. Refresh to check your store.'}
              actionLabel={needsFirstSync ? 'Sync products' : !search ? 'Refresh now' : undefined}
              onAction={() => refresh(true)}
              actionLoading={syncing}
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
      <View style={styles.legend}>
        <Box size={13} color={colors.muted} />
        <Text style={styles.legendText}>Tap a product to view stock, price and variations.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  head: { paddingHorizontal: spacing.lg, backgroundColor: colors.background },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h1, fontFamily: FONT.extraBold },
  subtitle: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, marginTop: 2 },
  iconBtn: { width: 38, height: 38, borderRadius: radius.sm, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', ...shadows.sm },
  search: { marginTop: spacing.md },
  filterWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: spacing.md },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: colors.white, ...shadows.sm },
  filterChipActive: { backgroundColor: colors.primary },
  filterText: { fontFamily: FONT.semibold, fontSize: 10.5, color: '#7C94A5' },
  filterTextActive: { color: colors.white },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: 150 },
  row: { gap: spacing.md },
  legend: { position: 'absolute', bottom: 101, left: spacing.lg, right: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: 6, opacity: 0.8 },
  legendText: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted },
});
