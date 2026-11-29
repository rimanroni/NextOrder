import React, { useCallback, useState } from 'react';
import {
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowUpRight, CheckCircle2, CircleHelp, Copy, ExternalLink, KeyRound, RefreshCw, Send, ShieldCheck, Webhook,
} from 'lucide-react-native';
import { Button, Card, IconBadge, TopBar, WarningBanner, useDialog } from '@/components';
import { useApp } from '@/context/AppContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import {
  getBridgeUrl, registerBridgeDevice, registerWooWebhooks, sendBridgeTest, setBridgeUrl,
} from '@/services/bridge';
import { copyText } from '@/services/export';
import { getPushToken } from '@/services/credentials';
import { getNotificationCapabilities } from '@/services/notifications';
import { colors, FONT, radius, spacing, typography } from '@/theme';
import { maskSecret } from '@/utils/url';

interface Result { ok: boolean; message: string }

export default function WebhookSettingsScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/settings');
  const { activeStore } = useApp();
  const { showAlert } = useDialog();
  const [url, setUrl] = useState('');
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [capabilities, setCapabilities] = useState<Awaited<ReturnType<typeof getNotificationCapabilities>> | null>(null);

  const load = useCallback(async () => {
    setSavedUrl(await getBridgeUrl());
    setToken(await getPushToken());
    setCapabilities(await getNotificationCapabilities());
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const run = async (key: string, action: () => Promise<Result>) => {
    setBusy(key);
    setResult(null);
    try {
      const outcome = await action();
      setResult(outcome);
      await load();
    } catch (error: unknown) {
      setResult({ ok: false, message: error instanceof Error ? error.message : 'The request could not be completed. Try again.' });
    } finally {
      setBusy(null);
    }
  };

  const saveUrl = () => {
    void run('save', async () => {
      const outcome = await setBridgeUrl(url);
      if (outcome.ok) setUrl('');
      return outcome;
    });
  };

  const deliveryUrl = savedUrl && activeStore
    ? `${savedUrl}/webhook/woocommerce?store=${encodeURIComponent(activeStore.id)}`
    : null;

  return (
    <View style={styles.root}>
      <TopBar title="Remote notification setup" onBack={safeBack} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={styles.hero}>
          <IconBadge icon={Webhook} tone="violet" size={24} />
          <Text style={styles.heroTitle}>Optional remote order alerts</Text>
          <Text style={styles.heroSub}>
            WooCommerce can send webhooks to your own notification service, which delivers Firebase push messages to Android. This external service is optional and is not bundled with the app.
          </Text>
        </Card>

        <View style={styles.flow}>
          <FlowStep number="1" label="WooCommerce" sub="new order webhook" tone="blue" />
          <ArrowUpRight size={15} color={colors.mutedLight} style={{ transform: [{ rotate: '90deg' }] }} />
          <FlowStep number="2" label="Your push service" sub="verify + relay" tone="violet" />
          <ArrowUpRight size={15} color={colors.mutedLight} style={{ transform: [{ rotate: '90deg' }] }} />
          <FlowStep number="3" label="This phone" sub="Firebase push" tone="green" />
        </View>

        <Text style={styles.section}>1 · Notification service URL</Text>
        <Card>
          <Text style={styles.cardText}>
            Enter the HTTPS URL of a service that implements the NextOrder push-bridge API. It must verify WooCommerce webhooks and deliver Firebase messages to registered Android devices.
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              value={url}
              onChangeText={setUrl}
              placeholder={savedUrl || 'https://your-notification-service.example'}
              placeholderTextColor={colors.mutedLight}
              autoCapitalize="none"
              keyboardType="url"
              style={styles.input}
            />
            <Pressable onPress={saveUrl} disabled={!url.trim() || busy !== null} style={styles.saveBtn}>
              <CheckCircle2 size={17} color={colors.white} />
            </Pressable>
          </View>
          {!!savedUrl && (
            <View style={styles.savedRow}>
              <Text style={styles.savedLabel}>Saved URL</Text>
              <Text style={styles.savedValue} numberOfLines={1}>{savedUrl}</Text>
              <Pressable onPress={() => copyText(savedUrl)} hitSlop={8}>
                <Copy size={15} color={colors.primary} />
              </Pressable>
            </View>
          )}
          <Pressable
            onPress={() => {
              showAlert(
                'External notification service',
                'This app includes the client integration, not a hosted push server. Your backend must verify WooCommerce webhook signatures, authenticate device registration and send Firebase messages. Android also needs its own google-services.json. In-app alerts work without this setup.',
              );
            }}
            style={styles.helpLink}
          >
            <CircleHelp size={14} color={colors.primaryDark} />
            <Text style={styles.helpLinkText}>What does remote push require?</Text>
            <ExternalLink size={13} color={colors.primary} />
          </Pressable>
        </Card>

        <Text style={styles.section}>2 · Device registration</Text>
        <Card>
          <StatusLine
            icon={KeyRound}
            label="Device push token"
            value={token ? maskSecret(token) : 'Not available'}
            ok={!!token}
          />
          <StatusLine
            icon={ShieldCheck}
            label="Webhook secret"
            value={activeStore ? maskSecret(activeStore.bridgeSecret) : 'No active store'}
            ok={!!activeStore}
          />
          <Button
            title={busy === 'register' ? 'Registering…' : 'Register this device'}
            icon={RefreshCw}
            variant="secondary"
            disabled={!capabilities?.remotePushSupported || !savedUrl || !token || busy !== null}
            loading={busy === 'register'}
            onPress={() => run('register', registerBridgeDevice)}
            style={styles.actionBtn}
          />
          <Text style={styles.hint}>
            Registration shares this device’s push token and the store webhook secret with your configured service. Only register a service you control.
          </Text>
        </Card>

        <Text style={styles.section}>3 · WooCommerce webhooks</Text>
        <Card>
          <Text style={styles.cardText}>
            Create the two WooCommerce webhooks after your external service and Android device registration are ready.
          </Text>
          {!!deliveryUrl && (
            <View style={styles.deliveryBox}>
              <Text style={styles.deliveryLabel}>Delivery URL (copy for manual setup)</Text>
              <Pressable onPress={() => copyText(deliveryUrl)} style={styles.deliveryRow}>
                <Text style={styles.deliveryUrl} numberOfLines={2}>{deliveryUrl}</Text>
                <Copy size={15} color={colors.primary} />
              </Pressable>
            </View>
          )}
          <Button
            title={busy === 'webhooks' ? 'Creating…' : 'Register webhooks automatically'}
            icon={Webhook}
            disabled={!capabilities?.remotePushConfigured || !savedUrl || !activeStore || busy !== null}
            loading={busy === 'webhooks'}
            onPress={() => run('webhooks', registerWooWebhooks)}
            style={styles.actionBtn}
          />
          <Text style={styles.hint}>
            Requires a WooCommerce account with permission to manage webhooks. Existing webhooks with the same delivery URL are skipped.
          </Text>
        </Card>

        <Text style={styles.section}>4 · Test delivery</Text>
        <Card>
          <Text style={styles.cardText}>Send a test request through your configured service. Confirm that the device actually receives it before relying on remote alerts.</Text>
          <Button
            title={busy === 'test' ? 'Sending…' : 'Send test push'}
            icon={Send}
            disabled={!capabilities?.remotePushConfigured || !savedUrl || busy !== null}
            loading={busy === 'test'}
            onPress={() => run('test', sendBridgeTest)}
            style={styles.actionBtn}
          />
        </Card>

        {result && (
          <View style={[styles.result, result.ok ? styles.resultOk : styles.resultFail]}>
            {result.ok ? <CheckCircle2 size={16} color={colors.success} /> : <ShieldCheck size={16} color={colors.danger} />}
            <Text style={[styles.resultText, { color: result.ok ? colors.success : colors.danger }]}>{result.message}</Text>
          </View>
        )}

        <WarningBanner text={capabilities?.detail || "Remote push setup is optional. Automatic synchronization runs while the app is open."} />

        <Pressable onPress={() => router.push('/settings/notifications')} style={styles.moreLink}>
          <Text style={styles.moreLinkText}>Notification preferences →</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function FlowStep({ number, label, sub, tone }: { number: string; label: string; sub: string; tone: 'blue' | 'violet' | 'green' }) {
  const bg = tone === 'blue' ? colors.infoBg : tone === 'violet' ? colors.violetBg : colors.successBg;
  const fg = tone === 'blue' ? colors.info : tone === 'violet' ? colors.violet : colors.success;
  return (
    <View style={styles.flowStep}>
      <View style={[styles.flowNumber, { backgroundColor: bg }]}>
        <Text style={[styles.flowNumberText, { color: fg }]}>{number}</Text>
      </View>
      <Text style={styles.flowLabel} numberOfLines={1}>{label}</Text>
      <Text style={styles.flowSub} numberOfLines={1}>{sub}</Text>
    </View>
  );
}

function StatusLine({ icon: Icon, label, value, ok }: { icon: any; label: string; value: string; ok: boolean }) {
  return (
    <View style={styles.statusLine}>
      <Icon size={15} color={ok ? colors.success : colors.muted} />
      <Text style={styles.statusLabel}>{label}</Text>
      <Text style={[styles.statusValue, { color: ok ? colors.text : colors.muted }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },
  hero: { alignItems: 'center', marginTop: spacing.sm, marginBottom: spacing.md },
  heroTitle: { ...typography.h3, fontFamily: FONT.extraBold, color: colors.textStrong, marginTop: spacing.sm },
  heroSub: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, textAlign: 'center', lineHeight: 16, marginTop: 5 },

  flow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  flowStep: { flex: 1, alignItems: 'center' },
  flowNumber: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  flowNumberText: { fontFamily: FONT.extraBold, fontSize: 12 },
  flowLabel: { fontFamily: FONT.semibold, fontSize: 9.5, color: colors.text, marginTop: 5 },
  flowSub: { fontFamily: FONT.regular, fontSize: 8.5, color: colors.muted, marginTop: 1 },

  section: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text, marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: 3 },
  cardText: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, lineHeight: 16 },
  inputRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  input: { flex: 1, height: 46, backgroundColor: colors.panel, borderRadius: radius.sm, paddingHorizontal: spacing.md, fontFamily: FONT.regular, fontSize: 11, color: colors.text },
  saveBtn: { width: 46, height: 46, borderRadius: radius.sm, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  savedLabel: { fontFamily: FONT.semibold, fontSize: 10, color: colors.muted },
  savedValue: { flex: 1, fontFamily: FONT.regular, fontSize: 10, color: colors.primaryDark },
  helpLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  helpLinkText: { flex: 1, fontFamily: FONT.bold, fontSize: 10.5, color: colors.primaryDark },

  statusLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.divider },
  statusLabel: { fontFamily: FONT.medium, fontSize: 10.5, color: colors.muted, width: 105 },
  statusValue: { flex: 1, fontFamily: FONT.semibold, fontSize: 10.5, textAlign: 'right' },
  actionBtn: { height: 44, marginTop: spacing.md },
  hint: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.mutedLight, marginTop: spacing.sm, lineHeight: 14 },
  deliveryBox: { backgroundColor: colors.panel, borderRadius: radius.sm, padding: spacing.md, marginTop: spacing.md },
  deliveryLabel: { fontFamily: FONT.semibold, fontSize: 9.5, color: colors.muted },
  deliveryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 5 },
  deliveryUrl: { flex: 1, fontFamily: FONT.regular, fontSize: 9.5, color: colors.primaryDark, lineHeight: 14 },

  result: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, borderRadius: radius.sm, padding: spacing.md, marginTop: spacing.md },
  resultOk: { backgroundColor: colors.successBg },
  resultFail: { backgroundColor: colors.dangerBg },
  resultText: { flex: 1, fontFamily: FONT.medium, fontSize: 10.5, lineHeight: 15 },
  moreLink: { alignItems: 'center', padding: spacing.lg },
  moreLinkText: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark },
});
