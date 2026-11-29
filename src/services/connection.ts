import type { Store } from '@/types';
import { getStore, getStores, saveStore, setActiveStore } from '@/database/repositories';
import { saveCredentials } from './credentials';
import { verifyConnection, WooError, type ConnectionOptions } from './woocommerce';
import { syncStore, type SyncResult } from './sync';

export type { ConnectionOptions } from './woocommerce';
export interface ConnectedStore {
  store: Store;
  initialSync: Promise<SyncResult>;
}

function checkCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) throw new WooError('Connection cancelled. You can try again when ready.', 0, 'cancelled');
}

/** Verification and durable selection complete login; downloading history is a separate promise. */
export async function connectAndStartSync(
  siteUrl: string, username: string, password: string, options: ConnectionOptions = {},
): Promise<ConnectedStore> {
  const verified = await verifyConnection(siteUrl, username, password, options);
  checkCancellation(options.signal);
  options.onProgress?.('Saving your connection…');
  const prior = (await getStores()).find((store) =>
    store.siteUrl === verified.siteUrl && store.username === username.trim(),
  );
  const id = prior?.id ?? crypto.randomUUID();
  const store: Store = {
    id, siteUrl: verified.siteUrl, name: verified.name, description: verified.description,
    currency: verified.currency, currencySymbol: verified.currencySymbol,
    authType: 'app_password', username: username.trim(),
    bridgeSecret: prior?.bridgeSecret ?? crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', ''),
    pushEnabled: prior?.pushEnabled ?? false, isActive: false, wcVersion: verified.wcVersion,
    createdAt: prior?.createdAt ?? Date.now(), lastSyncOrders: prior?.lastSyncOrders ?? null,
    lastSyncProducts: prior?.lastSyncProducts ?? null, lastSyncCustomers: prior?.lastSyncCustomers ?? null,
  };
  checkCancellation(options.signal);
  await saveCredentials(id, { username: username.trim(), appPassword: password });
  checkCancellation(options.signal);
  await saveStore(store);
  checkCancellation(options.signal);
  await setActiveStore(id);
  const selected = (await getStore(id)) ?? { ...store, isActive: true };
  return { store: selected, initialSync: syncStore(id, { notify: false }) };
}
