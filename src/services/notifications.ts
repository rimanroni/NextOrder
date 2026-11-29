import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import type { NotificationRecord, Order, Store } from '@/types';
import { getActiveStore } from '@/database/repositories';
import { savePushToken } from './credentials';
import { getBridgeUrl, isBridgeDeviceRegistered, registerBridgeDevice } from './bridge';
import { emitNewOrderAlert, recordNotification } from './notificationsShared';
import { formatMoney } from '@/utils/format';

export { onNewOrderAlert } from './notificationsShared';

export interface NotificationResponse {
  notification: { request: { content: { data: Record<string, any> } } };
}
export interface NotificationCapabilities {
  platform: 'web' | 'android' | 'ios';
  inAppAlerts: true;
  localNotifications: boolean;
  remotePushSupported: boolean;
  remotePushConfigured: boolean;
  detail: string;
}
const responseHandlers = new Set<(response: NotificationResponse) => void>();
let lastResponse: NotificationResponse | null = null;
let configured: Promise<void> | null = null;
let registration: Promise<string | null> | null = null;
let resolveRegistration: ((token: string | null) => void) | null = null;
let lastPushError = '';

function publishResponse(data: Record<string, any> | undefined) {
  if (!data) return;
  lastResponse = { notification: { request: { content: { data } } } };
  for (const handler of responseHandlers) handler(lastResponse);
}

