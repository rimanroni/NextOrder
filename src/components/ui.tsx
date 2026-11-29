import React, { useState } from 'react';
import {
  ActivityIndicator, Animated, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle, ChevronRight, CloudOff, Eye, EyeOff, RefreshCw, Search, WifiOff, X,
  type LucideIcon,
} from 'lucide-react-native';
import { colors, FONT, gradients, layout, radius, shadows, spacing, typography } from '@/theme';
import { statusStyle } from '@/utils/status';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { useDialog } from './DialogProvider';

/* -------------------------------------------------------------------- Card */

export function Card({ children, style, padded = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.colors.surface, borderColor: theme.isDark ? theme.colors.border : 'rgba(255,255,255,0.95)' },
        padded && styles.cardPad,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/* ------------------------------------------------------------------ Button */

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  title, onPress, variant = 'primary', loading, disabled, icon: Icon, style, textStyle,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  const press = (active: boolean) => {
    Animated.spring(scale, { toValue: active ? 0.97 : 1, useNativeDriver: Platform.OS !== 'web', speed: 22, bounciness: 4 }).start();
  };
  const content = (
    <Animated.View style={{ transform: [{ scale }] }}>
      <View
        style={[
          styles.button,
          variant === 'primary' && styles.buttonPrimary,
          variant === 'secondary' && styles.buttonSecondary,
          variant === 'danger' && styles.buttonDanger,
          variant === 'ghost' && styles.buttonGhost,
          disabled && styles.buttonDisabled,
          style,
        ]}
      >
        {loading ? <ActivityIndicator color={variant === 'primary' ? colors.white : colors.primary} />
          : Icon && <Icon size={18} color={variant === 'primary' ? colors.white : colors.primary} strokeWidth={2.4} />}
        <Text style={[
          styles.buttonText,
          variant === 'primary' && { color: colors.white },
          variant === 'secondary' && { color: colors.primary },
          variant === 'danger' && { color: colors.danger },
          variant === 'ghost' && { color: colors.muted },
          textStyle,
        ]}>{title}</Text>
      </View>
    </Animated.View>
  );
  if (variant === 'primary') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
        aria-busy={!!loading}
        disabled={disabled || loading}
        onPressIn={() => press(true)}
        onPressOut={() => press(false)}
        onPress={onPress}
        style={style ? undefined : shadows.primary}
      >
        <LinearGradient colors={[...gradientsPrimary()]} style={[styles.button, styles.buttonPrimary, disabled && styles.buttonDisabled, style]}>
          {loading ? <ActivityIndicator color={colors.white} />
            : Icon && <Icon size={18} color={colors.white} strokeWidth={2.4} />}
          <Text style={[styles.buttonText, { color: colors.white }, textStyle]}>{title}</Text>
        </LinearGradient>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      aria-busy={!!loading}
      disabled={disabled || loading}
      onPressIn={() => press(true)}
      onPressOut={() => press(false)}
      onPress={onPress}
    >
      {content}
    </Pressable>
  );
}

function gradientsPrimary(): readonly [string, string] {
  return [gradients.primary[0], gradients.primary[1]];
}

/* --------------------------------------------------------------- IconBadge */

export type IconTone = 'blue' | 'cyan' | 'green' | 'amber' | 'violet' | 'pink' | 'red';

