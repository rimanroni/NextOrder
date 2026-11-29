import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, CheckCircle2, RefreshCw, X } from 'lucide-react-native';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { useDialog } from './DialogProvider';
import { colors, FONT, radius, shadows, spacing } from '@/theme';
import type { SyncProgress } from '@/services/sync';

function computeSyncPercent(progress: SyncProgress | null, hasSavedData: boolean): number {
  if (!progress) return hasSavedData ? 50 : 12;
  const pageFrac = progress.page && progress.totalPages
    ? Math.min(1, progress.page / Math.max(1, progress.totalPages))
    : progress.page ? 0.35 : 0.1;

  switch (progress.resource) {
    case 'starting':
      return 12;
    case 'orders':
      return Math.round(18 + pageFrac * 37);
    case 'products':
      return Math.round(55 + pageFrac * 25);
    case 'customers':
      return Math.round(80 + pageFrac * 10);
    case 'categories':
      return 93;
    case 'finishing':
      return 98;
    default:
      return 25;
  }
}

function getStepIndex(progress: SyncProgress | null): number {
  if (!progress) return 1;
  if (progress.resource === 'starting' || progress.resource === 'orders') return 1;
  if (progress.resource === 'products') return 2;
  return 3;
}

/** Remains visible across routes until a failed or incomplete store sync succeeds. */
export function SyncNotice() {
  const { activeStore, lastResult, syncing, syncProgress, refresh } = useApp();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { showAlert } = useDialog();
  const [retryError, setRetryError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const progressAnim = useRef(new Animated.Value(0.12)).current;

  useEffect(() => {
    setRetryError(null);
    setDismissed(false);
  }, [activeStore?.id, lastResult]);

  const progress = activeStore && syncProgress?.storeId === activeStore.id ? syncProgress : null;
  const hasSavedData = !!(activeStore?.lastSyncOrders || activeStore?.lastSyncProducts || activeStore?.lastSyncCustomers);
  const percent = computeSyncPercent(progress, hasSavedData);

  useEffect(() => {
    if (!syncing) return;
    Animated.timing(progressAnim, {
      toValue: percent / 100,
      duration: 380,
      useNativeDriver: false,
    }).start();
  }, [syncing, percent, progressAnim]);

  if (!activeStore) return null;
  const needsFirstSync = !activeStore.lastSyncOrders || !activeStore.lastSyncProducts || !activeStore.lastSyncCustomers;
  const failed = lastResult?.ok === false || !!retryError;
  if (!failed && !needsFirstSync && !syncing) return null;
  if (dismissed && !syncing && hasSavedData) return null;

  const stepIndex = getStepIndex(progress);
  const steps = [
    'Store connected',
    'Checking latest orders',
    'Loading products',
    'Finishing setup',
  ];

  const title = syncing
    ? (hasSavedData ? 'Updating store data' : 'Setting up your store')
    : failed
      ? (hasSavedData ? 'Sync paused — using cached data' : 'Could not load store data')
      : 'First store sync needed';

  const rawMessage = retryError || (failed && lastResult?.message) || '';
  const friendlyMessage = syncing
    ? progress?.message || 'Downloading orders, products and customers…'
    : rawMessage || (hasSavedData
      ? 'Some store data has not finished downloading. Tap Retry to continue.'
      : 'Tap Sync now to download your orders and products.');

  const retry = async () => {
    setRetryError(null);
    setDismissed(false);
    try {
      await refresh(true);
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'Could not sync your store. Please try again.');
    }
  };

  if (syncing) {
    return (
      <View
        style={[
          styles.syncCard,
          {
            paddingTop: Math.max(insets.top, 8) + spacing.sm,
            backgroundColor: theme.colors.surface,
            borderBottomColor: theme.colors.border,
          },
        ]}
        accessibilityLiveRegion="polite"
      >
        <View style={styles.syncHeader}>
          <View style={styles.syncTitleRow}>
            <ActivityIndicator size="small" color={theme.colors.primary} />
            <Text style={[styles.syncTitle, { color: theme.colors.textStrong }]}>{title}</Text>
          </View>
          <View style={[styles.percentBadge, { backgroundColor: theme.colors.sky }]}>
            <Text style={[styles.percentText, { color: theme.colors.primaryDark }]}>{percent}%</Text>
          </View>
        </View>

        <View style={[styles.progressTrack, { backgroundColor: theme.colors.sky }]}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                backgroundColor: theme.colors.primary,
                width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
              },
            ]}
          />
        </View>

        <View style={styles.stepsGrid}>
          {steps.map((label, idx) => {
            const done = idx < stepIndex;
            const active = idx === stepIndex;
            return (
              <View key={label} style={styles.stepPill}>
                {done ? (
                  <CheckCircle2 size={13} color={theme.colors.success} />
                ) : active ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} style={{ width: 13, height: 13 }} />
                ) : (
                  <View style={[styles.stepDot, { borderColor: theme.colors.mutedLight }]} />
                )}
                <Text
                  style={[
                    styles.stepLabel,
                    { color: done ? theme.colors.success : active ? theme.colors.textStrong : theme.colors.muted },
                    active && { fontFamily: FONT.semibold },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </View>
            );
          })}
        </View>

        <Text style={[styles.syncSubMessage, { color: theme.colors.muted }]} numberOfLines={1}>
          {friendlyMessage}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.notice,
        {
          paddingTop: Math.max(insets.top, 8) + spacing.sm,
          backgroundColor: theme.colors.warningBg,
          borderBottomColor: theme.isDark ? theme.colors.border : '#F2D7A5',
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.heading}>
        <AlertTriangle size={17} color={theme.colors.warning} />
        <Text style={[styles.title, { color: theme.isDark ? theme.colors.warning : '#82530B' }]}>{title}</Text>
        {hasSavedData && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss sync notice"
            onPress={() => setDismissed(true)}
            hitSlop={8}
            style={styles.closeBtn}
          >
            <X size={16} color={theme.isDark ? theme.colors.warning : '#82530B'} />
          </Pressable>
        )}
      </View>
      <Text style={[styles.message, { color: theme.isDark ? theme.colors.text : '#82530B' }]} numberOfLines={2}>
        {friendlyMessage}
      </Text>
      <View style={styles.footer}>
        <Text style={[styles.hint, { color: theme.isDark ? theme.colors.muted : '#82530B' }]}>
          {hasSavedData ? 'Showing cached data · background sync ready' : 'Check connection & REST API'}
        </Text>
        <View style={styles.actions}>
          {failed && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View sync error details"
              onPress={() => showAlert('Store sync details', friendlyMessage)}
              style={styles.details}
            >
              <Text style={[styles.detailsText, { color: theme.colors.primaryDark }]}>Details</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry store sync"
            onPress={() => { void retry(); }}
            style={({ pressed }) => [
              styles.retry,
              { backgroundColor: theme.colors.surface },
              pressed && { opacity: 0.75, transform: [{ scale: 0.96 }] },
            ]}
          >
            <RefreshCw size={14} color={theme.colors.primaryDark} />
            <Text style={[styles.retryText, { color: theme.colors.primaryDark }]}>{failed ? 'Retry sync' : 'Sync now'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  syncCard: {
    flexShrink: 0,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    gap: 8,
    ...shadows.sm,
  },
  syncHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  syncTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  syncTitle: { fontFamily: FONT.bold, fontSize: 13.5 },
  percentBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  percentText: { fontFamily: FONT.extraBold, fontSize: 11 },
  progressTrack: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.pill },
  stepsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stepPill: { flexDirection: 'row', alignItems: 'center', gap: 4, width: '48%' },
  stepDot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5 },
  stepLabel: { fontFamily: FONT.regular, fontSize: 11, flexShrink: 1 },
  syncSubMessage: { fontFamily: FONT.regular, fontSize: 11 },

  notice: { flexShrink: 0, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, borderBottomWidth: 1, gap: 5 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, fontFamily: FONT.bold, fontSize: 13.5, lineHeight: 19 },
  closeBtn: { padding: 4 },
  message: { fontFamily: FONT.medium, fontSize: 12.5, lineHeight: 18 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: 2 },
  hint: { flexShrink: 1, fontFamily: FONT.regular, fontSize: 11.5, lineHeight: 16 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  details: { paddingVertical: spacing.xs, paddingHorizontal: 6 },
  detailsText: { fontFamily: FONT.bold, fontSize: 12.5 },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.xs, paddingHorizontal: spacing.md, paddingVertical: 7, ...shadows.sm },
  retryText: { fontFamily: FONT.bold, fontSize: 12.5 },
});
