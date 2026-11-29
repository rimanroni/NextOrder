import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Download, X } from 'lucide-react-native';
import { Capacitor } from '@capacitor/core';
import { colors, FONT, gradients, radius, shadows, spacing } from '@/theme';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/** Web-only install shortcut. Uses Chrome's install prompt when available. */
export function InstallAppButton() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() =>
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true));
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform() || Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
      setShowHelp(false);
    };
    const onInstalled = () => {
      setDeferred(null);
      setInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (Capacitor.isNativePlatform() || Platform.OS !== 'web' || installed) return null;

  const install = async () => {
    if (!deferred) {
      setShowHelp((value) => !value);
      return;
    }
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch {
      setShowHelp(true);
    } finally {
      setDeferred(null);
    }
  };

  return (
    <></>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  button: { borderRadius: 18, ...shadows.sm },
  gradient: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  help: {
    position: 'absolute',
    top: 44,
    right: 0,
    width: 232,
    zIndex: 60,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.divider,
    ...shadows.lg,
  },
  helpTitle: { fontFamily: FONT.bold, fontSize: 12, color: colors.textStrong, marginBottom: 5 },
  helpText: { fontFamily: FONT.regular, fontSize: 11, color: colors.muted, lineHeight: 16 },
});
