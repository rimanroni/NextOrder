import {
  getOrdersForExport, getOrderStatusMap, getStore, getPendingOps,
  upsertOrders, upsertProducts, upsertCustomers, upsertCategories, updateStoreSync, setSyncState,
  updateOp, deleteOp, setOrderSyncStatus, markProductSynced, addRemoteNote, deleteNote,
  getSetting, setSetting, getSyncState,
  getLatestOrderModified,
} from '@/database/repositories';
import { getCredentials } from './credentials';
import { isOnline } from './network';
import {
  fetchOrders, fetchOrderById, fetchProducts, fetchCustomers, fetchCategories, fetchOrderNotes,
  mapOrder, mapProduct, mapCustomer, mapCategory, customersFromOrders, updateOrderStatus,
  createOrderNote, updateProduct, WooError, type WooPage,
} from './woocommerce';
import type { Customer, Order, OrderAddress } from '@/types';
import { notifyNewOrder, notifyStatusChange } from './notifications';

export interface SyncResult {
  ok: boolean;
  orders: number;
  products: number;
  customers: number;
  categories: number;
  appliedOps: number;
  failedOps: number;
  message: string;
  scope?: 'full' | 'orders';
  changedOrders?: number;
  completedAt?: number;
}

export interface SyncProgress {
  storeId: string;
  resource: 'starting' | 'orders' | 'products' | 'customers' | 'categories' | 'finishing';
  page: number | null;
  totalPages: number | null;
  received: number;
  message: string;
  scope: 'full' | 'orders';
}
const fullProgressByStore = new Map<string, SyncProgress>();
const ordersProgressByStore = new Map<string, SyncProgress>();
const progressListeners = new Set<(storeId: string, progress: SyncProgress | null) => void>();
export const getFullSyncProgress = (storeId: string): SyncProgress | null => fullProgressByStore.get(storeId) ?? null;
export const getOrdersSyncProgress = (storeId: string): SyncProgress | null => ordersProgressByStore.get(storeId) ?? null;
export const getSyncProgress = (storeId: string): SyncProgress | null => getOrdersSyncProgress(storeId) ?? getFullSyncProgress(storeId);
export function onSyncProgress(listener: (storeId: string, progress: SyncProgress | null) => void) {
  progressListeners.add(listener);
  return { remove: () => { progressListeners.delete(listener); } };
}
function publishProgress(storeId: string, progress: Omit<SyncProgress, 'storeId' | 'scope'> | null, scope: 'full' | 'orders' = 'full'): void {
  const map = scope === 'orders' ? ordersProgressByStore : fullProgressByStore;
  const value = progress ? { ...progress, storeId, scope } : null;
  if (value) map.set(storeId, value);
  else map.delete(storeId);
  if (scope === 'orders' && value && fullProgressByStore.get(storeId)?.resource === 'orders') {
    fullProgressByStore.set(storeId, { ...value, scope: 'full' });
  }
  for (const listener of progressListeners) listener(storeId, getSyncProgress(storeId));
}
function stage(storeId: string, resource: SyncProgress['resource'], message: string, received = 0, scope: 'full' | 'orders' = 'full'): void {
  publishProgress(storeId, { resource, page: null, totalPages: null, received, message }, scope);
}
function pageProgress(storeId: string, resource: 'orders' | 'products' | 'customers', scope: 'full' | 'orders' = 'full') {
  return (page: number, totalPages: number | null, received: number) => {
    const label = resource === 'products' ? 'products and variations' : resource;
    publishProgress(storeId, {
      resource, page, totalPages, received,
      message: `Downloading ${label} · page ${page}${totalPages ? ' of ' + totalPages : ''} · ${received} received`,
    }, scope);
  };
}

