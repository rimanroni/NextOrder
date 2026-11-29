import React, { useCallback, useState } from 'react';
import {
  Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import {
  Boxes, Package, Pencil, RotateCcw, Tag, TrendingUp, X,
} from 'lucide-react-native';
import { Button, Card, IconBadge, LoadingState, OfflineBanner, StatusChip, TopBar, useDialog, useHapticFeedback } from '@/components';
import { useApp } from '@/context/AppContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import { getProduct } from '@/database/repositories';
import { changeProductPrice, changeProductStock } from '@/services/actions';
import type { Product } from '@/types';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';
import { formatDate, formatMoney } from '@/utils/format';
import { stockStyle } from '@/utils/status';

export default function ProductDetailScreen() {
  const safeBack = useSafeBack('/(tabs)/products');
  const params = useLocalSearchParams<{ id: string }>();
  const { showAlert } = useDialog();
  const { activeStore, online, refreshPendingCount: refreshPending } = useApp();
  const productId = Number(params.id);
  const feedback = useHapticFeedback();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'stock' | 'price' | null>(null);
  const [stockInput, setStockInput] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!activeStore || !Number.isFinite(productId)) { setLoading(false); return; }
    const found = await getProduct(activeStore.id, productId);
    setProduct(found);
    setLoading(false);
  }, [activeStore, productId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const openStock = () => {
    setStockInput(String(product?.stockQuantity ?? 0));
    setModal('stock');
  };
  const openPrice = () => {
    setPriceInput(String(product?.price ?? '0'));
    setModal('price');
  };

  const saveStock = async () => {
    if (!activeStore || !product) return;
    const value = Number(stockInput);
    if (!stockInput.trim() || !Number.isInteger(value) || value < 0) {
      showAlert('Invalid quantity', 'Enter a whole number of 0 or more.');
      return;
    }
    setSaving(true);
    try {
      await changeProductStock(activeStore.id, product.id, value);
      await refreshPending();
      setModal(null);
      feedback('success');
      await load();
    } catch (error: unknown) {
      showAlert('Could not save stock', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const savePrice = async () => {
    if (!activeStore || !product) return;
    const value = Number(priceInput);
    if (!priceInput.trim() || !Number.isFinite(value) || value < 0) {
      showAlert('Invalid price', 'Enter a valid price.');
      return;
    }
    setSaving(true);
    try {
      await changeProductPrice(activeStore.id, product.id, String(value));
      await refreshPending();
      setModal(null);
      feedback('success');
      await load();
    } catch (error: unknown) {
      showAlert('Could not save price', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Opening product…" />;
  if (!product || !activeStore) {
    return (
      <View style={styles.missing}>
        <TopBar title="Product" onBack={safeBack} />
        <Text style={styles.missingText}>This product is not saved on this device. Refresh your catalog and try again.</Text>
        <Button title="Back to products" onPress={safeBack} />
      </View>
    );
  }

  const symbol = activeStore.currencySymbol;
  const stock = stockStyle(product.stockStatus, product.stockQuantity);
  const hero = product.images[0]?.src;

  return (
    <View style={styles.root}>
      <TopBar title="Product" onBack={safeBack} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <OfflineBanner visible={!online} />

        <Card style={styles.heroCard}>
          {hero ? (
            <Image source={{ uri: hero }} style={styles.image} contentFit="contain" transition={200} />
          ) : (
            <View style={styles.imagePlaceholder}>
              <Package size={54} color={colors.secondary} />
            </View>
          )}
          <Text style={styles.name}>{product.name}</Text>
          <Text style={styles.sku}>{product.sku ? `SKU ${product.sku}` : 'No SKU'}</Text>
          <View style={styles.badgeRow}>
            <StatusChip status={product.status} small />
            <View style={[styles.stockChip, { backgroundColor: stock.bg }]}>
              <Text style={[styles.stockChipText, { color: stock.color }]}>{stock.label}</Text>
            </View>
            {product.syncStatus === 'pending' && <Text style={styles.localPill}>Pending sync</Text>}
          </View>
        </Card>

        <View style={styles.priceRow}>
          <View style={styles.priceCard}>
            <Text style={styles.priceLabel}>Current price</Text>
            <Text style={styles.priceValue}>{formatMoney(product.price, symbol)}</Text>
            <Pressable onPress={openPrice} style={styles.editLink}>
              <Pencil size={12} color={colors.primaryDark} /><Text style={styles.editLinkText}>Edit price</Text>
            </Pressable>
          </View>
          <View style={styles.priceCard}>
            <Text style={styles.priceLabel}>Regular price</Text>
            <Text style={styles.priceValueSmall}>{formatMoney(product.regularPrice, symbol)}</Text>
            {!!product.salePrice && <Text style={styles.saleText}>Sale: {formatMoney(product.salePrice, symbol)}</Text>}
          </View>
        </View>

        <Section title="Inventory">
          <Card>
            <View style={styles.inventoryRow}>
              <IconBadge icon={Boxes} tone="cyan" size={19} box={40} />
              <View style={styles.inventoryInfo}>
                <Text style={styles.inventoryLabel}>Stock quantity</Text>
                <Text style={styles.inventoryValue}>{product.manageStock ? (product.stockQuantity ?? '—') : 'Not managed'}</Text>
              </View>
              <Pressable onPress={openStock} style={styles.editButton}>
                <Pencil size={13} color={colors.primaryDark} />
              </Pressable>
            </View>
            <Text style={styles.hint}>Stock changes save locally first and sync to WooCommerce when you are online.</Text>
          </Card>
        </Section>

        <Section title={`Variations (${product.variations.length})`}>
          <Card padded={false}>
            {product.variations.map((variation) => {
              const vs = stockStyle(variation.stockStatus, variation.stockQuantity);
              return (
                <View key={variation.id} style={styles.variationRow}>
                  <View style={styles.variationInfo}>
                    <Text style={styles.variationName}>
                      {variation.attributes.map((a) => a.option).join(' / ') || `Variation ${variation.id}`}
                    </Text>
                    <Text style={styles.variationMeta}>
                      {formatMoney(variation.price, symbol)}
                      {variation.sku ? ` · ${variation.sku}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.variationStock, { color: vs.color }]}>{vs.label}</Text>
                </View>
              );
            })}
            {product.variations.length === 0 && <Text style={styles.hintPad}>This product has no variations.</Text>}
          </Card>
        </Section>

        <Section title="Details">
          <Card>
            <InfoRow icon={Tag} label="Categories" value={product.categories.map((c) => c.name).join(', ') || 'Uncategorized'} />
            <InfoRow icon={TrendingUp} label="Total sold" value={String(product.totalSales)} />
            <InfoRow icon={RotateCcw} label="Synced" value={formatDate(product.syncedAt)} last />
          </Card>
        </Section>

        {!!product.shortDescription && (
          <Section title="Short description">
            <Card><Text style={styles.description}>{product.shortDescription.replace(/<[^>]*>/g, '').trim()}</Text></Card>
          </Section>
        )}
        {!!product.description && (
          <Section title="Description">
            <Card><Text style={styles.description}>{product.description.replace(/<[^>]*>/g, '').trim()}</Text></Card>
          </Section>
        )}
      </ScrollView>

      <Modal visible={modal !== null} transparent animationType="fade" onRequestClose={() => setModal(null)}>
        <Pressable style={styles.modalOverlay} onPress={() => setModal(null)}>
          <Pressable style={styles.sheet} onPress={(event) => event.stopPropagation()} accessible={false}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{modal === 'stock' ? 'Update stock quantity' : 'Update price'}</Text>
              <Pressable onPress={() => setModal(null)}><X size={18} color={colors.muted} /></Pressable>
            </View>
            <Text style={styles.sheetHint}>Saved on this device, then queued for WooCommerce.</Text>
            <TextInput
              value={modal === 'stock' ? stockInput : priceInput}
              onChangeText={modal === 'stock' ? setStockInput : setPriceInput}
              keyboardType="numeric"
              style={styles.modalInput}
              autoFocus
            />
            <Button
              title={saving ? 'Saving…' : 'Save change'}
              onPress={modal === 'stock' ? saveStock : savePrice}
              loading={saving}
              style={styles.modalSave}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function InfoRow({ icon: Icon, label, value, last }: { icon: any; label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.infoRow, last && styles.infoRowLast]}>
      <Icon size={15} color={colors.primary} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  missing: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' },
  missingText: { fontFamily: FONT.medium, fontSize: 12, color: colors.muted, textAlign: 'center', marginBottom: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },

  heroCard: { alignItems: 'center', paddingTop: spacing.lg },
  image: { width: '100%', height: 180, borderRadius: radius.md, backgroundColor: colors.panel },
  imagePlaceholder: { width: '100%', height: 180, borderRadius: radius.md, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  name: { ...typography.h3, fontFamily: FONT.extraBold, color: colors.textStrong, textAlign: 'center', marginTop: spacing.md },
  sku: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginTop: 3 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: 7, marginTop: spacing.md, marginBottom: spacing.xs },
  stockChip: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  stockChipText: { fontFamily: FONT.semibold, fontSize: 10 },
  localPill: { fontFamily: FONT.bold, fontSize: 9, color: colors.warning, backgroundColor: colors.warningBg, paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.pill },

  priceRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  priceCard: { flex: 1, backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, ...shadows.sm },
  priceLabel: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted },
  priceValue: { fontFamily: FONT.extraBold, fontSize: 20, color: colors.primaryDark, marginTop: 4 },
  priceValueSmall: { fontFamily: FONT.bold, fontSize: 14, color: colors.text, marginTop: 5 },
  saleText: { fontFamily: FONT.regular, fontSize: 10, color: colors.success, marginTop: 3 },
  editLink: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.sm },
  editLinkText: { fontFamily: FONT.bold, fontSize: 10, color: colors.primaryDark },

  section: { marginTop: spacing.lg },
  sectionTitle: { fontFamily: FONT.bold, fontSize: 13, color: colors.text, marginBottom: spacing.sm, marginLeft: 3 },
  inventoryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  inventoryInfo: { flex: 1 },
  inventoryLabel: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted },
  inventoryValue: { fontFamily: FONT.extraBold, fontSize: 18, color: colors.text, marginTop: 2 },
  editButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  hint: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: spacing.md, lineHeight: 14 },
  hintPad: { padding: spacing.md, fontFamily: FONT.regular, fontSize: 11, color: colors.muted },

  variationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  variationInfo: { flex: 1 },
  variationName: { fontFamily: FONT.semibold, fontSize: 11.5, color: colors.text },
  variationMeta: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  variationStock: { fontFamily: FONT.semibold, fontSize: 10 },

  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { fontFamily: FONT.medium, fontSize: 11, color: colors.muted, width: 100 },
  infoValue: { flex: 1, fontFamily: FONT.semibold, fontSize: 11, color: colors.text, textAlign: 'right' },
  description: { fontFamily: FONT.regular, fontSize: 11.5, color: '#4B6B80', lineHeight: 18 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(10,30,45,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: spacing.lg, paddingBottom: spacing.xxxl },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontFamily: FONT.extraBold, fontSize: 17, color: colors.textStrong },
  sheetHint: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginTop: spacing.sm, marginBottom: spacing.md },
  modalInput: { height: 52, backgroundColor: colors.panel, borderRadius: radius.md, paddingHorizontal: spacing.md, fontFamily: FONT.bold, fontSize: 16, color: colors.text },
  modalSave: { marginTop: spacing.md, height: 46 },
});
