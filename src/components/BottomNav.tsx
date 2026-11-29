import React, { useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { useApp } from '@/context/AppContext';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, MessageCircle, Package, ShoppingBag, User, type LucideIcon } from 'lucide-react-native';
import { colors, FONT, gradients, layout, radius, shadows, spacing } from '@/theme';
import { useTheme } from '@/context/ThemeContext';

interface Tab {
  label: string;
  route: string;
  icon: LucideIcon;
}

const TABS: Tab[] = [
  { label: 'Home', route: '/dashboard', icon: Home },
  { label: 'Chat', route: '/chat', icon: MessageCircle },
  { label: 'Products', route: '/products', icon: Package },
  { label: 'Orders', route: '/orders', icon: ShoppingBag },
  { label: 'Profile', route: '/profile', icon: User },
];

export function supportsHaptics(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
}

/** Optional native feedback; an unavailable vibration motor never blocks an action. */
export function useHapticFeedback() {
  const { settings } = useApp();
  return useCallback((kind: 'tap' | 'success' = 'tap') => {
    if (!settings.haptics || !supportsHaptics()) return;
    const feedback = kind === 'success'
      ? Haptics.notification({ type: NotificationType.Success })
      : Haptics.impact({ style: ImpactStyle.Light });
    void feedback.catch(() => undefined);
  }, [settings.haptics]);
}

export function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const feedback = useHapticFeedback();
  const { theme } = useTheme();

  const isActive = (route: string) => {
    return pathname === route;
  };

  return (
    <View
      style={[
        styles.nav,
        {
          bottom: Math.max(insets.bottom, 10) + 6,
          backgroundColor: theme.colors.navBg,
          borderColor: theme.colors.navBorder,
        },
      ]}
    >
      {TABS.map((tab) => {
        const active = isActive(tab.route);
        const Icon = tab.icon;
        return (
          <Pressable
            key={tab.label}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: active }}
            onPress={() => { feedback(); router.push(tab.route); }}
            style={({ pressed }) => [
              styles.tab,
              active && styles.tabActive,
              pressed && styles.tabPressed,
            ]}
            hitSlop={6}
          >
            {({ pressed }) => (
              <>
                {active ? (
                  <LinearGradient
                    colors={[...theme.gradients.primary]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.iconActive, shadows.primary, pressed && { opacity: 0.88 }]}
                  >
                    <Icon size={22} color="#FFFFFF" strokeWidth={2.4} />
                  </LinearGradient>
                ) : (
                  <View
                    style={[
                      styles.iconIdle,
                      { backgroundColor: pressed ? theme.colors.sky : theme.colors.panel },
                    ]}
                  >
                    <Icon size={20} color={pressed ? theme.colors.primaryDark : theme.colors.muted} strokeWidth={pressed ? 2.3 : 1.9} />
                  </View>
                )}
                <Text
                  style={[
                    styles.label,
                    { color: active ? theme.colors.primaryDark : pressed ? theme.colors.primary : theme.colors.muted },
                    active && styles.labelActive,
                  ]}
                >
                  {tab.label}
                </Text>
                <View style={[styles.activeDot, { backgroundColor: theme.colors.primary }, active && styles.activeDotVisible]} />
              </>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 20,
    height: layout.navHeight,
    borderRadius: layout.tabBarRadius,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
    zIndex: 10,
    ...shadows.nav,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: '100%' },
  tabActive: { transform: [{ translateY: -2 }] },
  tabPressed: { transform: [{ scale: 0.91 }] },
  iconIdle: {
    width: 42,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActive: {
    width: 46,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontFamily: FONT.medium, fontSize: 10.5, color: '#6E8391' },
  labelActive: { color: colors.primaryDark, fontFamily: FONT.bold },
  activeDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.primary, opacity: 0 },
  activeDotVisible: { opacity: 1 },
});
