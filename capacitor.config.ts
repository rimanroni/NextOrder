import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nextorder.app',
  appName: 'NextOrder',
  webDir: 'dist',
  // Capacitor's verbose bridge logs can include native plugin arguments.
  // Vault values and HTTP Authorization headers must never reach those logs.
  loggingBehavior: 'none',
  // Production loads the built assets in the APK. server.url is intentionally absent.
  plugins: {
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover' },
    LocalNotifications: { smallIcon: 'notification_icon' },
  },
};

export default config;