const PER_PAGE = 50;
const MAX_PAGES = 1000;
const LATEST_ORDERS = 25;
const OVERLAP_MS = 5 * 60_000;
const storeWork = new Map<string, Promise<unknown>>();
const activeSyncs = new Map<string, Promise<SyncResult>>();
const resultKey = (storeId: string) => 'sync.lastResult.' + storeId;
const ordersResultKey = (storeId: string) => 'sync.ordersResult.' + storeId;
const cursorKey = (storeId: string) => 'sync.ordersCursor.v1.' + storeId;
interface OrdersCursor { through: number | null; historyComplete: boolean; savedAt: number }
const cursors = new Map<string, OrdersCursor>();
const latestOrderResults = new Map<string, SyncResult>();
const orderRevisions = new Map<string, number>();
const orderListeners = new Set<(storeId: string, revision: number) => void>();
export const getOrdersRevision = (storeId: string): number => orderRevisions.get(storeId) ?? 0;
export function onOrdersChanged(listener: (storeId: string, revision: number) => void) {
  orderListeners.add(listener);
  return { remove: () => { orderListeners.delete(listener); } };
}
function ordersChanged(storeId: string): void {
  const revision = getOrdersRevision(storeId) + 1;
  orderRevisions.set(storeId, revision);
  for (const listener of orderListeners) listener(storeId, revision);
}

function emptyResult(message = ''): SyncResult {
  return { ok: false, orders: 0, products: 0, customers: 0, categories: 0, appliedOps: 0, failedOps: 0, message };
}

/** Keeps a failed refresh visible after reopening the app or switching between stores. */
export async function getLastSyncResult(storeId: string): Promise<SyncResult | null> {
  const [store, saved, ordersSaved] = await Promise.all([
    getStore(storeId), getSetting<SyncResult | null>(resultKey(storeId), null),
    latestOrderResults.get(storeId) ?? getSetting<SyncResult | null>(ordersResultKey(storeId), null),
  ]);
  if (!store) return null;
  const candidates = [saved, ordersSaved].filter((result): result is SyncResult => !!result && typeof result.ok === 'boolean'
    && typeof result.message === 'string' && (!result.ok || !!(store.lastSyncOrders || store.lastSyncProducts || store.lastSyncCustomers)));
  candidates.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  const latest = candidates[0] ?? null;
  // Version 2.3.0 already recorded endpoint errors, but did not display them after a reload.
  const resources = ['orders', 'products', 'customers', 'categories'];
  const states = await Promise.all(resources.map((resource) => getSyncState(storeId, resource)));
  const errors = states.flatMap((state, index) => state.status === 'error' && state.error
    ? [resourceError(resources[index], state.error)] : []);
  if (!errors.length) return latest;
  if (latest?.ok === false && errors.every((message) => latest.message.includes(message))) return latest;
  return { ...(latest ?? emptyResult()), ok: false, message: errors.join(' ') };
}

function resourceError(resource: string, message: string): string {
  return resource[0].toUpperCase() + resource.slice(1) + ' could not sync: ' + message;
}

function withStoreLock<T>(storeId: string, work: () => Promise<T>): Promise<T> {
  const previous = storeWork.get(storeId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  storeWork.set(storeId, next);
  void next.finally(() => {
    if (storeWork.get(storeId) === next) storeWork.delete(storeId);
  }).catch(() => undefined);
  return next;
}

function toIso(ts: number | null): string | undefined {
  return ts ? new Date(ts - OVERLAP_MS).toISOString().slice(0, 19) : undefined;
}

async function paginate<T>(loader: (page: number) => Promise<T[]>, onProgress?: (page: number, totalPages: number | null, received: number) => void): Promise<T[]> {
  const output: T[] = [];
  let previousFingerprint = '';
  let totalPages: number | null = null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    onProgress?.(page, totalPages, output.length);
    const batch = await loader(page) as WooPage<T>;
    if (!Array.isArray(batch)) throw new Error('The store returned an invalid collection response.');
    const fingerprint = batch.map((item: any) => String(item?.id ?? '')).join(',');
    if (batch.length && page > 1 && fingerprint === previousFingerprint) {
      throw new Error('The store repeated a results page. The sync checkpoint was not advanced.');
    }
    previousFingerprint = fingerprint;
    output.push(...batch);
    totalPages = batch.totalPages ?? totalPages;
    onProgress?.(page, totalPages, output.length);
    if (totalPages !== null ? page >= totalPages : batch.length < PER_PAGE) return output;
  }
  throw new Error('The store exceeds this sync batch limit. The checkpoint was kept so no history is skipped.');
}