export function configureNotifications(): Promise<void> {
  if (configured) return configured;
  configured = (async () => {
    if (!Capacitor.isNativePlatform()) return;
    await LocalNotifications.createChannel({ id: 'orders', name: 'Orders', importance: 4, visibility: 1 });
    await LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
      publishResponse(notification.extra);
    });
    if (Capacitor.isPluginAvailable('PushNotifications')) {
      await PushNotifications.addListener('registration', ({ value }) => {
        void savePushToken(value).then(() => resolveRegistration?.(value)).catch(() => resolveRegistration?.(null));
      });
      await PushNotifications.addListener('registrationError', (error) => {
        lastPushError = error.error || 'Native push registration failed. Check the Firebase configuration.';
        resolveRegistration?.(null);
      });
      await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        publishResponse(notification.data);
      });
      await PushNotifications.addListener('pushNotificationReceived', ({ data, title, body }) => {
        void (async () => {
          const store = await getActiveStore();
          if (!store || !store.pushEnabled || data?.storeId !== store.id) return;
          await recordNotification({
            storeId: store.id, orderId: Number(data?.orderId) || undefined, type: 'new_order',
            title: title || 'Store update', body: body || 'Open NextOrder to see the latest update.',
          });
        })().catch(() => undefined);
      });
    }
  })();
  void configured.catch(() => { configured = null; });
  return configured;
}
export function onNotificationResponse(handler: (response: NotificationResponse) => void) {
  responseHandlers.add(handler);
  return { remove: () => { responseHandlers.delete(handler); } };
}
export async function getLastNotificationResponse(): Promise<NotificationResponse | null> {
  await configureNotifications().catch(() => undefined);
  const response = lastResponse;
  lastResponse = null;
  return response;
}
export async function getNotificationPermission(): Promise<{ granted: boolean }> {
  if (Capacitor.isNativePlatform()) {
    try { return { granted: (await LocalNotifications.checkPermissions()).display === 'granted' }; }
    catch { return { granted: false }; }
  }
  return { granted: typeof Notification !== 'undefined' && Notification.permission === 'granted' };
}
export async function requestNotificationPermission(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    await configureNotifications().catch(() => undefined);
    return (await LocalNotifications.requestPermissions()).display === 'granted';
  }
  if (typeof Notification === 'undefined') return false;
  return await Notification.requestPermission() === 'granted';
}
export async function getNotificationCapabilities(): Promise<NotificationCapabilities> {
  const native = Capacitor.isNativePlatform();
  const platform = native ? Capacitor.getPlatform() as 'android' | 'ios' : 'web';
  const supported = native && Capacitor.isPluginAvailable('PushNotifications');
  const bridge = await getBridgeUrl();
  const confirmed = await isBridgeDeviceRegistered().catch(() => false);
  return {
    platform, inAppAlerts: true,
    localNotifications: native || typeof Notification !== 'undefined',
    remotePushSupported: supported,
    remotePushConfigured: confirmed,
    detail: confirmed ? 'This device has a confirmed bridge registration. Remote delivery also requires active WooCommerce webhooks.'
      : !native ? 'In-app alerts and permitted browser notifications work while NextOrder is open. Closed-app web push is not configured.'
      : lastPushError || (!bridge
        ? 'Local alerts are available. Remote push requires Firebase and an FCM-compatible notification bridge.'
        : 'A bridge address is saved. Configure Firebase and register this device to verify remote push.'),
  };
}
export function registerPushToken(): Promise<string | null> {
  if (registration) return registration;
  const pending = (async () => {
    const store = await getActiveStore();
    if (!store || !store.pushEnabled || !Capacitor.isNativePlatform()) return null;
    if (!(await getBridgeUrl()) || !Capacitor.isPluginAvailable('PushNotifications')) return null;
    await configureNotifications();
    let permission = await PushNotifications.checkPermissions();
    if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
      permission = await PushNotifications.requestPermissions();
    }
    if (permission.receive !== 'granted') return null;
    lastPushError = '';
    let timer: ReturnType<typeof setTimeout>;
    const tokenPromise = new Promise<string | null>((resolve) => {
      resolveRegistration = resolve;
      timer = setTimeout(() => {
        lastPushError = 'Native push registration timed out. Check Firebase and the device connection.';
        resolve(null);
      }, 15_000);
    });
    try {
      await PushNotifications.register();
      const token = await tokenPromise;
      if (token) {
        const result = await registerBridgeDevice(store.id);
        if (!result.ok) lastPushError = result.message;
      }
      return token;
    } catch (error) {
      lastPushError = error instanceof Error ? error.message : 'Native push registration failed.';
      return null;
    } finally {
      clearTimeout(timer!);
      resolveRegistration = null;
    }
  })();
  registration = pending;
  void pending.finally(() => {
    if (registration === pending) registration = null;
  }).catch(() => undefined);
  return pending;
}
export async function presentLocalNotification(input: {
  title: string; body: string; storeId: string; orderId?: number;
  type: NotificationRecord['type']; record?: boolean;
}): Promise<void> {
  const data = { storeId: input.storeId, orderId: input.orderId, type: input.type, kind: 'nextorder' };
  try {
    if ((await getNotificationPermission()).granted) {
      if (Capacitor.isNativePlatform()) {
        await configureNotifications();
        await LocalNotifications.schedule({ notifications: [{
          id: Math.floor(Math.random() * 2_000_000_000) + 1,
          title: input.title, body: input.body, extra: data, channelId: 'orders',
        }] });
      } else if (typeof Notification !== 'undefined') {
        const notification = new Notification(input.title, { body: input.body, data, icon: '/icon-192.png' });
        notification.onclick = () => { window.focus(); publishResponse(data); notification.close(); };
      }
    }
  } catch { /* History remains available even if the OS cannot display a notification. */ }
  await recordNotification(input);
}
export async function notifyNewOrder(store: Store, order: Order): Promise<void> {
  emitNewOrderAlert(order);
  await presentLocalNotification({
    title: 'New order ' + order.number,
    body: order.customerName + ' · ' + formatMoney(order.total, order.currencySymbol),
    storeId: store.id, orderId: order.id, type: 'new_order',
  });
}
export async function notifyStatusChange(store: Store, order: Order): Promise<void> {
  await presentLocalNotification({
    title: 'Order ' + order.number + ' updated', body: 'Status changed to ' + order.status,
    storeId: store.id, orderId: order.id, type: 'status_change',
  });
}
export async function notifySync(store: Store, message: string): Promise<void> {
  await presentLocalNotification({ title: 'NextOrder sync', body: store.name + ': ' + message, storeId: store.id, type: 'sync' });
}
