import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Bell, BellRing, CheckCheck, CircleCheck, Clock3, Info, ShoppingBag,
} from 'lucide-react-native';
import { EmptyState, TopBar, useDialog } from '@/components';
import { useApp } from '@/context/AppContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import {
  clearNotifications, getNotifications, markAllNotificationsRead, markNotificationRead,
} from '@/database/repositories';
import type { NotificationRecord } from '@/types';
import { colors, FONT, radius, shadows, spacing } from '@/theme';
import { relativeTime } from '@/utils/format';

export default function NotificationsScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/(tabs)');
  const { activeStore } = useApp();
  const { showConfirm } = useDialog();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!activeStore) { setLoading(false); return; }
    setItems(await getNotifications(activeStore.id, 100));
    setLoading(false);
  }, [activeStore]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const markAll = async () => {
    if (!activeStore) return;
    await markAllNotificationsRead(activeStore.id);
    await load();
  };

  const clearAll = async () => {
    if (!activeStore) return;
    showConfirm('Clear notifications?', 'This removes the saved notification history from this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => { await clearNotifications(activeStore.id); await load(); },
      },
    ]);
  };

  const open = async (item: NotificationRecord) => {
    if (!item.read) {
      await markNotificationRead(item.id);
      await load();
    }
    if (item.orderId) router.push(`/order/${item.orderId}`);
  };

  const unread = items.filter((i) => !i.read).length;

  return (
    <View style={styles.root}>
      <TopBar
        title={`Notifications${unread ? ` (${unread})` : ''}`}
        onBack={safeBack}
        right={
          items.length ? (
            <Pressable onPress={markAll} hitSlop={8}><CheckCheck size={19} color={colors.primaryDark} /></Pressable>
          ) : undefined
        }
      />

      <View style={styles.head}>
        <Text style={styles.subtitle}>Alerts saved on this device</Text>
        {items.length > 0 && (
          <Pressable onPress={clearAll}><Text style={styles.clearText}>Clear all</Text></Pressable>
        )}
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshing={loading}
        onRefresh={load}
        ListEmptyComponent={
          <EmptyState
            icon={Bell}
            title="No notifications yet"
            message="New orders, status changes and sync alerts will appear here. Enable real-time notifications in settings for instant delivery."
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => open(item)}
            style={[styles.item, !item.read && styles.itemUnread]}
          >
            <View style={[styles.icon, { backgroundColor: typeBg(item.type) }]}>
              {typeIcon(item.type)}
            </View>
            <View style={styles.body}>
              <View style={styles.itemHead}>
                <Text style={[styles.title, !item.read && styles.titleUnread]} numberOfLines={1}>{item.title}</Text>
                <Text style={styles.time}>{relativeTime(item.createdAt)}</Text>
              </View>
              <Text style={styles.message} numberOfLines={2}>{item.body}</Text>
            </View>
            {!item.read && <View style={styles.dot} />}
          </Pressable>
        )}
      />
    </View>
  );
}

function typeBg(type: NotificationRecord['type']): string {
  switch (type) {
    case 'new_order': return colors.successBg;
    case 'status_change': return colors.infoBg;
    case 'sync': return colors.violetBg;
    case 'connection': return colors.warningBg;
    default: return colors.panel;
  }
}

function typeIcon(type: NotificationRecord['type']) {
  const size = 16;
  switch (type) {
    case 'new_order': return <ShoppingBag size={size} color={colors.success} />;
    case 'status_change': return <CircleCheck size={size} color={colors.info} />;
    case 'sync': return <BellRing size={size} color={colors.violet} />;
    case 'connection': return <Clock3 size={size} color={colors.warning} />;
    default: return <Info size={size} color={colors.primary} />;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg },
  subtitle: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted },
  clearText: { fontFamily: FONT.bold, fontSize: 11, color: colors.primaryDark },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 40 },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm, ...shadows.sm },
  itemUnread: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  title: { fontFamily: FONT.semibold, fontSize: 11.5, color: colors.text, flex: 1 },
  titleUnread: { fontFamily: FONT.bold, color: colors.textStrong },
  time: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.mutedLight },
  message: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginTop: 3, lineHeight: 15 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
});