function addressToRaw(address?: OrderAddress): Record<string, any> {
  return {
    first_name: address?.firstName ?? '',
    last_name: address?.lastName ?? '',
    company: address?.company ?? '',
    address_1: address?.address1 ?? '',
    address_2: address?.address2 ?? '',
    city: address?.city ?? '',
    state: address?.state ?? '',
    postcode: address?.postcode ?? '',
    country: address?.country ?? '',
    phone: address?.phone ?? '',
    email: address?.email ?? '',
  };
}

/** Rebuilds a Woo-like raw order from cached data so old orders can still supply customer details. */
function orderToRaw(order: Order): Record<string, any> {
  return {
    id: order.id,
    number: order.number,
    customer_id: order.customerId,
    customer_name: order.customerName,
    billing: addressToRaw(order.billing),
    shipping: addressToRaw(order.shipping),
    total: order.total,
    date_created: new Date(order.dateCreated).toISOString(),
    date_modified: new Date(order.dateModified).toISOString(),
  };
}

function normEmail(value?: string): string {
  return (value || '').trim().toLowerCase();
}

function normPhone(value?: string): string {
  return (value || '').replace(/\D/g, '');
}

function fillCustomer(target: Customer, source: Customer): void {
  if (!target.name) target.name = source.name;
  if (!target.firstName) target.firstName = source.firstName;
  if (!target.lastName) target.lastName = source.lastName;
  if (!target.email) target.email = source.email;
  if (!target.phone) target.phone = source.phone;
  if (!target.dateRegistered && source.dateRegistered) target.dateRegistered = source.dateRegistered;
  if (!target.dateModified && source.dateModified) target.dateModified = source.dateModified;
  if (!target.ordersCount && source.ordersCount) target.ordersCount = source.ordersCount;
  if ((Number(target.totalSpent) || 0) < (Number(source.totalSpent) || 0)) target.totalSpent = source.totalSpent;
  for (const address of ['billing', 'shipping'] as const) {
    for (const [key, value] of Object.entries(source[address] as Record<string, any>)) {
      if (!(target[address] as Record<string, any>)[key] && value) {
        (target[address] as Record<string, any>)[key] = value;
      }
    }
  }
}

/** Keeps registered customers authoritative while filling gaps from order billing data. */
function mergeCustomers(registered: Customer[], derived: Customer[]): Customer[] {
  const merged = [...registered];
  const byEmail = new Map<string, Customer>();
  const byPhone = new Map<string, Customer>();
  const index = (customer: Customer) => {
    const email = normEmail(customer.email);
    const phone = normPhone(customer.phone);
    if (email) byEmail.set(email, customer);
    if (phone) byPhone.set(phone, customer);
  };
  for (const customer of merged) index(customer);

  for (const incoming of derived) {
    const existing = merged.find((c) => c.id === incoming.id)
      || byEmail.get(normEmail(incoming.email))
      || byPhone.get(normPhone(incoming.phone));
    if (existing) {
      fillCustomer(existing, incoming);
      index(existing);
    } else {
      merged.push(incoming);
      index(incoming);
    }
  }
  return merged;
}

/** Pull the complete WooCommerce response for one order and replace the local copy. */
export async function refreshOrderDetails(storeId: string, orderId: number): Promise<boolean> {
  if (!(await isOnline())) return false;
  const [store, creds] = await Promise.all([getStore(storeId), getCredentials(storeId)]);
  if (!store || !creds) return false;
  try {
    const requestStartedAt = Date.now();
    const raw = await fetchOrderById(store.siteUrl, creds, orderId);
    // The repository protects current pending edits and acknowledgements newer than this GET.
    if (await upsertOrders(storeId, [mapOrder(raw, store)], { ignoreSyncedAfter: requestStartedAt })) ordersChanged(storeId);
    return true;
  } catch { return false; }
}

