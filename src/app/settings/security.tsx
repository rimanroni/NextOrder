import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  CheckCircle2, EyeOff, Fingerprint, KeyRound, LockKeyhole, LogOut, Server, ShieldCheck, Wifi,
} from 'lucide-react-native';
import { Button, Card, IconBadge, TopBar, useDialog } from '@/components';
import { useApp } from '@/context/AppContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import { colors, FONT, spacing, typography } from '@/theme';
import { formatDate } from '@/utils/format';
import { maskSecret } from '@/utils/url';

export default function SecurityScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/settings');
  const { activeStore, stores, disconnectStore } = useApp();
  const { showConfirm } = useDialog();
  const credentialNote = 'Credentials use a separate secure vault on Android and encrypted browser storage on web. They are not saved in the order database.';

  const disconnect = () => {
    if (!activeStore) return;
    showConfirm(
      'Disconnect this store?',
      'Saved application-password credentials will be deleted from this device. Cached orders remain until you clear them in Storage.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await disconnectStore(activeStore.id, false);
            if (stores.length <= 1) router.replace('/connect');
          },
        },
      ],
    );
  };

  return (
    <View style={styles.root}>
      <TopBar title="Security & privacy" onBack={safeBack} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={styles.hero}>
          <IconBadge icon={ShieldCheck} tone="green" size={24} />
          <Text style={styles.heroTitle}>Local-first by design</Text>
          <Text style={styles.heroSub}>
            Your cached store data stays on this device. Android connects to WooCommerce directly; the web app can use its configured relay to reach your store.
          </Text>
        </Card>

        <Text style={styles.section}>Credentials</Text>
        <Card padded={false}>
          <InfoLine icon={Server} label="Store" value={activeStore?.siteUrl.replace(/^https?:\/\//, '') || '—'} />
          <InfoLine icon={KeyRound} label="Username" value={activeStore?.username || '—'} />
          <InfoLine icon={LockKeyhole} label="Auth method" value={activeStore?.authType === 'app_password' ? 'Application Password' : activeStore?.authType || '—'} />
          <InfoLine icon={Fingerprint} label="Webhook secret" value={activeStore ? maskSecret(activeStore.bridgeSecret) : '—'} />
          <InfoLine icon={Wifi} label="Connection" value={activeStore?.wcVersion ? `WooCommerce ${activeStore.wcVersion}` : 'WooCommerce'} last />
        </Card>
        <View style={styles.note}>
          <EyeOff size={14} color={colors.muted} />
          <Text style={styles.noteText}>{credentialNote}</Text>
        </View>

        <Text style={styles.section}>What we keep</Text>
        <Card>
          <CheckLine text="Application Password stored separately from business data, one entry per store." />
          <CheckLine text="Orders, products and customers in a local SQLite cache." />
          <CheckLine text="An optional webhook secret shared with your configured notification service." />
          <CheckLine text="No analytics, advertising identifiers, or central business database." />
        </Card>

        {activeStore && (
          <>
            <Text style={styles.section}>Connected store</Text>
            <Card>
              <Text style={styles.storeName}>{activeStore.name}</Text>
              <Text style={styles.storeMeta}>Connected {formatDate(activeStore.createdAt)}</Text>
              <Button
                title="Disconnect & delete credentials"
                icon={LogOut}
                variant="danger"
                onPress={disconnect}
                style={styles.disconnectBtn}
              />
              <Text style={styles.hint}>
                To change the Application Password, disconnect and reconnect with the new one.
              </Text>
            </Card>
          </>
        )}

        <Pressable onPress={() => router.push('/settings/storage')} style={styles.storageLink}>
          <Text style={styles.storageLinkText}>Manage local data & exports →</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function InfoLine({ icon: Icon, label, value, last }: { icon: any; label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.infoLine, last && styles.infoLineLast]}>
      <Icon size={15} color={colors.primary} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function CheckLine({ text }: { text: string }) {
  return (
    <View style={styles.checkLine}>
      <CheckCircle2 size={15} color={colors.success} />
      <Text style={styles.checkText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },
  hero: { alignItems: 'center', marginTop: spacing.sm, marginBottom: spacing.sm },
  heroTitle: { ...typography.h3, fontFamily: FONT.extraBold, color: colors.textStrong, marginTop: spacing.sm },
  heroSub: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, textAlign: 'center', lineHeight: 16, marginTop: 5 },

  section: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text, marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: 3 },
  infoLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  infoLineLast: { borderBottomWidth: 0 },
  infoLabel: { fontFamily: FONT.medium, fontSize: 10.5, color: colors.muted, width: 100 },
  infoValue: { flex: 1, fontFamily: FONT.semibold, fontSize: 10.5, color: colors.text, textAlign: 'right' },
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', marginTop: spacing.sm, paddingHorizontal: spacing.xs },
  noteText: { flex: 1, fontFamily: FONT.regular, fontSize: 10, color: colors.muted, lineHeight: 15 },
  checkLine: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', paddingVertical: 7 },
  checkText: { flex: 1, fontFamily: FONT.regular, fontSize: 10.5, color: '#4B6B80', lineHeight: 16 },

  storeName: { fontFamily: FONT.bold, fontSize: 13, color: colors.text },
  storeMeta: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 3 },
  disconnectBtn: { height: 44, marginTop: spacing.md },
  hint: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.mutedLight, marginTop: spacing.sm, lineHeight: 14 },
  storageLink: { alignItems: 'center', padding: spacing.lg },
  storageLinkText: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark },
});
