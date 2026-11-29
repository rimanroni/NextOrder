import React, { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { RefreshCw, TriangleAlert } from 'lucide-react-native';
import { AppProvider, useApp } from '@/context/AppContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { BottomNav, Button, DialogProvider, IconBadge, LoadingState, OrderToast } from '@/components';
import { SyncNotice } from '@/components/SyncNotice';
import { getLastNotificationResponse, onNotificationResponse } from '@/services/notifications';
import { useRouter } from '@/adapters/router';
import { colors, FONT, spacing } from '@/theme';
import HomeScreen from '@/app/(tabs)/index';
import ChatScreen from '@/app/(tabs)/chat';
import ProductsScreen from '@/app/(tabs)/products';
import OrdersScreen from '@/app/(tabs)/orders';
import ProfileScreen from '@/app/(tabs)/profile';
import ConnectScreen from '@/app/connect';
import CustomersScreen from '@/app/customers';
import InventoryScreen from '@/app/inventory';
import AnalyticsScreen from '@/app/analytics';
import NotificationsScreen from '@/app/notifications';
import StoreSelectorScreen from '@/app/store-selector';
import OrderDetailScreen from '@/app/order/[id]';
import ProductDetailScreen from '@/app/product/[id]';
import CustomerDetailScreen from '@/app/customer/[id]';
import SettingsScreen from '@/app/settings/index';
import NotificationSettingsScreen from '@/app/settings/notifications';
import SecurityScreen from '@/app/settings/security';
import StorageScreen from '@/app/settings/storage';
import WebhookSettingsScreen from '@/app/settings/webhook';
import CourierSettingsScreen from '@/app/settings/courier';

function NotificationNavigation() {
  const app = useApp();
  const appRef = useRef(app);
  appRef.current = app;
  const router = useRouter();

  const open = useCallback(async (data: Record<string, unknown>) => {
    const current = appRef.current;
    const storeId = typeof data.storeId === 'string' ? data.storeId : null;
    if (storeId && current.activeStore?.id !== storeId) {
      if (!current.stores.some((store) => store.id === storeId)) {
        router.push('/store-selector');
        return;
      }
      await current.switchStore(storeId);
    }
    const orderId = Number(data.orderId);
    if (Number.isSafeInteger(orderId) && orderId > 0) router.push(`/order/${orderId}`);
    else router.push('/dashboard');
  }, [router]);

  useEffect(() => {
    const consume = (response: { notification: { request: { content: { data: Record<string, unknown> } } } }) => {
      void open(response.notification.request.content.data).catch(() => undefined);
    };
    void getLastNotificationResponse().then((response) => { if (response) consume(response); }).catch(() => undefined);
    const subscription = onNotificationResponse(consume);
    return () => subscription.remove();
  }, [open]);

  return null;
}

function NativeNavigation() {
  const router = useRouter();
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let remove: (() => Promise<void>) | undefined;
    void CapacitorApp.addListener('backButton', () => {
      if (router.canGoBack()) router.back();
      else if (pathRef.current !== '/dashboard' && pathRef.current !== '/connect') router.replace('/');
      else void CapacitorApp.exitApp();
    }).then((handle) => {
      if (disposed) void handle.remove();
      else remove = () => handle.remove();
    });
    return () => { disposed = true; void remove?.(); };
  }, [router]);

  return null;
}

function ProtectedRoutes() {
  const { activeStore } = useApp();
  return activeStore ? <View style={styles.routes}><SyncNotice /><Outlet /></View> : <Navigate to="/connect" replace />;
}

function TabShell() {
  return <View style={styles.tabShell}><Outlet /><BottomNav /></View>;
}

function AppRoutes() {
  const { activeStore } = useApp();
  return (
    <Routes>
      <Route path="/" element={<Navigate to={activeStore ? '/dashboard' : '/connect'} replace />} />
      <Route path="/connect" element={<ConnectScreen />} />
      <Route element={<ProtectedRoutes />}>
        <Route element={<TabShell />}>
          <Route path="/dashboard" element={<HomeScreen />} />
          <Route path="/chat" element={<ChatScreen />} />
          <Route path="/products" element={<ProductsScreen />} />
          <Route path="/orders" element={<OrdersScreen />} />
          <Route path="/profile" element={<ProfileScreen />} />
        </Route>
        <Route path="/customers" element={<CustomersScreen />} />
        <Route path="/inventory" element={<InventoryScreen />} />
        <Route path="/analytics" element={<AnalyticsScreen />} />
        <Route path="/notifications" element={<NotificationsScreen />} />
        <Route path="/store-selector" element={<StoreSelectorScreen />} />
        <Route path="/order/:id" element={<OrderDetailScreen />} />
        <Route path="/product/:id" element={<ProductDetailScreen />} />
        <Route path="/customer/:id" element={<CustomerDetailScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/settings/notifications" element={<NotificationSettingsScreen />} />
        <Route path="/settings/security" element={<SecurityScreen />} />
        <Route path="/settings/storage" element={<StorageScreen />} />
        <Route path="/settings/webhook" element={<WebhookSettingsScreen />} />
        <Route path="/settings/courier" element={<CourierSettingsScreen />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function AppReadyGate() {
  const router = useRouter();
  const { ready, fatalError, reload, activeStore, switchStore, newOrderAlert, dismissNewOrderAlert } = useApp();

  if (fatalError) {
    return (
      <View style={styles.center}>
        <IconBadge icon={TriangleAlert} tone="red" size={28} box={68} />
        <Text style={styles.errorTitle}>Could not open your local data</Text>
        <Text style={styles.errorText}>{fatalError}</Text>
        <Button title="Try again" icon={RefreshCw} onPress={() => { void reload(); }} style={styles.retry} />
      </View>
    );
  }
  if (!ready) return <LoadingState label="Preparing NextOrder…" />;

  return (
    <>
      <NativeNavigation />
      <NotificationNavigation />
      <View style={styles.routes}><AppRoutes /></View>
      <OrderToast order={newOrderAlert} onPress={(order) => {
        void (async () => {
          if (order.storeId !== activeStore?.id) await switchStore(order.storeId);
          router.push(`/order/${order.id}`);
        })();
      }} onDismiss={dismissNewOrderAlert} />
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider style={styles.provider}>
      <BrowserRouter>
        <ThemeProvider>
          <DialogProvider>
            <AppProvider>
              <div className="nextorder-shell"><AppReadyGate /></div>
            </AppProvider>
          </DialogProvider>
        </ThemeProvider>
      </BrowserRouter>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  provider: { flex: 1, minHeight: 0 },
  routes: { flex: 1, minHeight: 0 },
  tabShell: { flex: 1, minHeight: 0, position: 'relative' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl, gap: spacing.md, backgroundColor: colors.background },
  errorTitle: { fontFamily: FONT.bold, color: colors.textStrong, fontSize: 20, textAlign: 'center' },
  errorText: { fontFamily: FONT.regular, color: colors.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', maxWidth: 420 },
  retry: { marginTop: spacing.md, minWidth: 160 },
});