export interface OrdersSyncOptions { notify?: boolean; forceFresh?: boolean }
interface OrdersRunOptions extends OrdersSyncOptions { fullHistory?: boolean; manual?: boolean }
interface OrdersRun { promise: Promise<SyncResult>; options: OrdersRunOptions }
const activeOrderRuns = new Map<string, OrdersRun>();
const queuedOrderRuns = new Map<string, OrdersRun>();

/** Checks recent orders without waiting for catalog/customer downloads. A manual repeat gets a fresh pass. */
export function syncOrders(storeId: string, options: OrdersSyncOptions = {}): Promise<SyncResult> {
  return requestOrdersSync(storeId, { ...options, manual: options.forceFresh === true });
}

function requestOrdersSync(storeId: string, requested: OrdersRunOptions): Promise<SyncResult> {
  const current = activeOrderRuns.get(storeId);
  if (current) {
    if (!requested.forceFresh && (!requested.fullHistory || current.options.fullHistory)) {
      current.options.notify ||= requested.notify;
      return current.promise;
    }
    const queued = queuedOrderRuns.get(storeId);
    if (queued) {
      queued.options.notify ||= requested.notify;
      queued.options.fullHistory ||= requested.fullHistory;
      queued.options.manual ||= requested.manual;
      return queued.promise;
    }
    const options = { ...requested, forceFresh: false };
    const next: OrdersRun = {
      options,
      promise: current.promise.then(() => {
        queuedOrderRuns.delete(storeId);
        return requestOrdersSync(storeId, options);
      }),
    };
    queuedOrderRuns.set(storeId, next);
    return next.promise;
  }
  const options = { ...requested };
  const run: OrdersRun = {
    options,
    promise: withStoreLock(storeId, async () => {
      stage(storeId, 'orders', 'Checking the newest orders…', 0, 'orders');
      let result: SyncResult;
      try { result = await syncOrdersUnlocked(storeId, options); }
      catch (error) { result = emptyResult(resourceError('orders', errorMessage(error))); }
      result.scope = 'orders';
      result.completedAt = Date.now();
      result.changedOrders ??= 0;
      const previous = latestOrderResults.get(storeId) ?? await getSetting<SyncResult | null>(ordersResultKey(storeId), null).catch(() => null);
      const important = options.manual || options.fullHistory || !!result.changedOrders || !previous
        || result.ok !== previous.ok || (!result.ok && result.message !== previous.message);
      latestOrderResults.set(storeId, result);
      if (important) await setSetting(ordersResultKey(storeId), result).catch(() => undefined);
      publishProgress(storeId, null, 'orders');
      if (important && typeof window !== 'undefined') {
        const combined = await getLastSyncResult(storeId).catch(() => result);
        window.dispatchEvent(new CustomEvent('nextorder:sync-complete', {
          detail: { storeId, result: combined ?? result, scope: 'orders', changedOrders: result.changedOrders },
        }));
      }
      return result;
    }),
  };
  activeOrderRuns.set(storeId, run);
  void run.promise.finally(() => {
    if (activeOrderRuns.get(storeId) === run) {
      activeOrderRuns.delete(storeId);
      if (ordersProgressByStore.has(storeId)) publishProgress(storeId, null, 'orders');
    }
  }).catch(() => undefined);
  return run.promise;
}

async function loadOrdersCursor(storeId: string, historyWasSynced: boolean): Promise<OrdersCursor> {
  if (!historyWasSynced) return { through: null, historyComplete: false, savedAt: 0 };
  const cached = cursors.get(storeId);
  if (cached?.historyComplete) return cached;
  const saved = await getSetting<OrdersCursor | null>(cursorKey(storeId), null);
  if (saved?.historyComplete && (saved.through === null || Number.isFinite(saved.through))) {
    cursors.set(storeId, saved);
    return saved;
  }
  // Read this before the recent-head upsert. Using the new head here would skip the gap being repaired.
  return { through: await getLatestOrderModified(storeId), historyComplete: true, savedAt: 0 };
}

