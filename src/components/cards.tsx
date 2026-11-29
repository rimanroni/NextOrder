import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Copy, MessageCircle, Package, Phone, TriangleAlert } from 'lucide-react-native';
import type { Order, Product } from '@/types';
import { colors, FONT, radius, shadows, spacing } from '@/theme';
import { formatDate, formatMoney, formatTime, whatsappUrl } from '@/utils/format';
import { stockStyle, titleCase } from '@/utils/status';
import { StatusChip } from './ui';
import { copyText } from '@/services/export';
import { useTheme } from '@/context/ThemeContext';

const thumbTones = [colors.cyanBlock, colors.lavender, colors.pink, colors.infoBg];

function Thumbnail({ uri, index, icon: Icon = Package, size = 52 }: { uri?: string; index?: number; icon?: any; size?: number }) {
  const bg = thumbTones[(index ?? 0) % thumbTones.length];
  return (
    <View style={[styles.thumb, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: bg }]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Icon size={size * 0.48} color={colors.primaryDark} strokeWidth={2} />
      )}
    </View>
  );
}

export function OrderCard({
  order, index = 0, onPress, duplicate, compact = false,
}: {
  order: Order;
  index?: number;
  onPress?: () => void;
  duplicate?: boolean;
  compact?: boolean;
}) {
  const firstItem = order.lineItems[0];
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.colors.surface, borderColor: theme.isDark ? theme.colors.border : 'rgba(255,255,255,.9)' },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.cardTop}>
        <View style={styles.cardTopLeft}>
          <Text style={[styles.orderNumber, { color: theme.colors.textStrong }]} numberOfLines={1}>{order.number}</Text>
          <Text style={[styles.orderMeta, { color: theme.colors.muted }]} numberOfLines={1}>
            {formatDate(order.dateCreated)} · {formatTime(order.dateCreated)} · {order.customerName}
          </Text>
        </View>
        <StatusChip status={order.status} small />
      </View>

      <View style={styles.cardBody}>
        <Thumbnail uri={firstItem?.image} index={index} />
        <View style={styles.cardInfo}>
          <Text style={[styles.productName, { color: theme.colors.text }]} numberOfLines={2}>
            {firstItem?.name || 'Order items'} {order.lineItems.length > 1 ? `+${order.lineItems.length - 1}` : ''}
          </Text>
          <Text style={[styles.productSub, { color: theme.colors.muted }]} numberOfLines={1}>
            {firstItem?.sku ? `SKU ${firstItem.sku} · ` : ''}
            Qty {order.lineItems.reduce((s, i) => s + i.quantity, 0)}
            {order.customerPhone ? ` · ${order.customerPhone}` : ''}
          </Text>
        </View>
        <View style={styles.amountBox}>
          <Text style={[styles.amount, { color: theme.colors.primaryDark }]}>{formatMoney(order.total, order.currencySymbol)}</Text>
          <Text style={[styles.payment, { color: theme.colors.muted }]} numberOfLines={1}>{order.paymentMethodTitle || (order.paymentMethod === 'cod' ? 'COD' : titleCase(order.paymentMethod || ''))}</Text>
        </View>
      </View>

      {(duplicate || order.syncStatus !== 'synced') && (
        <View style={styles.flags}>
          {duplicate && (
            <View style={styles.dupFlag}>
              <TriangleAlert size={13} color={colors.warning} />
              <Text style={styles.dupText}>Possible duplicate · same phone recently</Text>
            </View>
          )}
          {order.syncStatus !== 'synced' && (
            <View style={styles.pendingFlag}><Text style={styles.pendingFlagText}>● Pending sync</Text></View>
          )}
        </View>
      )}

      {!compact && !!order.customerPhone && (
        <View style={styles.actions}>
          <Pressable style={styles.action} onPress={() => Linking.openURL(`tel:${order.customerPhone}`)}>
            <View style={styles.actionIcon}><Phone size={12} color={colors.primaryDark} strokeWidth={2.3} /></View>
            <Text style={styles.actionText}>Call</Text>
          </Pressable>
          <Pressable
            style={styles.action}
            onPress={() => {
              const url = whatsappUrl(order.customerPhone);
              if (url) void Linking.openURL(url);
            }}
          >
            <View style={styles.actionIcon}><MessageCircle size={12} color={colors.primaryDark} strokeWidth={2.3} /></View>
            <Text style={styles.actionText}>WhatsApp</Text>
          </Pressable>
          <Pressable style={styles.action} onPress={() => copyText(order.customerPhone)}>
            <View style={styles.actionIcon}><Copy size={12} color={colors.primaryDark} strokeWidth={2.3} /></View>
            <Text style={styles.actionText}>Copy</Text>
          </Pressable>
        </View>
      )}
    </Pressable>
  );
}

