import { Capacitor } from '@capacitor/core';
import { getActiveStore, getStore, getSetting, setSetting } from '@/database/repositories';
import { validateSiteUrl } from '@/utils/url';
import { getBridgeToken, getCredentials, getPushToken, saveBridgeToken } from './credentials';
import { registerWebhooks } from './woocommerce';
import { bridgeFetch } from './transport';

const BRIDGE_URL_KEY = 'bridgeUrl';
export interface BridgeResult { ok: boolean; message: string }
interface Registration { url: string; fingerprint: string; confirmedAt: number }
const registrationKey = (storeId: string) => 'bridge.registration.' + storeId;

export async function getBridgeUrl(): Promise<string | null> {
  const saved = await getSetting<string | null>(BRIDGE_URL_KEY, null);
  return saved === null ? import.meta.env.VITE_PUSH_BRIDGE_URL?.trim() || null : saved || null;
}
export async function setBridgeUrl(input: string): Promise<BridgeResult> {
  if (!input.trim()) {
    await setSetting(BRIDGE_URL_KEY, '');
    return { ok: true, message: 'Saved bridge address cleared.' };
  }
  const validation = validateSiteUrl(input);
  if (!validation.ok || !validation.url) return { ok: false, message: validation.error || 'Invalid bridge URL.' };
  const url = validation.url.replace(/\/$/, '');
  await setSetting(BRIDGE_URL_KEY, url);
  return { ok: true, message: 'Bridge address saved. Register this device to verify the connection.' };
}
async function fingerprint(token: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function isBridgeDeviceRegistered(storeId?: string): Promise<boolean> {
  const store = storeId ? await getStore(storeId) : await getActiveStore();
  if (!store || !store.pushEnabled || !Capacitor.isNativePlatform()) return false;
  const [url, token, registration] = await Promise.all([
    getBridgeUrl(), getPushToken(), getSetting<Registration | null>(registrationKey(store.id), null),
  ]);
  return !!url && !!token && !!registration
    && registration.url === url && registration.fingerprint === await fingerprint(token);
}
async function post(path: string, body: Record<string, unknown>, bridgeToken?: string | null): Promise<Record<string, any>> {
  const url = await getBridgeUrl();
  if (!url) throw new Error('Set an FCM-compatible HTTPS notification bridge address first.');
  const response = await bridgeFetch(url.replace(/\/$/, '') + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      ...(bridgeToken ? { 'X-Bridge-Token': bridgeToken } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok || data.ok === false) throw new Error(data.error || data.message || 'Bridge request failed (' + response.status + ').');
  return data;
}
export async function registerBridgeDevice(storeId?: string): Promise<BridgeResult> {
  const store = storeId ? await getStore(storeId) : await getActiveStore();
  if (!store) return { ok: false, message: 'Connect a store first.' };
  if (!Capacitor.isNativePlatform()) return { ok: false, message: 'Remote push needs the Android app and a configured FCM bridge. Browser alerts work while the app is open.' };
  if (!store.pushEnabled) return { ok: false, message: 'Enable remote push for this store first.' };
  const token = await getPushToken();
  if (!token) return { ok: false, message: 'No device push token. Configure Firebase and enable notification permission first.' };
  try {
    const url = await getBridgeUrl();
    const result = await post('/register', {
      storeId: store.id, token, secret: store.bridgeSecret,
      platform: Capacitor.getPlatform(), tokenType: Capacitor.getPlatform() === 'ios' ? 'apns' : 'fcm',
    }, await getBridgeToken(store.id));
    if (!result.bridgeToken) throw new Error('The bridge did not return a registration token. Use an FCM/APNs-compatible bridge.');
    await saveBridgeToken(String(result.bridgeToken), store.id);
    await setSetting(registrationKey(store.id), { url, fingerprint: await fingerprint(token), confirmedAt: Date.now() });
    return { ok: true, message: 'Device registration was confirmed by the bridge.' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not register this device.' };
  }
}
export async function unregisterBridgeDevice(storeId?: string): Promise<BridgeResult> {
  const store = storeId ? await getStore(storeId) : await getActiveStore();
  if (!store) return { ok: true, message: 'No remote registration to remove.' };
  const registration = await getSetting<Registration | null>(registrationKey(store.id), null);
  if (!registration) return { ok: true, message: 'No remote registration to remove.' };
  const token = await getPushToken();
  if (!token) return { ok: false, message: 'The saved device token is missing; remove this device from your notification bridge.' };
  try {
    const response = await bridgeFetch(registration.url.replace(/\/$/, '') + '/unregister', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': await getBridgeToken(store.id) ?? '' },
      body: JSON.stringify({ storeId: store.id, token }),
    });
    if (!response.ok) throw new Error('The bridge could not remove this device. Try again when connected.');
    await setSetting(registrationKey(store.id), null);
    await saveBridgeToken('', store.id);
    return { ok: true, message: 'Device removed from the bridge.' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not unregister this device.' };
  }
}
export async function registerWooWebhooks(): Promise<BridgeResult> {
  const store = await getActiveStore();
  if (!store) return { ok: false, message: 'Connect a store first.' };
  const bridgeUrl = await getBridgeUrl();
  if (!bridgeUrl) return { ok: false, message: 'Configure your notification bridge first.' };
  const credentials = await getCredentials(store.id);
  if (!credentials) return { ok: false, message: 'Reconnect this store to restore its credentials.' };
  try {
    const result = await registerWebhooks(store.siteUrl, credentials, bridgeUrl, store.id, store.bridgeSecret);
    const parts: string[] = [];
    if (result.created.length) parts.push('Created: ' + result.created.join(', ') + '.');
    if (result.skipped.length) parts.push('Already present: ' + result.skipped.join(', ') + '.');
    if (result.failed.length) parts.push('Failed: ' + result.failed.join(' '));
    return { ok: result.failed.length === 0, message: parts.join(' ') || 'No webhooks were created.' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not register webhooks.' };
  }
}
export async function sendBridgeTest(): Promise<BridgeResult> {
  const store = await getActiveStore();
  if (!store) return { ok: false, message: 'Connect your store to test remote push.' };
  if (!(await isBridgeDeviceRegistered(store.id))) return { ok: false, message: 'Register this device successfully before sending a test.' };
  try {
    await post('/test', { storeId: store.id }, await getBridgeToken(store.id));
    return { ok: true, message: 'The bridge accepted the test request. Check your device for delivery.' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not send the test notification.' };
  }
}