function rawModifiedTime(raw: any): number | null {
  const value = raw?.date_modified_gmt || raw?.date_created_gmt;
  if (typeof value !== 'string' || !value) return null;
  const timestamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : value + 'Z');
  return Number.isFinite(timestamp) ? timestamp : null;
}

async function syncOrdersUnlocked(storeId: string, options: OrdersRunOptions): Promise<SyncResult> {
  const result = { ...emptyResult(), changedOrders: 0 };
  const store = await getStore(storeId);
  if (!store) { result.message = 'Store not found on this device.'; return result; }
  if (!(await isOnline())) { result.message = 'You are offline. Showing locally cached data.'; return result; }
  const creds = await getCredentials(storeId);
  if (!creds) { result.message = 'Saved credentials are missing. Reconnect this store.'; return result; }
  const cursor = await loadOrdersCursor(storeId, store.lastSyncOrders !== null);
  const oldState = await getSyncState(storeId, 'orders');
  const statuses = options.notify && cursor.historyComplete ? await getOrderStatusMap(storeId) : null;
  const received = new Map<number, any>();
  let newestModified = cursor.through;
  const commit = async (raw: any[], requestStartedAt: number) => {
    const mapped = raw.map((item) => mapOrder(item, store));
    for (const item of raw) {
      received.set(Number(item.id), item);
      const timestamp = rawModifiedTime(item);
      if (timestamp !== null) newestModified = Math.max(newestModified ?? timestamp, timestamp);
    }
    const changed = await upsertOrders(storeId, mapped, { ignoreSyncedAfter: requestStartedAt });
    result.orders = received.size;
    result.changedOrders += changed;
    if (!changed) return;
    ordersChanged(storeId);
    if (statuses) {
      const committedStatuses = await getOrderStatusMap(storeId);
      for (const order of mapped) {
        const current = committedStatuses[order.id];
        if (!current) continue;
        const previous = statuses[order.id];
        const committed = current === order.status ? order : { ...order, status: current };
        if (!previous) await notifyNewOrder(store, committed).catch(() => undefined);
        else if (previous !== current) await notifyStatusChange(store, committed).catch(() => undefined);
        statuses[order.id] = current;
      }
    }
  };
  try {
    publishProgress(storeId, { resource: 'orders', page: 1, totalPages: null, received: 0, message: 'Checking the newest orders…' }, 'orders');
    // No date filter: this repairs missing recent records even when an old cursor or store clock was wrong.
    const headStartedAt = Date.now();
    const head = await fetchOrders(store.siteUrl, creds, {
      page: 1, perPage: LATEST_ORDERS, orderBy: 'date', order: 'desc', status: 'any',
    }) as WooPage;
    if (!Array.isArray(head)) throw new Error('The store returned an invalid orders response.');
    await commit(head, headStartedAt);
    const upper = head.serverDate ?? null;
    let after = cursor.through;
    if (upper !== null && after !== null && after > upper) after = null;
    const scanHistory = cursor.historyComplete || options.fullHistory;
    if (scanHistory) {
      let totalPages: number | null = null;
      let totalItems: number | null = null;
      let previous = '';
      for (let page = 1; page <= MAX_PAGES; page++) {
        pageProgress(storeId, 'orders', 'orders')(page, totalPages, received.size);
        const pageStartedAt = Date.now();
        const batch = await fetchOrders(store.siteUrl, creds, {
          page, perPage: PER_PAGE, orderBy: 'modified', order: cursor.historyComplete ? 'asc' : 'desc', status: 'any',
          after: cursor.historyComplete ? toIso(after) : undefined,
          before: upper !== null ? new Date(upper).toISOString().slice(0, 19) : undefined,
        }) as WooPage;
        if (!Array.isArray(batch)) throw new Error('The store returned an invalid orders response.');
        if (totalItems !== null && batch.totalItems !== undefined && totalItems !== batch.totalItems) {
          throw new Error('Orders changed while pages were downloading. Saved pages were kept; refresh again to finish safely.');
        }
        totalItems = batch.totalItems ?? totalItems;
        const signature = batch.map((item) => String(item.id)).join(',');
        if (batch.length && page > 1 && signature === previous) throw new Error('The store repeated an orders page. The checkpoint was kept for retry.');
        previous = signature;
        totalPages = batch.totalPages ?? totalPages;
        await commit(batch, pageStartedAt);
        pageProgress(storeId, 'orders', 'orders')(page, totalPages, received.size);
        const finished = totalPages !== null ? page >= totalPages : batch.length < PER_PAGE;
        if (finished) break;
        if (page === MAX_PAGES) throw new Error('Order history exceeds the sync page limit. The checkpoint was kept for retry.');
      }
      const next: OrdersCursor = {
        through: upper ?? newestModified, historyComplete: true, savedAt: cursor.savedAt,
      };
      const now = Date.now();
      const persist = options.manual || options.fullHistory || result.changedOrders > 0 || !cursor.historyComplete
        || now - cursor.savedAt >= OVERLAP_MS || oldState.status === 'error';
      if (persist) {
        next.savedAt = now;
        await setSetting(cursorKey(storeId), next);
        await updateStoreSync(storeId, 'orders', now);
        await setSyncState(storeId, 'orders', 'idle', now);
      }
      cursors.set(storeId, next);
    }
    const flushed = await flushPendingOpsUnlocked(storeId);
    result.appliedOps = flushed.applied;
    result.failedOps = flushed.failed;
    result.ok = flushed.failed === 0;
    result.message = `Checked ${result.orders} orders; ${result.changedOrders} updated in the app.`
      + (!scanHistory ? ' The full history download can continue separately.' : '')
      + (flushed.failed ? ` ${flushed.failed} queued changes need attention.` : '');
    return result;
  } catch (error) {
    const message = errorMessage(error);
    result.message = resourceError('orders', message);
    await setSyncState(storeId, 'orders', 'error', undefined, message).catch(() => undefined);
    return result;
  }
}

