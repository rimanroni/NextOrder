import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { KeyRound, LockKeyhole, Package, ShieldCheck, Store, Truck, User } from 'lucide-react-native';
import { Button, Card, Field, IconBadge, TopBar, useDialog, useHapticFeedback } from '@/components';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import {
  DEFAULT_COURIER_SETTINGS, getCourierSettings, saveCourierSettings, type CourierSettings,
} from '@/services/courier';
import { FONT, radius, spacing } from '@/theme';

export default function CourierSettingsScreen() {
  const safeBack = useSafeBack('/(tabs)/profile');
  const { activeStore } = useApp();
  const { theme } = useTheme();
  const { showAlert } = useDialog();
  const feedback = useHapticFeedback();

  const [form, setForm] = useState<CourierSettings>(DEFAULT_COURIER_SETTINGS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!activeStore) return;
    getCourierSettings(activeStore.id).then(setForm).catch(() => undefined);
  }, [activeStore]);

  const save = async () => {
    if (!activeStore) return;
    setSaving(true);
    try {
      await saveCourierSettings(activeStore.id, form);
      feedback('success');
      showAlert('Courier settings saved', 'Your Steadfast, Pathao, and RedX settings are saved on this device.');
    } catch (error) {
      showAlert('Could not save', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <TopBar title="Courier Setup" onBack={safeBack} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Text style={[styles.intro, { color: theme.colors.muted }]}>
          Enter your courier API keys to send WooCommerce orders directly from Order Details. Keys are saved locally on this device.
        </Text>

        {/* Steadfast */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <IconBadge icon={Truck} tone="green" size={18} box={38} />
            <View style={styles.cardHeaderText}>
              <Text style={[styles.cardTitle, { color: theme.colors.textStrong }]}>Steadfast Courier</Text>
              <Text style={[styles.cardSub, { color: theme.colors.muted }]}>portal.steadfast.com.bd API</Text>
            </View>
            <Switch
              value={form.steadfast.enabled}
              onValueChange={(v) => setForm((f) => ({ ...f, steadfast: { ...f.steadfast, enabled: v } }))}
              trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
            />
          </View>
          <Field
            label="API Key"
            value={form.steadfast.apiKey}
            onChangeText={(v) => setForm((f) => ({ ...f, steadfast: { ...f.steadfast, apiKey: v } }))}
            icon={KeyRound}
            placeholder="Steadfast Api-Key"
          />
          <Field
            label="Secret Key"
            value={form.steadfast.secretKey}
            onChangeText={(v) => setForm((f) => ({ ...f, steadfast: { ...f.steadfast, secretKey: v } }))}
            icon={LockKeyhole}
            placeholder="Steadfast Secret-Key"
            secure
          />
        </Card>

        {/* Pathao */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <IconBadge icon={Package} tone="red" size={18} box={38} />
            <View style={styles.cardHeaderText}>
              <Text style={[styles.cardTitle, { color: theme.colors.textStrong }]}>Pathao Courier</Text>
              <Text style={[styles.cardSub, { color: theme.colors.muted }]}>Hermes / Aladdin Merchant API</Text>
            </View>
            <Switch
              value={form.pathao.enabled}
              onValueChange={(v) => setForm((f) => ({ ...f, pathao: { ...f.pathao, enabled: v } }))}
              trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
            />
          </View>
          <Field
            label="Client ID"
            value={form.pathao.clientId}
            onChangeText={(v) => setForm((f) => ({ ...f, pathao: { ...f.pathao, clientId: v } }))}
            icon={KeyRound}
            placeholder="Pathao Client ID"
          />
          <Field
            label="Client Secret"
            value={form.pathao.clientSecret}
            onChangeText={(v) => setForm((f) => ({ ...f, pathao: { ...f.pathao, clientSecret: v } }))}
            icon={ShieldCheck}
            placeholder="Pathao Client Secret"
            secure
          />
          <Field
            label="Username (Email)"
            value={form.pathao.username}
            onChangeText={(v) => setForm((f) => ({ ...f, pathao: { ...f.pathao, username: v } }))}
            icon={User}
            placeholder="merchant@example.com"
            keyboardType="email-address"
          />
          <Field
            label="Password"
            value={form.pathao.password}
            onChangeText={(v) => setForm((f) => ({ ...f, pathao: { ...f.pathao, password: v } }))}
            icon={LockKeyhole}
            placeholder="Pathao account password"
            secure
          />
          <Field
            label="Pathao Store ID"
            value={form.pathao.storeId}
            onChangeText={(v) => setForm((f) => ({ ...f, pathao: { ...f.pathao, storeId: v } }))}
            icon={Store}
            placeholder="e.g. 12345"
            keyboardType="numeric"
          />
        </Card>

        {/* RedX */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <IconBadge icon={Truck} tone="amber" size={18} box={38} />
            <View style={styles.cardHeaderText}>
              <Text style={[styles.cardTitle, { color: theme.colors.textStrong }]}>RedX Courier</Text>
              <Text style={[styles.cardSub, { color: theme.colors.muted }]}>OpenAPI Parcel Entry</Text>
            </View>
            <Switch
              value={form.redx.enabled}
              onValueChange={(v) => setForm((f) => ({ ...f, redx: { ...f.redx, enabled: v } }))}
              trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
            />
          </View>
          <Field
            label="API Access Token"
            value={form.redx.accessToken}
            onChangeText={(v) => setForm((f) => ({ ...f, redx: { ...f.redx, accessToken: v } }))}
            icon={KeyRound}
            placeholder="RedX Bearer Token"
            secure
          />
          <Field
            label="Default Delivery Area Name"
            value={form.redx.defaultAreaName}
            onChangeText={(v) => setForm((f) => ({ ...f, redx: { ...f.redx, defaultAreaName: v } }))}
            icon={Store}
            placeholder="e.g. Dhaka"
          />
          <Field
            label="Default Delivery Area ID"
            value={form.redx.defaultAreaId}
            onChangeText={(v) => setForm((f) => ({ ...f, redx: { ...f.redx, defaultAreaId: v } }))}
            icon={Store}
            placeholder="e.g. 1"
            keyboardType="numeric"
          />
        </Card>

        <Button title={saving ? 'Saving…' : 'Save Courier Setup'} onPress={() => { void save(); }} loading={saving} style={styles.saveBtn} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 80, gap: spacing.md },
  intro: { fontFamily: FONT.regular, fontSize: 12, lineHeight: 18, marginBottom: spacing.xs },
  card: { gap: spacing.xs },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm },
  cardHeaderText: { flex: 1 },
  cardTitle: { fontFamily: FONT.bold, fontSize: 14.5 },
  cardSub: { fontFamily: FONT.regular, fontSize: 11 },
  saveBtn: { marginTop: spacing.sm, borderRadius: radius.md },
});
