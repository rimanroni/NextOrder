import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Bell, BellRing, CheckCircle2, ChevronRight, CircleHelp, Clock3, Info, Send, Webhook,
} from 'lucide-react-native';
import { Button, Card, IconBadge, TopBar, useDialog } from '@/components';
import { useApp } from '@/context/AppContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import { getSyncCapabilities } from '@/services/backgroundSync';
import { getPushToken } from '@/services/credentials';
import {
  getNotificationCapabilities, getNotificationPermission, presentLocalNotification,
  registerPushToken, requestNotificationPermission,
} from '@/services/notifications';
import { colors, FONT, radius, spacing } from '@/theme';
import { maskSecret } from '@/utils/url';

type Capabilities = Awaited<ReturnType<typeof getNotificationCapabilities>>;

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/settings');
  const { activeStore, settings, updateSetting, setPushEnabled } = useApp();
  const { showAlert } = useDialog();
  const [granted, setGranted] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [busy, setBusy] = useState(false);
  const syncCapabilities = getSyncCapabilities();

  const load = useCallback(async () => {
    const [permission, savedToken, supported] = await Promise.all([
      getNotificationPermission(), getPushToken(), getNotificationCapabilities(),
    ]);
    setGranted(permission.granted);
    setToken(savedToken);
    setCapabilities(supported);
  }, []);

  useFocusEffect(useCallback(() => { void load().catch(() => undefined); }, [load]));

  const enable = async () => {
    setBusy(true);
    try {
      const ok = await requestNotificationPermission();
      if (ok && capabilities?.remotePushSupported) await registerPushToken();
      if (!ok) showAlert('Permission needed', 'Allow notifications in your browser or device settings, then try again.');
      await load();
    } catch (error: unknown) {
      showAlert('Could not enable notifications', error instanceof Error ? error.message : 'Please check your device settings.');
    } finally {
      setBusy(false);
    }
  };

  const toggleStorePush = async (value: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await setPushEnabled(value);
      await load();
    } catch (error: unknown) {
      showAlert('Could not change push preference', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const testNotification = async () => {
    if (!activeStore) return;
    try {
      await presentLocalNotification({
        title: 'NextOrder test alert',
        body: 'This is a local test notification from your device.',
        storeId: activeStore.id,
        type: 'reminder',
      });
      showAlert('Test alert requested', 'Check your notification area and the saved notification history. This test does not verify remote push delivery.');
    } catch (error: unknown) {
      showAlert('Notification unavailable', error instanceof Error ? error.message : 'Check notification permission and try again.');
    }
  };

  return (
    <View style={styles.root}>
      <TopBar title="Notifications" onBack={safeBack} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={styles.hero}>
          <IconBadge icon={BellRing} tone="cyan" size={24} />
          <Text style={styles.heroTitle}>Order alerts</Text>
          <Text style={styles.heroSub}>
            In-app alerts work while NextOrder is open. Device notifications need permission; remote delivery needs separate setup.
          </Text>
        </Card>

        <Text style={styles.section}>Permission</Text>
        <Card>
          <StatusRow
            icon={granted ? CheckCircle2 : Bell}
            label={granted ? 'Notifications allowed' : 'Device permission needed'}
            description={granted ? 'This device can show local alerts.' : 'Allow notifications to display alerts outside the app window.'}
            tone={granted ? 'success' : 'warning'}
          />
          {(!granted || (capabilities?.remotePushSupported && !token)) && (
            <Button
              title={busy ? 'Checking permission…' : granted ? 'Register device for push' : 'Enable notifications'}
              onPress={enable} loading={busy} disabled={!capabilities?.localNotifications}
              style={styles.actionBtn}
            />
          )}
          <View style={styles.infoRow}>
            <Info size={14} color={colors.primary} />
            <Text style={styles.infoText}>{capabilities?.detail || 'Checking this device’s notification support…'}</Text>
          </View>
        </Card>

        <Text style={styles.section}>Synchronization</Text>
        <Card padded={false}>
          <ToggleRow
            icon={Clock3}
            label="Auto-update orders while open"
            description={syncCapabilities.detail}
            value={settings.backgroundSync}
            onValueChange={(value) => { void updateSetting('backgroundSync', value).catch((error: unknown) => showAlert('Could not save preference', error instanceof Error ? error.message : 'Please try again.')); }}
            last
          />
        </Card>

        <Text style={styles.section}>Remote push</Text>
        <Card>
          <StatusRow
            icon={capabilities?.remotePushConfigured ? CheckCircle2 : CircleHelp}
            label={capabilities?.remotePushConfigured ? 'Remote push configured' : 'Remote push not configured'}
            description={capabilities?.remotePushSupported
              ? 'Requires Firebase credentials in the Android build and your own notification bridge.'
              : 'Remote browser push is not included. In-app and supported local notifications remain available.'}
            tone={capabilities?.remotePushConfigured ? 'success' : 'muted'}
          />
          {capabilities?.remotePushSupported && activeStore && (
            <ToggleRow icon={BellRing} label="Allow push for this store"
              description="Registration still requires your configured notification service."
              value={activeStore.pushEnabled} onValueChange={(value) => { void toggleStorePush(value); }} last />
          )}
          {!!token && <Text style={[styles.cardText, { marginTop: spacing.sm }]}>Device push token: {maskSecret(token)}</Text>}
          <Pressable accessibilityRole="button" onPress={() => { void load().catch((error: unknown) => showAlert('Could not refresh status', error instanceof Error ? error.message : 'Please try again.')); }} style={styles.refreshLink}>
            <Text style={styles.refreshLinkText}>Refresh status</Text>
          </Pressable>
        </Card>

        <Text style={styles.section}>Test</Text>
        <Card>
          <Text style={styles.cardText}>Request a local test alert and save it to notification history. Your external notification service is not used.</Text>
          <Button title="Send local test notification" icon={Send} variant="secondary" onPress={testNotification} style={styles.actionBtn} />
        </Card>

        <Pressable onPress={() => router.push('/settings/webhook')} style={styles.bridgeLink}>
          <IconBadge icon={Webhook} tone="violet" size={18} box={38} />
          <View style={styles.bridgeText}>
            <Text style={styles.bridgeTitle}>Optional remote push setup</Text>
            <Text style={styles.bridgeSub}>WooCommerce → your service → Android</Text>
          </View>
          <ChevronRight size={17} color={colors.primary} />
        </Pressable>
        <Pressable onPress={() => router.push('/notifications')} style={styles.historyLink}>
          <Text style={styles.historyText}>View notification history</Text>
          <ChevronRight size={16} color={colors.primary} />
        </Pressable>
      </ScrollView>
    </View>
  );
}

function StatusRow({ icon: Icon, label, description, tone }: {
  icon: any; label: string; description: string; tone: 'success' | 'warning' | 'muted';
}) {
  const color = tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : colors.muted;
  return (
    <View style={styles.statusRow}>
      <Icon size={17} color={color} />
      <View style={styles.statusText}>
        <Text style={styles.statusLabel}>{label}</Text>
        <Text style={styles.statusDesc} numberOfLines={2}>{description}</Text>
      </View>
    </View>
  );
}

function ToggleRow({ icon: Icon, label, description, value, onValueChange, last }: {
  icon: any; label: string; description: string; value: boolean;
  onValueChange: (v: boolean) => void; last?: boolean;
}) {
  return (
    <View style={[styles.toggleRow, last && styles.toggleRowLast]}>
      <Icon size={17} color={colors.primary} />
      <View style={styles.statusText}>
        <Text style={styles.statusLabel}>{label}</Text>
        <Text style={styles.statusDesc} numberOfLines={2}>{description}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.divider, true: colors.primary }}
        thumbColor={colors.white}
        ios_backgroundColor={colors.divider}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },
  hero: { alignItems: 'center', marginTop: spacing.sm, marginBottom: spacing.sm },
  heroTitle: { fontFamily: FONT.extraBold, fontSize: 19, color: colors.textStrong, marginTop: spacing.sm },
  heroSub: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, textAlign: 'center', marginTop: 5, lineHeight: 15 },

  section: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text, marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: 3 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  statusText: { flex: 1, minWidth: 0 },
  statusLabel: { fontFamily: FONT.semibold, fontSize: 12, color: colors.text },
  statusDesc: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2, lineHeight: 14 },
  actionBtn: { height: 44, marginTop: spacing.md },
  infoRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  infoText: { flex: 1, fontFamily: FONT.regular, fontSize: 10, color: '#4B6B80', lineHeight: 15 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  toggleRowLast: { borderBottomWidth: 0 },
  refreshLink: { marginTop: spacing.md, alignItems: 'center' },
  refreshLinkText: { fontFamily: FONT.bold, fontSize: 11, color: colors.primaryDark },
  cardText: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, lineHeight: 16 },

  bridgeLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, marginTop: spacing.lg },
  bridgeText: { flex: 1 },
  bridgeTitle: { fontFamily: FONT.bold, fontSize: 12, color: colors.text },
  bridgeSub: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  historyLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.md, marginTop: spacing.sm },
  historyText: { fontFamily: FONT.bold, fontSize: 12, color: colors.primaryDark },
});