/** Catalog work is separate from the order lock, so order checks can run during a long catalog download. */
export function syncStore(storeId: string, options: { notify?: boolean } = {}): Promise<SyncResult> {
  const existing = activeSyncs.get(storeId);
  if (existing) return existing;
  stage(storeId, 'starting', 'Preparing your store download…');
  const next = Promise.resolve().then(async () => {
    let result: SyncResult;
    try { result = await syncStoreUnlocked(storeId, options); }
    catch (error) { result = emptyResult(errorMessage(error)); }
    result.scope = 'full';
    result.completedAt = Date.now();
    // A summary write must not hide the original request/storage error from the current screen.
    await setSetting(resultKey(storeId), result).catch(() => undefined);
    return result;
  });
  void next.then((result) => {
    publishProgress(storeId, null);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nextorder:sync-complete', { detail: { storeId, result, scope: 'full', changedOrders: result.changedOrders ?? 0 } }));
  }).catch(() => undefined);
  activeSyncs.set(storeId, next);
  void next.finally(() => {
    if (activeSyncs.get(storeId) === next) activeSyncs.delete(storeId);
  }).catch(() => undefined);
  return next;
}

async function syncStoreUnlocked(storeId: string, options: { notify?: boolean }): Promise<SyncResult> {
  const result = emptyResult();
  const store = await getStore(storeId);
  if (!store) { result.message = 'Store not found on this device.'; return result; }
  if (!(await isOnline())) { result.message = 'You are offline. Showing locally cached data.'; return result; }
  const creds = await getCredentials(storeId);
  if (!creds) { result.message = 'Saved credentials are missing. Reconnect this store.'; return result; }
  let resource: 'orders' | 'products' | 'customers' = 'orders';

  try {
    stage(storeId, 'orders', 'Checking the newest orders and loading order history…');
    const ordersResult = await requestOrdersSync(storeId, { notify: options.notify, fullHistory: true });
    result.orders = ordersResult.orders;
    result.changedOrders = ordersResult.changedOrders;
    result.appliedOps = ordersResult.appliedOps;
    result.failedOps = ordersResult.failedOps;
    if (!ordersResult.ok && ordersResult.failedOps === 0) {
      result.message = ordersResult.message;
      return result;
    }
    const checkpoint = Date.now();
    const before = new Date(checkpoint).toISOString();

    resource = 'products';
    await setSyncState(storeId, 'products', 'syncing');
    const productRequestStartedAt = Date.now();
    const rawProducts = await paginate((page) =>
      fetchProducts(store.siteUrl, creds, { page, perPage: PER_PAGE, after: toIso(store.lastSyncProducts), before }),
      pageProgress(storeId, 'products'),
    );
    stage(storeId, 'products', 'Saving downloaded products…', rawProducts.length);
    if (rawProducts.length) await upsertProducts(storeId, rawProducts.map((raw) => mapProduct(raw, store)), {
      ignoreSyncedAfter: productRequestStartedAt,
    });
    result.products = rawProducts.length;
    await updateStoreSync(storeId, 'products', checkpoint);
    await setSyncState(storeId, 'products', 'idle', checkpoint);

    resource = 'customers';
    await setSyncState(storeId, 'customers', 'syncing');
    let registeredCustomers: Customer[] = [];
    let customersError: unknown = null;
    try {
      const rawCustomers = await paginate(
        (page) => fetchCustomers(store.siteUrl, creds, { page, perPage: PER_PAGE }),
        pageProgress(storeId, 'customers'),
      );
      registeredCustomers = rawCustomers.map((raw) => mapCustomer(raw, store));
    } catch (error) { customersError = error; }
    const localOrders = await getOrdersForExport(storeId);
    const rawByOrderId = new Map<number, Record<string, any>>();
    // Orders have already been committed, including recent records discovered by lightweight checks.
    for (const raw of localOrders.map((order) => order.raw?.id ? order.raw : orderToRaw(order))) {
      const id = Number(raw?.id);
      if (Number.isFinite(id) && id) rawByOrderId.set(id, raw);
    }
    const customers = mergeCustomers(registeredCustomers, customersFromOrders([...rawByOrderId.values()], store));
    if (customers.length) await upsertCustomers(storeId, customers);
    result.customers = customers.length;
    await updateStoreSync(storeId, 'customers', checkpoint);
    await setSyncState(storeId, 'customers', 'idle', checkpoint,
      customersError ? 'Customer profiles were derived from orders because the customers endpoint was unavailable.' : undefined);

    let categoriesError: string | undefined;
    stage(storeId, 'categories', 'Downloading product categories…');
    try {
      const categories = await fetchCategories(store.siteUrl, creds);
      if (categories.length) await upsertCategories(storeId, categories.map((raw) => mapCategory(raw, store)));
      result.categories = categories.length;
      await setSyncState(storeId, 'categories', 'idle', checkpoint);
    } catch (error) {
      categoriesError = errorMessage(error);
      await setSyncState(storeId, 'categories', 'error', undefined, categoriesError);
    }
    stage(storeId, 'finishing', 'Finishing your store synchronization…');
    const finalFlush = await flushPendingOps(storeId);
    result.appliedOps += finalFlush.applied;
    result.failedOps = finalFlush.failed;
    result.ok = result.failedOps === 0 && !categoriesError;
    result.message = 'Synced ' + result.orders + ' orders, ' + result.products + ' products and ' + result.customers + ' customers.'
      + (result.failedOps ? ' ' + result.failedOps + ' queued changes need attention.' : '')
      + (categoriesError ? ' ' + resourceError('categories', categoriesError) : '');

    return result;
  } catch (error) {
    const message = errorMessage(error);
    result.message = resourceError(resource, message);
    await setSyncState(storeId, resource, 'error', undefined, message).catch(() => undefined);
    return result;
  }
}

