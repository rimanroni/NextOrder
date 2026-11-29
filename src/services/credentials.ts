import { Capacitor, registerPlugin } from '@capacitor/core';
import { openDB } from 'idb';

export interface WooCredentials { username: string; appPassword: string }
interface NativeVault {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}
const vault = registerPlugin<NativeVault>('NextOrderVault');
const KEY_PREFIX = 'woo.credentials.';
const PUSH_TOKEN_KEY = 'push.device.token';
const BRIDGE_TOKEN_KEY = 'push.bridge.token';
const WEB_KEY_ID = 'nextorder.aes.key';
const LEGACY_PREFIX = 'nextorder.enc.';
type Cipher = { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
let databasePromise: ReturnType<typeof openDatabase> | null = null;
let keyPromise: Promise<CryptoKey> | null = null;

function openDatabase() {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error('Secure credential storage is unavailable. Open NextOrder using HTTPS or localhost.');
  }
  return openDB('nextorder-secure', 2, {
    upgrade(database) {
      if (!database.objectStoreNames.contains('keys')) database.createObjectStore('keys');
      if (!database.objectStoreNames.contains('secrets')) database.createObjectStore('secrets');
    },
  });
}
function getDatabase() {
  if (!databasePromise) {
    const pending = openDatabase();
    databasePromise = pending;
    void pending.catch(() => { databasePromise = null; });
  }
  return databasePromise;
}
async function getKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const database = await getDatabase();
      const existing = await database.get('keys', WEB_KEY_ID) as CryptoKey | undefined;
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await database.put('keys', key, WEB_KEY_ID);
      return key;
    })();
    void keyPromise.catch(() => { keyPromise = null; });
  }
  return keyPromise;
}
function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
async function setItem(key: string, value: string): Promise<void> {
  if (Capacitor.isNativePlatform()) { await vault.set({ key, value }); return; }
  const [database, cryptoKey] = await Promise.all([getDatabase(), getKey()]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new TextEncoder().encode(value));
  await database.put('secrets', { iv, data } satisfies Cipher, key);
  localStorage.removeItem(LEGACY_PREFIX + key);
}
async function getItem(key: string): Promise<string | null> {
  if (Capacitor.isNativePlatform()) return (await vault.get({ key })).value ?? null;
  const database = await getDatabase();
  const cipher = await database.get('secrets', key) as Cipher | undefined;
  if (cipher) {
    try {
      const data = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: cipher.iv }, await getKey(), cipher.data,
      );
      return new TextDecoder().decode(data);
    } catch { throw new Error('Saved credentials could not be decrypted. Reconnect this store.'); }
  }
  // Migrate earlier encrypted web values, but never accept the old plaintext fallback.
  const legacy = localStorage.getItem(LEGACY_PREFIX + key);
  if (!legacy) return null;
  if (legacy.startsWith('plain.')) {
    localStorage.removeItem(LEGACY_PREFIX + key);
    return null;
  }
  try {
    const [iv, encrypted] = legacy.split('.');
    const decoded = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decodeBase64(iv) }, await getKey(), decodeBase64(encrypted),
    );
    const value = new TextDecoder().decode(decoded);
    await setItem(key, value);
    return value;
  } catch { return null; }
}
async function deleteItem(key: string): Promise<void> {
  if (Capacitor.isNativePlatform()) { await vault.remove({ key }); return; }
  await (await getDatabase()).delete('secrets', key);
  localStorage.removeItem(LEGACY_PREFIX + key);
}
export async function saveCredentials(storeId: string, credentials: WooCredentials): Promise<void> {
  await setItem(KEY_PREFIX + storeId, JSON.stringify(credentials));
}
export async function getCredentials(storeId: string): Promise<WooCredentials | null> {
  const raw = await getItem(KEY_PREFIX + storeId);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return typeof value?.username === 'string' && typeof value?.appPassword === 'string' ? value : null;
  } catch { return null; }
}
export function deleteCredentials(storeId: string): Promise<void> { return deleteItem(KEY_PREFIX + storeId); }
export async function hasCredentials(storeId: string): Promise<boolean> { return (await getCredentials(storeId)) !== null; }
export function savePushToken(token: string): Promise<void> { return setItem(PUSH_TOKEN_KEY, token); }
export function getPushToken(): Promise<string | null> { return getItem(PUSH_TOKEN_KEY); }
// Compatibility aliases: these now hold native FCM/APNs tokens, never Expo tokens.
export const saveExpoPushToken = savePushToken;
export const getExpoPushToken = getPushToken;
export function saveBridgeToken(token: string, storeId?: string): Promise<void> {
  return setItem(BRIDGE_TOKEN_KEY + (storeId ? '.' + storeId : ''), token);
}
export function getBridgeToken(storeId?: string): Promise<string | null> {
  return getItem(BRIDGE_TOKEN_KEY + (storeId ? '.' + storeId : ''));
}
export async function clearPushTokens(): Promise<void> {
  await deleteItem(PUSH_TOKEN_KEY);
  await deleteItem(BRIDGE_TOKEN_KEY);
}