export function IconBadge({
  icon: Icon, tone = 'blue', size = 20, box = 44, style,
}: {
  icon: LucideIcon;
  tone?: IconTone;
  size?: number;
  box?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const gradientMap: Record<IconTone, readonly [string, string]> = {
    blue: gradients.iconBlue, cyan: gradients.iconCyan, green: gradients.iconGreen,
    amber: gradients.iconAmber, violet: gradients.iconViolet, pink: gradients.iconPink,
    red: gradients.iconRed,
  };
  return (
    <View style={[styles.iconTile, { width: box, height: box, borderRadius: box * 0.32 }, style]}>
      <LinearGradient
        colors={[...gradientMap[tone]]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.fill}
      >
        <View style={styles.iconGloss} pointerEvents="none" />
        <Icon size={size} color={colors.white} strokeWidth={2.3} />
      </LinearGradient>
    </View>
  );
}

/* -------------------------------------------------------------- StatusChip */

export function StatusChip({ status, small = false }: { status: string; small?: boolean }) {
  const style = statusStyle(status);
  return (
    <View style={[styles.chip, { backgroundColor: style.bg, flexShrink: 0 }]}>
      <View style={[styles.chipDot, { backgroundColor: style.color }]} />
      <Text style={[styles.chipText, { color: style.color, fontSize: small ? 10 : 11 }]} numberOfLines={1}>{style.label}</Text>
    </View>
  );
}

/* ------------------------------------------------------------ SectionHeader */

export function SectionHeader({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action && (
        <Pressable onPress={onPress} hitSlop={8}>
          <Text style={styles.sectionAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

/* --------------------------------------------------------------- Screen */

export function Screen({
  children, scroll = true, refresh, refreshing, bottomPad = true, keyboard = false, style,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  refresh?: () => void;
  refreshing?: boolean;
  bottomPad?: boolean;
  keyboard?: boolean;
  style?: ViewStyle;
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const inner = (
    <View style={[styles.screenContent, bottomPad && { paddingBottom: insets.bottom + layout.navHeight + 34 }, style]}>
      {children}
    </View>
  );
  return (
    <LinearGradient colors={[...theme.gradients.screen]} style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        {keyboard ? (
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {inner}
          </KeyboardAvoidingView>
        ) : inner}
      </SafeAreaView>
    </LinearGradient>
  );
}

export function ScrollScreen({
  children, refresh, refreshing, bottomPad = true, style,
}: {
  children: React.ReactNode;
  refresh?: () => void;
  refreshing?: boolean;
  bottomPad?: boolean;
  style?: ViewStyle;
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  return (
    <LinearGradient colors={[...theme.gradients.screen]} style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.screenContent,
            bottomPad && { paddingBottom: insets.bottom + layout.navHeight + 34 },
            style,
          ]}
          refreshControl={refresh ? <RefreshControl refreshing={!!refreshing} onRefresh={refresh} tintColor={theme.colors.primary} /> : undefined}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

/* ------------------------------------------------------------------- TopBar */

export function TopBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  return (
    <View style={[styles.topbar, { paddingTop: Math.max(insets.top, 8) + spacing.sm, paddingHorizontal: spacing.lg }]}>
      <Pressable
        onPress={onBack}
        style={({ pressed }) => [styles.backBtn, shadows.sm, pressed && { opacity: 0.75, transform: [{ scale: 0.94 }] }]}
        hitSlop={10}
      >
        <LinearGradient colors={[theme.colors.surface, theme.colors.sky]} style={styles.backFill}>
          <ChevronRight size={20} color={theme.colors.primaryDark} strokeWidth={2.6} style={{ transform: [{ rotate: '180deg' }] }} />
        </LinearGradient>
      </Pressable>
      <Text style={[styles.topbarTitle, { color: theme.colors.textStrong }]} numberOfLines={1}>{title}</Text>
      <View style={styles.topbarRight}>{right}</View>
    </View>
  );
}

/* -------------------------------------------------------------- Info banners */

export function OfflineBanner({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <View style={styles.banner}>
      <WifiOff size={16} color={colors.warning} strokeWidth={2.2} />
      <Text style={styles.bannerText}>You are offline. Showing data saved on this device.</Text>
    </View>
  );
}

export function SyncStrip({ lastSync, offline, pending, scope = 'store' }: { lastSync: number | null; offline: boolean; pending?: number; scope?: 'orders' | 'store' }) {
  const { syncing, syncProgress, ordersRefreshing, autoOrdersActive, settings, refresh, refreshOrders } = useApp();
  const { showAlert } = useDialog();
  const busy = scope === 'orders' ? ordersRefreshing : syncing;
  const downloading = scope === 'orders' ? ordersRefreshing || syncProgress?.resource === 'orders' : syncing;
  const retrySync = () => {
    const action = scope === 'orders' ? refreshOrders : refresh;
    void action(true).catch((error: unknown) => {
      showAlert('Sync could not start', error instanceof Error ? error.message : 'Could not access your store data. Please try again.');
    });
  };
  const text = downloading
    ? `Syncing…${lastSync ? ` · Last synced ${new Date(lastSync).toLocaleString()}` : ' · First download'}`
    : offline
      ? (lastSync ? `Offline · cached ${new Date(lastSync).toLocaleString()}` : 'Offline · No successful sync yet')
      : (lastSync ? `Last synced ${new Date(lastSync).toLocaleString()}` : 'Not synced yet');
  return (
    <View style={styles.syncStrip}>
      {offline ? <CloudOff size={13} color={colors.muted} /> : <RefreshCw size={13} color={colors.muted} />}
      <View style={styles.syncLabels}>
        <Text style={styles.syncText}>{text}</Text>
        {scope === 'orders' && <Text style={styles.syncAutoText}>{!settings.backgroundSync ? 'Automatic order updates off' : offline ? 'Auto checks paused · offline' : autoOrdersActive ? 'Orders auto-check while open' : 'Auto checks paused while hidden'}</Text>}
      </View>
      {!!pending && (
        <View style={styles.pendingPill}>
          <Text style={styles.pendingText}>{pending} pending</Text>
        </View>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={scope === 'orders' ? 'Refresh orders now' : 'Refresh store data'} accessibilityState={{ disabled: busy }} disabled={busy} onPress={retrySync} style={styles.syncRefresh}>
        <RefreshCw size={13} color={busy ? colors.muted : colors.primaryDark} />
        <Text style={[styles.syncRefreshText, busy && { color: colors.muted }]}>{busy ? 'Syncing' : 'Refresh'}</Text>
      </Pressable>
    </View>
  );
}

export function WarningBanner({ text }: { text: string }) {
  return (
    <View style={styles.warning}>
      <AlertTriangle size={17} color={colors.warning} strokeWidth={2.2} />
      <Text style={styles.warningText}>{text}</Text>
    </View>
  );
}

/* --------------------------------------------------------------- EmptyState */

export function EmptyState({
  icon: Icon, title, message, actionLabel, onAction, actionLoading,
}: {
  icon: LucideIcon; title: string; message: string; actionLabel?: string; onAction?: () => void; actionLoading?: boolean;
}) {
  return (
    <View style={styles.empty}>
      <IconBadge icon={Icon} tone="blue" size={26} box={68} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {actionLabel && <Button title={actionLabel} onPress={onAction} loading={actionLoading} style={styles.emptyButton} />}
    </View>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

/* ---------------------------------------------------------------------- Field */

export function Field({
  label, value, onChangeText, icon: Icon, placeholder, secure, autoCapitalize = 'none', keyboardType = 'default', editable = true,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  icon?: LucideIcon;
  placeholder?: string;
  secure?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  keyboardType?: 'default' | 'url' | 'email-address' | 'phone-pad' | 'numeric';
  editable?: boolean;
}) {
  const [visible, setVisible] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const { theme } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: theme.colors.muted }]}>{label}</Text>
      <View
        style={[
          styles.inputWrap,
          { backgroundColor: theme.colors.surface, borderColor: focused ? theme.colors.primary : theme.colors.border },
          focused && styles.inputWrapFocused,
        ]}
      >
        {Icon && (
          <LinearGradient colors={[theme.colors.sky, theme.colors.surface]} style={styles.fieldIcon}>
            <Icon size={17} color={theme.colors.primaryDark} strokeWidth={2.3} />
          </LinearGradient>
        )}
        <TextInput
          value={value}
          editable={editable}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.mutedLight}
          secureTextEntry={secure && !visible}
          autoCapitalize={autoCapitalize}
          keyboardType={keyboardType}
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: theme.colors.text }]}
        />
        {secure && (
          <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'} disabled={!editable} onPress={() => setVisible((v) => !v)} hitSlop={10} style={[styles.eyeBtn, { backgroundColor: theme.colors.panel }]}>
            {visible
              ? <EyeOff size={17} color={theme.colors.primaryDark} strokeWidth={2.2} />
              : <Eye size={17} color={theme.colors.primaryDark} strokeWidth={2.2} />}
          </Pressable>
        )}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------- SearchField */

export function SearchField({
  value, onChangeText, placeholder, style,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [focused, setFocused] = React.useState(false);
  const { theme } = useTheme();
  return (
    <View style={[styles.searchWrap, { backgroundColor: theme.colors.surface, borderColor: focused ? theme.colors.primary : theme.colors.border }, style]}>
      <LinearGradient colors={[theme.colors.sky, theme.colors.surface]} style={styles.searchIcon}>
        <Search size={17} color={theme.colors.primaryDark} strokeWidth={2.3} />
      </LinearGradient>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.mutedLight}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.searchInput, { color: theme.colors.text }]}
        autoCorrect={false}
      />
      {!!value && (
        <Pressable onPress={() => onChangeText('')} hitSlop={10} style={[styles.searchClear, { backgroundColor: theme.colors.panel }]}>
          <X size={15} color={theme.colors.muted} strokeWidth={2.3} />
        </Pressable>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------- styles */

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.95)',
    ...shadows.sm,
  },
  cardPad: { padding: spacing.lg },
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  iconTile: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    ...shadows.icon,
  },
  iconGloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '48%',
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderBottomLeftRadius: 999,
    borderBottomRightRadius: 999,
  },

  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, height: 52, paddingHorizontal: spacing.xl },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { backgroundColor: colors.sky },
  buttonDanger: { backgroundColor: colors.dangerBg },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { fontFamily: FONT.bold, fontSize: 14, flexShrink: 1, textAlign: 'center' },

  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  chipDot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontFamily: FONT.semibold },

  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xxl, marginBottom: spacing.md, paddingHorizontal: 2 },
  sectionTitle: { ...typography.h3, fontFamily: FONT.bold },
  sectionAction: { fontFamily: FONT.semibold, fontSize: 12, color: colors.primaryDark },

  screen: { flex: 1 },
  safe: { flex: 1 },
  flex: { flex: 1 },
  screenContent: { paddingHorizontal: layout.screenPadding, paddingTop: spacing.sm },

  topbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  backBtn: { width: 38, height: 38, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  backFill: { width: '100%', height: '100%', borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  topbarTitle: { flex: 1, textAlign: 'center', fontFamily: FONT.bold, fontSize: 16, color: colors.text },
  topbarRight: { width: 38, alignItems: 'flex-end' },

  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.warningBg, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.md },
  bannerText: { flex: 1, fontFamily: FONT.medium, fontSize: 11, color: '#A96A05' },
  syncStrip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2, marginTop: spacing.sm, marginBottom: spacing.md },
  syncText: { fontFamily: FONT.medium, fontSize: 11, color: colors.muted },
  syncLabels: { flex: 1, gap: 3 },
  syncAutoText: { fontFamily: FONT.medium, fontSize: 12, color: colors.primaryDark },
  syncRefresh: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 7, paddingHorizontal: 5, borderRadius: radius.xs },
  syncRefreshText: { fontFamily: FONT.semibold, fontSize: 10, color: colors.primaryDark },
  pendingPill: { backgroundColor: colors.infoBg, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
  pendingText: { fontFamily: FONT.bold, fontSize: 10, color: colors.info },
  warning: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.warningBg, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  warningText: { flex: 1, fontFamily: FONT.medium, fontSize: 11, color: '#A96A05', lineHeight: 16 },

  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64, gap: spacing.md },
  emptyTitle: { fontFamily: FONT.bold, fontSize: 16, color: colors.text, marginTop: spacing.sm },
  emptyMessage: { fontFamily: FONT.regular, fontSize: 12, color: colors.muted, textAlign: 'center', maxWidth: 260, lineHeight: 18 },
  emptyButton: { marginTop: spacing.sm, alignSelf: 'center' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, minHeight: 220 },
  loadingText: { fontFamily: FONT.medium, fontSize: 12, color: colors.muted },

  field: { marginBottom: spacing.md },
  fieldLabel: { fontFamily: FONT.semibold, fontSize: 12, color: '#456276', marginBottom: 7, marginLeft: 3 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 52, backgroundColor: colors.white, borderRadius: radius.md, paddingHorizontal: spacing.sm, borderWidth: 1.5, borderColor: '#E6F5FD', overflow: 'hidden', ...shadows.sm },
  inputWrapFocused: { borderWidth: 1.5 },
  fieldIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  eyeBtn: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.panel },
  input: { flex: 1, fontFamily: FONT.medium, fontSize: 13, color: colors.text, paddingVertical: 0 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 46, backgroundColor: colors.white, borderRadius: radius.sm, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: '#E6F5FD', overflow: 'hidden', ...shadows.sm },
  searchIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  searchInput: { flex: 1, fontFamily: FONT.regular, fontSize: 12.5, color: colors.text, paddingVertical: 0 },
  searchClear: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.panel },
});