export async function syncOrderNotes(storeId: string, orderId: number): Promise<number> {
  const store = await getStore(storeId);
  const creds = await getCredentials(storeId);
  if (!store || !creds || !(await isOnline())) return 0;
  try {
    const notes = await fetchOrderNotes(store.siteUrl, creds, orderId);
    for (const note of notes) await addRemoteNote(storeId, orderId, note);
    return notes.length;
  } catch {
    return 0;
  }
}

/** Applies queued writes serially. Failed non-idempotent notes require review before retrying. */
export function flushPendingOps(storeId: string): Promise<{ applied: number; failed: number }> {
  return withStoreLock(storeId, () => flushPendingOpsUnlocked(storeId));
}

async function flushPendingOpsUnlocked(storeId: string): Promise<{ applied: number; failed: number }> {
  const store = await getStore(storeId);
  if (!store) return { applied: 0, failed: 0 };
  if (!(await isOnline())) return { applied: 0, failed: 0 };
  const creds = await getCredentials(storeId);
  if (!creds) return { applied: 0, failed: 0 };
  const ops = await getPendingOps(storeId);
  let applied = 0;
  let failed = 0;

  for (const op of ops) {
    if (op.attempts >= 5) { failed += 1; continue; }
    await updateOp(op.id, { status: 'processing' });
    let response: any = null;
    try {
      switch (op.action) {
        case 'update_order_status':
          response = await updateOrderStatus(store.siteUrl, creds, op.resourceId, String(op.payload.status));
          break;
        case 'add_order_note': {
          const note = String(op.payload.note);
          const created = await createOrderNote(store.siteUrl, creds, op.resourceId, note);
          await addRemoteNote(storeId, op.resourceId, {
            id: created.id, orderId: op.resourceId, author: created.author || 'You',
            content: created.note || note, dateCreated: Date.now(), isLocal: false,
          });
          const tempId = Number(op.payload.tempId);
          if (Number.isFinite(tempId)) await deleteNote(storeId, op.resourceId, tempId);
          break;
        }
        case 'update_product_stock':
          response = await updateProduct(store.siteUrl, creds, op.resourceId, {
            stock_quantity: Number(op.payload.stock_quantity), manage_stock: true,
          });
          break;
        case 'update_product_price':
          response = await updateProduct(store.siteUrl, creds, op.resourceId, {
            regular_price: String(op.payload.price), sale_price: String(op.payload.sale_price ?? ''),
          });
          break;
        default:
          throw new WooError('Unsupported offline action.', 0, 'unsupported');
      }
      await deleteOp(op.id);
      const outstanding = (await getPendingOps(storeId)).some((item) =>
        item.resource === op.resource && item.resourceId === op.resourceId,
      );
      if (!outstanding) {
        if (op.resource === 'order' && op.action === 'update_order_status') {
          await setOrderSyncStatus(storeId, op.resourceId, 'synced');
          if (response) await upsertOrders(storeId, [mapOrder(response, store)]);
          ordersChanged(storeId);
        } else if (op.resource === 'product') {
          await markProductSynced(storeId, op.resourceId);
          if (response) await upsertProducts(storeId, [mapProduct(response, store)]);
        }
      }
      applied += 1;
    } catch (error) {
      const ambiguousNote = op.action === 'add_order_note' && error instanceof WooError && error.status === 0;
      const attempts = ambiguousNote ? 5 : op.attempts + 1;
      await updateOp(op.id, {
        status: attempts >= 5 ? 'failed' : 'pending', attempts,
        lastError: ambiguousNote
          ? 'Note delivery could not be confirmed. Check the order notes before retrying to avoid a duplicate.'
          : errorMessage(error),
      });
      failed += 1;
    }
  }
  return { applied, failed };
}

export async function retryPendingOperation(operationId: string): Promise<void> {
  await updateOp(operationId, { status: 'pending', attempts: 0, lastError: '' });
}

function errorMessage(error: unknown): string {
  if (error instanceof WooError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Unknown synchronization error.';
}
