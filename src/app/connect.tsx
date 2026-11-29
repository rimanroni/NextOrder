import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { CheckCircle2, Globe, KeyRound, LockKeyhole } from 'lucide-react-native';
import { Button, Field, InstallAppButton, Screen } from '@/components';
import { Logo } from '@/components/Logo';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';

export default function ConnectScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string; username?: string }>();
  const { connectStore } = useApp();
  const { theme } = useTheme();
  const [url, setUrl] = useState(params.url || '');
  const [username, setUsername] = useState(params.username || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [connectionStage, setConnectionStage] = useState('Checking your website…');
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const connectionRequest = useRef<AbortController | null>(null);
  const progressAnim = useRef(new Animated.Value(0)).current;

  const stepIndex = connectionStage.includes('Saving') ? 2
    : connectionStage.includes('Verifying') ? 1
    : 0;

  useEffect(() => {
    if (!busy) {
      progressAnim.setValue(0);
      return;
    }
    const target = stepIndex === 0 ? 0.34 : stepIndex === 1 ? 0.7 : 0.94;
    Animated.timing(progressAnim, { toValue: target, duration: 420, useNativeDriver: false }).start();
  }, [busy, stepIndex, progressAnim]);

  useEffect(() => () => { connectionRequest.current?.abort(); }, []);

  const submit = async () => {
    if (connectionRequest.current) return;
    setError(null);
    if (!url.trim() || !username.trim() || !password.trim()) {
      setError('Please fill in all three fields.');
      return;
    }
    const controller = new AbortController();
    connectionRequest.current = controller;
    setConnectionStage('Checking your website…');
    setBusy(true);
    try {
      await connectStore(url, username, password, {
        signal: controller.signal,
        onProgress: (message) => { if (!controller.signal.aborted) setConnectionStage(message); },
      });
      if (!controller.signal.aborted) {
        connectionRequest.current = null;
        setPassword('');
        router.replace('/dashboard');
      } else {
        setError('Connection cancelled. You can try again.');
      }
    } catch (e: unknown) {
      setError(controller.signal.aborted
        ? 'Connection cancelled. You can try again.'
        : e instanceof Error ? e.message : 'Could not connect. Check your details and try again.');
    } finally {
      if (connectionRequest.current === controller) connectionRequest.current = null;
      setBusy(false);
    }
  };

  const cancelConnection = () => {
    setConnectionStage('Cancelling…');
    connectionRequest.current?.abort();
  };

  return (
    <Screen scroll={false} bottomPad={false}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.installRow}>
          <InstallAppButton />
        </View>

        <View style={styles.brand}>
          <Logo size={62} />
          <Text style={[styles.title, { color: theme.colors.textStrong }]}>Connect your store</Text>
          <Text style={[styles.subtitle, { color: theme.colors.muted }]}>Connect your WooCommerce website to manage orders, products and customers. Your data stays on this device.</Text>
        </View>

        <View style={[styles.form, { backgroundColor: theme.colors.surface }]}>
          <Field label="Website URL" value={url} onChangeText={setUrl} icon={Globe} placeholder="https://yourstore.com" keyboardType="url" autoCapitalize="none" editable={!busy} />
          <Field label="Username" value={username} onChangeText={setUsername} icon={KeyRound} placeholder="your_username" autoCapitalize="none" editable={!busy} />
          <Field label="Application Password" value={password} onChangeText={setPassword} icon={LockKeyhole} placeholder="xxxx xxxx xxxx xxxx" secure autoCapitalize="none" editable={!busy} />

          {!!error && (
            <View style={styles.errorBox} accessibilityLiveRegion="polite">
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <Button title={busy ? connectionStage : 'Connect Store'} onPress={() => { void submit(); }} loading={busy} style={styles.cta} />
          {busy && (
            <View style={[styles.connectionProgress, { backgroundColor: theme.colors.panel, borderColor: theme.colors.border }]} accessibilityLiveRegion="polite">
              <View style={styles.progressHeader}>
                <Text style={[styles.progressHeaderTitle, { color: theme.colors.textStrong }]}>Connecting store…</Text>
                <Text style={[styles.progressPercent, { color: theme.colors.primaryDark }]}>
                  {stepIndex === 0 ? '35%' : stepIndex === 1 ? '70%' : '95%'}
                </Text>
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
              <View style={styles.stepsList}>
                {[
                  'Checking website & REST API',
                  'Verifying store credentials',
                  'Saving secure connection',
                ].map((label, idx) => {
                  const done = idx < stepIndex;
                  const active = idx === stepIndex;
                  return (
                    <View key={label} style={styles.stepRow}>
                      {done ? (
                        <CheckCircle2 size={15} color={theme.colors.success} />
                      ) : active ? (
                        <ActivityIndicator size="small" color={theme.colors.primary} style={{ width: 15, height: 15 }} />
                      ) : (
                        <View style={[styles.stepDot, { borderColor: theme.colors.mutedLight }]} />
                      )}
                      <Text
                        style={[
                          styles.stepLabel,
                          { color: done ? theme.colors.success : active ? theme.colors.textStrong : theme.colors.muted },
                          active && { fontFamily: FONT.semibold },
                        ]}
                      >
                        {label}
                      </Text>
                    </View>
                  );
                })}
              </View>
              {connectionStage !== 'Saving your connection…' && connectionStage !== 'Cancelling…' && (
                <Pressable accessibilityRole="button" onPress={cancelConnection} style={styles.cancelConnection}>
                  <Text style={[styles.cancelText, { color: theme.colors.primaryDark }]}>Cancel connection</Text>
                </Pressable>
              )}
            </View>
          )}

          <Pressable onPress={() => setShowHelp((v) => !v)} style={styles.helpToggle}>
            <Text style={styles.helpToggleText}>How do I get an Application Password?</Text>
          </Pressable>

          {showHelp && (
            <View style={styles.helpBox}>
              <Text style={styles.helpText}>
                1. In WordPress, go to Users → Profile.{'\n'}
                2. Scroll to Application Passwords.{'\n'}
                3. Name it “NextOrder” and click Add New.{'\n'}
                4. Copy the generated password and paste it above. Your normal login password will not work with the REST API.
              </Text>
              <Pressable
                onPress={() => WebBrowser.openBrowserAsync('https://wordpress.org/documentation/article/application-passwords/')}
                style={styles.helpLink}
              >
                <Text style={styles.helpLinkText}>Open the WordPress guide</Text>
              </Pressable>
            </View>
          )}

        
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingTop: spacing.xxl, paddingBottom: spacing.xxxl },
  installRow: { alignSelf: 'flex-end', paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  brand: { alignItems: 'center', marginBottom: spacing.xxl },
  title: { ...typography.h1, fontFamily: FONT.extraBold, fontSize: 24, marginTop: spacing.lg, textAlign: 'center' },
  subtitle: { fontFamily: FONT.regular, fontSize: 12.5, color: colors.muted, textAlign: 'center', lineHeight: 19, marginTop: spacing.sm, paddingHorizontal: spacing.md },
  form: { backgroundColor: colors.white, borderRadius: radius.xl, padding: spacing.lg, ...shadows.md },
  cta: { marginTop: spacing.sm },
  errorBox: { backgroundColor: colors.dangerBg, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.md },
  errorText: { fontFamily: FONT.medium, fontSize: 14, color: '#B93E3E', lineHeight: 20 },
  connectionProgress: { marginTop: spacing.md, gap: spacing.sm, borderRadius: radius.md, padding: spacing.md, borderWidth: 1 },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressHeaderTitle: { fontFamily: FONT.bold, fontSize: 12.5 },
  progressPercent: { fontFamily: FONT.extraBold, fontSize: 12.5 },
  progressTrack: { height: 7, borderRadius: radius.pill, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.pill },
  stepsList: { gap: 7, marginTop: 2 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepDot: { width: 15, height: 15, borderRadius: 8, borderWidth: 1.5 },
  stepLabel: { fontFamily: FONT.regular, fontSize: 12 },
  progressText: { fontFamily: FONT.regular, fontSize: 12, color: colors.muted, textAlign: 'center', lineHeight: 18 },
  cancelConnection: { alignSelf: 'center', padding: spacing.sm },
  cancelText: { fontFamily: FONT.semibold, fontSize: 14, color: colors.primaryDark },
  helpToggle: { alignSelf: 'center', paddingVertical: spacing.md },
  helpToggleText: { fontFamily: FONT.semibold, fontSize: 12, color: colors.primaryDark },
  helpBox: { backgroundColor: colors.panel, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  helpText: { fontFamily: FONT.regular, fontSize: 11.5, color: colors.text, lineHeight: 18 },
  helpLink: { marginTop: spacing.sm },
  helpLinkText: { fontFamily: FONT.semibold, fontSize: 11.5, color: colors.primary },
  secureNote: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.sky, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md },
  secureText: { flex: 1, fontFamily: FONT.regular, fontSize: 10.5, color: '#4B7691', lineHeight: 16 },
});