export function ProductCard({ product, onPress, index = 0, symbol = '৳' }: { product: Product; onPress?: () => void; index?: number; symbol?: string }) {
  const stock = stockStyle(product.stockStatus, product.stockQuantity);
  const { theme } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.productCard, { backgroundColor: theme.colors.surface }, pressed && styles.pressed]}>
      <View style={[styles.productImage, { backgroundColor: thumbTones[index % thumbTones.length] }]}>
        {product.images[0]?.src ? (
          <Image source={{ uri: product.images[0].src }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <Package size={42} color={colors.white} strokeWidth={1.9} />
        )}
        <View style={[styles.stockPill, { backgroundColor: stock.bg }]}>
          <Text style={[styles.stockText, { color: stock.color }]}>{stock.label}</Text>
        </View>
      </View>
      <View style={styles.productInfo}>
        <Text style={[styles.productTitle, { color: theme.colors.text }]} numberOfLines={2}>{product.name}</Text>
        <Text style={[styles.productPrice, { color: theme.colors.primary }]}>{formatMoney(product.price, symbol)}</Text>
        <Text style={[styles.productSku, { color: theme.colors.muted }]} numberOfLines={1}>{product.sku || `ID #${product.id}`}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.md, ...shadows.sm, borderWidth: 1, borderColor: 'rgba(255,255,255,.9)' },
  pressed: { opacity: 0.75 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  cardTopLeft: { flex: 1, minWidth: 0 },
  orderNumber: { fontFamily: FONT.bold, fontSize: 13, color: colors.text },
  orderMeta: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginTop: 2 },
  cardBody: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', marginTop: spacing.md },
  thumb: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cardInfo: { flex: 1, minWidth: 0 },
  productName: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text, lineHeight: 17 },
  productSub: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 4 },
  amountBox: { alignItems: 'flex-end' },
  amount: { fontFamily: FONT.extraBold, fontSize: 14, color: colors.primaryDark },
  payment: { fontFamily: FONT.medium, fontSize: 9.5, color: colors.muted, marginTop: 3 },
  flags: { marginTop: spacing.md, gap: 6 },
  dupFlag: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.warningBg, borderRadius: radius.xs, paddingHorizontal: 8, paddingVertical: 6 },
  dupText: { fontFamily: FONT.medium, fontSize: 10, color: '#A96A05', flex: 1 },
  pendingFlag: { alignSelf: 'flex-start', backgroundColor: colors.infoBg, borderRadius: radius.xs, paddingHorizontal: 8, paddingVertical: 4 },
  pendingFlagText: { fontFamily: FONT.bold, fontSize: 10, color: colors.info },
  actions: { flexDirection: 'row', gap: 6, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.panel, borderRadius: radius.xs, paddingVertical: 7 },
  actionIcon: { width: 21, height: 21, borderRadius: 11, backgroundColor: colors.sky, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: FONT.bold, fontSize: 10, color: colors.primaryDark },

  productCard: { flex: 1, backgroundColor: colors.white, borderRadius: radius.md, overflow: 'hidden', ...shadows.sm, marginBottom: spacing.md },
  productImage: { height: 100, alignItems: 'center', justifyContent: 'center' },
  stockPill: { position: 'absolute', top: 8, left: 8, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 4 },
  stockText: { fontFamily: FONT.bold, fontSize: 9 },
  productInfo: { padding: spacing.md },
  productTitle: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.text, height: 30 },
  productPrice: { fontFamily: FONT.extraBold, fontSize: 14, color: colors.primary, marginTop: 5 },
  productSku: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.muted, marginTop: 2 },
});
