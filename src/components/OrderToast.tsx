import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowUpRight, ShoppingBag, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Order } from '@/types';
import { IconBadge } from './ui';
import { colors, FONT, radius, shadows, spacing } from '@/theme';
import { formatMoney } from '@/utils/format';

interface OrderToastProps {
  order: Order | null;
  onPress: (order: Order) => void;
  onDismiss: () => void;
}

/** Messenger-style in-app alert shown when a new order arrives during sync. */
export function OrderToast({ order, onPress, onDismiss }: OrderToastProps) {
  const insets = useSafeAreaInsets();
  const [anim] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!order) return;
    anim.setValue(0);
    Animated.spring(anim, {
      toValue: 1,
      useNativeDriver: true,
      speed: 18,
      bounciness: 7,
    }).start();
    timer.current = setTimeout(() => {
      Animated.timing(anim, {
        toValue: 0,
        duration: 240,
        useNativeDriver: true,
      }).start(() => onDismiss());
    }, 5200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [order, anim, onDismiss]);

  if (!order) return null;

  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    Animated.timing(anim, {
      toValue: 0,
      duration: 180,
      useNativeDriver: true,
    }).start(() => onDismiss());
  };

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-140, 0] });
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });

  return (
    <Animated.View
      style={[
        styles.wrap,
        { top: Math.max(insets.top, 8) + 8, transform: [{ translateY }], opacity },
      ]}
      pointerEvents="box-none"
    >
      <Pressable onPress={() => { onPress(order); close(); }} style={styles.press}>
        <LinearGradient
          colors={[colors.white, colors.sky]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.card}
        >
          <View style={styles.accent} />
          <IconBadge icon={ShoppingBag} tone="blue" size={21} box={44} />
          <View style={styles.info}>
            <View style={styles.titleRow}>
              <View style={styles.liveDot} />
              <Text style={styles.kicker}>NEW ORDER</Text>
            </View>
            <Text style={styles.title} numberOfLines={1}>{order.number} · {order.customerName || 'Customer'}</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {formatMoney(order.total, order.currencySymbol)} · Tap to open
            </Text>
          </View>
          <View style={styles.openPill}>
            <ArrowUpRight size={16} color={colors.primaryDark} strokeWidth={2.4} />
          </View>
          <Pressable onPress={close} hitSlop={10} style={styles.closeBtn}>
            <X size={15} color={colors.muted} strokeWidth={2.3} />
          </Pressable>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, zIndex: 100 },
  press: { borderRadius: radius.lg, ...shadows.lg },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 68,
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    overflow: 'hidden',
  },
  accent: { position: 'absolute', left: 0, top: 12, bottom: 12, width: 3, borderRadius: 2, backgroundColor: colors.primary },
  info: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  kicker: { fontFamily: FONT.extraBold, fontSize: 9, color: colors.success, letterSpacing: 0.7 },
  title: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.textStrong },
  subtitle: { fontFamily: FONT.medium, fontSize: 10.5, color: colors.muted, marginTop: 2 },
  openPill: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.7)' },
});
