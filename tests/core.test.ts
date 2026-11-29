import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { Capacitor } from '@capacitor/core';
import { openDB } from 'idb';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createWooProxyHandler } from '../server/woo-proxy';
import type { ValidatedProxyRequest } from '../server/proxy-policy';
import { migrateDatabase, mutateSqlite, readRows } from '../src/database/sqlite';
import { SCHEMA_VERSION } from '../src/database/schema';
import { openSnapshotStorage, loadSnapshot, writeSnapshot, removeSnapshot } from '../src/database/persistence';
import { buildAnalyticsSnapshot } from '../src/services/analyticsCore';
import { apiFetch } from '../src/services/transport';
import { saveCredentials, getCredentials, deleteCredentials } from '../src/services/credentials';
import type { Order, Store } from '../src/types';

const SQL = await initSqlJs();

type SyncHarness = Pick<typeof import('../src/services/sync'), 'syncStore' | 'getLastSyncResult' | 'getSyncProgress' | 'onSyncProgress'>
  & Pick<typeof import('../src/services/connection'), 'connectAndStartSync'>
  & Pick<typeof import('../src/database/repositories'),
    'saveStore' | 'getStore' | 'getStores' | 'getOrder' | 'getProduct' | 'getCategories' | 'getStorageStats' | 'deleteStoreData' | 'setSyncState'>;
let syncHarness: Promise<SyncHarness> | undefined;
function loadSyncHarness(): Promise<SyncHarness> {
  // The production DB imports a Vite ?url WASM asset. Resolve only that asset for Node;
  // the real sync, SQL.js, IndexedDB repositories, credentials and transport remain in use.
  return syncHarness ??= (async () => {
    const wasmPath = fileURLToPath(import.meta.resolve('sql.js/dist/sql-wasm.wasm'));
    const bundled = await build({
      stdin: {
        contents: 'export { syncStore, getLastSyncResult, getSyncProgress, onSyncProgress } from "./src/services/sync"; export { connectAndStartSync } from "./src/services/connection"; export { saveStore, getStore, getStores, getOrder, getProduct, getCategories, getStorageStats, deleteStoreData, setSyncState } from "./src/database/repositories";',
        resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts',
      },
      bundle: true, platform: 'node', format: 'esm', write: false,
      define: { 'import.meta.env': '{}' },
      plugins: [{
        name: 'node-test-assets',
        setup(builder) {
          builder.onResolve({ filter: /sql-wasm\.wasm\?url$/ }, () => ({ path: wasmPath, namespace: 'wasm-url' }));
          builder.onLoad({ filter: /.*/, namespace: 'wasm-url' }, () => ({ contents: 'export default ' + JSON.stringify(wasmPath), loader: 'js' }));
          builder.onResolve({ filter: /^(?:\.\/credentials|@\/services\/credentials)$/ }, () => ({
            path: new URL('../src/services/credentials.ts', import.meta.url).href, external: true,
          }));
          builder.onResolve({ filter: /^(?:sql\.js|idb|@capacitor\/[^/]+)$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
        },
      }],
    });
    return import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')) as Promise<SyncHarness>;
  })();
}

function fixtureStore(id: string): Store {
  return {
    id, name: 'Synthetic test store', siteUrl: 'https://store.example.com', description: '',
    currency: 'BDT', currencySymbol: '৳', authType: 'app_password', username: 'test-user',
    bridgeSecret: 'synthetic-bridge-secret', pushEnabled: false, isActive: false,
    createdAt: Date.now(), lastSyncOrders: null, lastSyncProducts: null, lastSyncCustomers: null,
  };
}

function fixtureWooResponse(target: ValidatedProxyRequest): Response {
  const path = target.url.pathname;
  const date = new Date(Date.now() - 86_400_000).toISOString().replace(/\.\d{3}Z$/, '');
  let data: any;
  if (path === '/wp-json') data = { name: 'Synthetic test store', namespaces: ['wc/v3'] };
  else if (path.endsWith('/orders')) data = Array.from({ length: 51 }, (_, index) => ({
    id: index + 1, number: String(index + 1), status: 'processing', currency: 'BDT', total: '100',
    date_created_gmt: date, date_modified_gmt: date, customer_id: 601,
    billing: { first_name: 'Sample', last_name: 'Customer', email: 'sample@example.invalid' },
    line_items: [{ id: index + 1, product_id: 101, name: 'Sample product', quantity: 1, total: '100', subtotal: '100' }],
  }));
  else if (path.endsWith('/products')) data = [{ id: 101, name: 'Sample product', type: 'variable', price: '100', variations: [201], date_created_gmt: date, date_modified_gmt: date }];
  else if (path.endsWith('/products/101/variations')) data = [{ id: 201, price: '100', attributes: [{ name: 'Size', option: 'M' }] }];
  else if (path.endsWith('/customers')) data = [{ id: 601, first_name: 'Sample', last_name: 'Customer', email: 'sample@example.invalid', date_created_gmt: date }];
  else if (path.endsWith('/products/categories')) data = [{ id: 301, name: 'Sample category', count: 1 }];
  else throw new Error('Unexpected fixture route: ' + path);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (Array.isArray(data)) {
    const size = Number(target.url.searchParams.get('per_page')) || 50;
    const page = Number(target.url.searchParams.get('page')) || 1;
    headers['X-WP-Total'] = String(data.length);
    headers['X-WP-TotalPages'] = String(Math.ceil(data.length / size));
    data = data.slice((page - 1) * size, page * size);
  }
  return new Response(JSON.stringify(data), { headers });
}

function localProxyRequest(init?: RequestInit): Request {
  const headers = new Headers(init?.headers);
  headers.set('Origin', 'http://localhost:5173');
  return new Request('http://localhost:5173/api/woo', { ...init, headers });
}
const localValues = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => localValues.get(key) ?? null,
    setItem: (key: string, value: string) => { localValues.set(key, value); },
    removeItem: (key: string) => { localValues.delete(key); },
  },
});

test('fresh migrations create the current schema and are safe to reopen', () => {
  const db = new SQL.Database();
  migrateDatabase(db);
  assert.equal(readRows<{ version: number }>(db, 'SELECT version FROM schema_meta')[0].version, SCHEMA_VERSION);
  const orderColumns = readRows<{ name: string }>(db, 'PRAGMA table_info(orders)').map((row) => row.name);
  const customerColumns = readRows<{ name: string }>(db, 'PRAGMA table_info(customers)').map((row) => row.name);
  assert.ok(orderColumns.includes('raw'));
  assert.ok(orderColumns.includes('customer_ip_address'));
  assert.ok(customerColumns.includes('raw'));
  assert.ok(customerColumns.includes('date_modified'));
  migrateDatabase(db);
  assert.equal(readRows<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM checklist_templates')[0].n, 5);
  db.close();
});

test('interrupted idempotent writes retry, while interrupted note POSTs require review', () => {
  const db = new SQL.Database();
  migrateDatabase(db);
  for (const [id, action] of [['status-op', 'update_order_status'], ['note-op', 'add_order_note']]) {
    db.run('INSERT INTO pending_ops (id,store_id,resource,resource_id,action,payload,status,attempts,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [id, 'test-store', 'order', 1, action, '{}', 'processing', 0, 1, 1]);
  }
  migrateDatabase(db);
  const status = readRows<any>(db, 'SELECT * FROM pending_ops WHERE id = ?', ['status-op'])[0];
  const note = readRows<any>(db, 'SELECT * FROM pending_ops WHERE id = ?', ['note-op'])[0];
  assert.equal(status.status, 'pending');
  assert.equal(note.status, 'failed');
  assert.equal(note.attempts, 5);
  assert.match(note.last_error, /Check the order notes/);
  db.close();
});

test('committed SQLite changes survive closing and reopening IndexedDB storage', async () => {
  const storage = await openSnapshotStorage();
  await removeSnapshot(storage);
  const state = { SQL, db: new SQL.Database() };
  migrateDatabase(state.db);
  await mutateSqlite(state, async ({ run }) => {
    await run('INSERT INTO settings (key,value) VALUES (?,?)', ['persist-check', JSON.stringify({ ready: true })]);
  }, () => writeSnapshot(storage, state.db.export()));
  state.db.close();
  storage.close();

  const reopened = await openSnapshotStorage();
  const bytes = await loadSnapshot(reopened);
  assert.ok(bytes && bytes.length > 0);
  const restored = new SQL.Database(bytes!);
  assert.equal(readRows<any>(restored, 'SELECT value FROM settings WHERE key = ?', ['persist-check'])[0].value, '{"ready":true}');
  restored.close();
  await removeSnapshot(reopened);
  reopened.close();
});

test('failed durable writes restore the previous in-memory transaction state', async () => {
  const state = { SQL, db: new SQL.Database() };
  migrateDatabase(state.db);
  state.db.run('INSERT INTO settings (key,value) VALUES (?,?)', ['safe-value', 'before']);
  await assert.rejects(
    mutateSqlite(state, ({ run }) => run('UPDATE settings SET value = ? WHERE key = ?', ['after', 'safe-value']),
      async () => { throw new Error('Storage quota exhausted'); }),
    /Storage quota exhausted/,
  );
  assert.equal(readRows<any>(state.db, 'SELECT value FROM settings WHERE key = ?', ['safe-value'])[0].value, 'before');
  state.db.close();
});

test('30-day analytics has 30 date buckets instead of merging repeated weekdays', () => {
  const now = Date.now();
  const orders = Array.from({ length: 30 }, (_, index) => ({
    id: index + 1, storeId: 'test-store', dateCreated: now - index * 86_400_000,
    status: 'completed', total: '10', shippingTotal: '0', lineItems: [],
  } as unknown as Order));
  const snapshot = buildAnalyticsSnapshot('test-store', '30d', orders);
  assert.equal(snapshot.points.length, 30);
  assert.equal(new Set(snapshot.points.map((point) => point.label)).size, 30);
  assert.equal(snapshot.points.reduce((sum, point) => sum + point.value, 0), 300);
  assert.ok(snapshot.points.every((point) => point.value === 10));
});

test('browser Woo requests go through the same-origin proxy and preserve upstream errors', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  let capturedUrl: unknown;
  let capturedInit: RequestInit | undefined;
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    capturedUrl = url; capturedInit = init;
    return new Response('{"message":"Denied"}', { status: 403, headers: { 'Content-Type': 'application/json', 'X-WP-TotalPages': '2' } });
  });
  const response = await apiFetch('https://store.example.com/wp-json/wc/v3/orders', {
    headers: { Authorization: 'Basic synthetic-test-token' },
  });
  assert.equal(capturedUrl, '/api/woo');
  const payload = JSON.parse(String(capturedInit?.body));
  assert.equal(payload.headers.authorization, 'Basic synthetic-test-token');
  assert.equal(payload.url, 'https://store.example.com/wp-json/wc/v3/orders');
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('x-wp-totalpages'), '2');
});

test('reserved and plaintext destinations never reach the network transport', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('Unexpected network call'); });
  await assert.rejects(apiFetch('https://store.example.invalid/wp-json'), /valid public store address/);
  await assert.rejects(apiFetch('http://store.example.com/wp-json'), /HTTPS/);
  assert.equal(calls, 0);
});

test('browser credentials round-trip as AES-GCM ciphertext with a nonextractable key', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  await saveCredentials('crypto-test', { username: 'sample-user', appPassword: 'synthetic-only-secret' });
  assert.deepEqual(await getCredentials('crypto-test'), { username: 'sample-user', appPassword: 'synthetic-only-secret' });
  const storage = await openDB('nextorder-secure', 2);
  const cipher = await storage.get('secrets', 'woo.credentials.crypto-test');
  assert.ok(cipher.data instanceof ArrayBuffer);
  assert.equal(cipher.iv.length, 12);
  assert.ok(!new TextDecoder().decode(cipher.data).includes('synthetic-only-secret'));
  const key = await storage.get('keys', 'nextorder.aes.key') as CryptoKey;
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', key));
  assert.equal(localValues.get('nextorder.enc.woo.credentials.crypto-test'), undefined);
  await deleteCredentials('crypto-test');
  assert.equal(await getCredentials('crypto-test'), null);
  storage.close();
});

test('encryption failure never falls back to plaintext or Base64 credential storage', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  t.mock.method(crypto.subtle, 'encrypt', async () => { throw new Error('Crypto unavailable'); });
  await assert.rejects(saveCredentials('failed-crypto', { username: 'demo', appPassword: 'synthetic' }), /Crypto unavailable/);
  const storage = await openDB('nextorder-secure', 2);
  assert.equal(await storage.get('secrets', 'woo.credentials.failed-crypto'), undefined);
  assert.equal(localValues.get('nextorder.enc.woo.credentials.failed-crypto'), undefined);
  storage.close();
});

test('Woo incremental requests use modification dates and retain pagination headers', async (t) => {
  const { fetchOrders } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  let upstream: URL | undefined;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    upstream = new URL(JSON.parse(String(init?.body)).url);
    return new Response('[{"id":7}]', { headers: { 'Content-Type': 'application/json', 'X-WP-TotalPages': '4' } });
  });
  const orders = await fetchOrders('https://store.example.com', { username: 'demo', appPassword: 'synthetic' }, {
    after: '2026-11-01T00:00:00.000Z', before: '2026-11-02T00:00:00.000Z', page: 2,
  }) as any;
  assert.equal(upstream?.searchParams.get('modified_after'), '2026-11-01T00:00:00');
  assert.equal(upstream?.searchParams.get('modified_before'), '2026-11-02T00:00:00');
  assert.equal(upstream?.searchParams.get('after'), null);
  assert.equal(upstream?.searchParams.get('dates_are_gmt'), 'true');
  assert.equal(orders.totalPages, 4);
});

test('category retrieval uses the Woo route and reads all advertised pages', async (t) => {
  const { fetchCategories } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const requested: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const upstream = new URL(JSON.parse(String(init?.body)).url);
    requested.push(upstream);
    const page = Number(upstream.searchParams.get('page'));
    const items = page === 1 ? Array.from({ length: 100 }, (_, index) => ({ id: index + 1 })) : [{ id: 101 }];
    return new Response(JSON.stringify(items), { headers: { 'Content-Type': 'application/json', 'X-WP-TotalPages': '2' } });
  });
  const items = await fetchCategories('https://store.example.com', { username: 'demo', appPassword: 'synthetic' });
  assert.equal(items.length, 101);
  assert.equal(requested.length, 2);
  assert.ok(requested.every((url) => url.pathname === '/wp-json/wc/v3/products/categories'));
});

test('variable products receive complete variation data rather than treating IDs as objects', async (t) => {
  const { fetchProducts } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const requested: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const upstream = new URL(JSON.parse(String(init?.body)).url);
    requested.push(upstream.pathname);
    const payload = upstream.pathname.endsWith('/variations')
      ? [{ id: 12, price: '490', attributes: [{ name: 'Size', option: 'M' }] }]
      : [{ id: 11, type: 'variable', variations: [12] }];
    return new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json', 'X-WP-TotalPages': '1' } });
  });
  const products = await fetchProducts('https://store.example.com', { username: 'demo', appPassword: 'synthetic' });
  assert.equal(products[0].variations[0].id, 12);
  assert.equal(products[0].variations[0].price, '490');
  assert.ok(requested.includes('/wp-json/wc/v3/products/11/variations'));
});

test('webhooks use supported topics and report rejected creation instead of claiming success', async (t) => {
  const { registerWebhooks } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const topics: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    if (payload.method === 'GET') return new Response('[]', { headers: { 'Content-Type': 'application/json' } });
    const topic = JSON.parse(payload.body).topic;
    topics.push(topic);
    return new Response(topic === 'order.created' ? '{"id":1}' : '{"message":"Not allowed"}', {
      status: topic === 'order.created' ? 201 : 403, headers: { 'Content-Type': 'application/json' },
    });
  });
  const result = await registerWebhooks('https://store.example.com', { username: 'demo', appPassword: 'synthetic' },
    'https://bridge.example.com', 'demo-id', 'synthetic-secret');
  assert.deepEqual(topics, ['order.created', 'order.updated']);
  assert.deepEqual(result.created, ['order.created']);
  assert.equal(result.failed.length, 1);
  assert.match(result.failed[0], /order.updated/);
  assert.deepEqual(result.skipped, []);
});

test('CSV export neutralizes formula markers and leading control characters in customer/product text', async () => {
  const { buildOrdersCsv } = await import('../src/services/exportShared');
  const base = {
    number: '1001', dateCreated: Date.UTC(2026, 10, 28), customerPhone: '', customerEmail: '',
    status: 'processing', paymentMethodTitle: 'Cash on delivery', total: '100', currencySymbol: '৳',
    customerName: 'Ordinary customer', lineItems: [{ name: 'Canvas tote', quantity: 1 }],
  } as unknown as Order;
  const dangerous = ['=1+1', '   +1+1', '\u00a0-2+3', '  @SUM(1,2)', '\tplain text', ' \rplain text'];
  for (const customerName of dangerous) {
    const csv = buildOrdersCsv([{ ...base, customerName }]);
    assert.ok(csv.includes('"' + "'" + customerName + '"'), 'The prefix must precede whitespace/control characters.');
  }
  const productCsv = buildOrdersCsv([{ ...base, lineItems: [
    { name: '  =HYPERLINK("https://example.invalid")', quantity: 1 } as Order['lineItems'][number],
  ] }]);
  assert.ok(productCsv.includes('"\'' + '  =HYPERLINK(""https://example.invalid"") x1"'));
  const normalCsv = buildOrdersCsv([{ ...base, customerName: 'O"Brien, Jr.' }]);
  assert.ok(normalCsv.includes('"O""Brien, Jr."'));
  assert.ok(!normalCsv.includes('"\'O'));
  assert.ok(normalCsv.includes('"Canvas tote x1"'));
});

test('a verified real-store connection completes its first sync through the actual proxy policy and persists data/checkpoints', async (t) => {
  const app = await loadSyncHarness();
  const { verifyConnection } = await import('../src/services/woocommerce');
  const store = fixtureStore('first-sync-contract');
  const seen: URL[] = [];
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '1.1.1.1', family: 4 }],
    request: async (target) => { seen.push(target.url); return fixtureWooResponse(target); },
  });
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(url, '/api/woo');
    return proxy(localProxyRequest(init));
  });
  t.after(async () => { await app.deleteStoreData(store.id); await deleteCredentials(store.id); });

  const verified = await verifyConnection(store.siteUrl, store.username!, 'synthetic-password');
  assert.equal(verified.name, store.name);
  await app.saveStore(store);
  await saveCredentials(store.id, { username: store.username!, appPassword: 'synthetic-password' });
  const result = await app.syncStore(store.id);

  assert.equal(result.ok, true, result.message);
  assert.deepEqual([result.orders, result.products, result.customers, result.categories], [51, 1, 1, 1]);
  const stats = await app.getStorageStats(store.id);
  assert.deepEqual([stats.orders, stats.products, stats.customers], [51, 1, 1]);
  assert.equal((await app.getProduct(store.id, 101))?.variations[0]?.id, 201);
  assert.equal((await app.getCategories(store.id))[0]?.name, 'Sample category');
  assert.equal((await app.getOrder(store.id, 51))?.customerName, 'Sample Customer');
  const updated = await app.getStore(store.id);
  assert.ok(updated?.lastSyncOrders && updated.lastSyncProducts && updated.lastSyncCustomers);
  assert.deepEqual(await app.getLastSyncResult(store.id), result);
  assert.ok(seen.some((url) => url.pathname.endsWith('/orders') && url.searchParams.get('page') === '2'));
  assert.ok(seen.some((url) => url.pathname.endsWith('/products/101/variations')));
  for (const url of seen.filter((url) => url.searchParams.has('modified_before'))) {
    assert.equal(url.searchParams.get('dates_are_gmt'), 'true');
    assert.equal(url.searchParams.get('orderby'), 'modified');
  }

  const storage = await openSnapshotStorage();
  const persisted = new SQL.Database((await loadSnapshot(storage))!);
  assert.equal(readRows<any>(persisted, 'SELECT COUNT(*) AS n FROM orders WHERE store_id = ?', [store.id])[0].n, 51);
  const persistedStore = readRows<any>(persisted, 'SELECT * FROM stores WHERE id = ?', [store.id])[0];
  assert.ok(persistedStore.last_sync_orders && persistedStore.last_sync_products && persistedStore.last_sync_customers);
  persisted.close();
  storage.close();
});

test('failed initial sync remains visible per store without advancing checkpoints and a retry recovers the same saved store', async (t) => {
  const app = await loadSyncHarness();
  const store = fixtureStore('sync-failure-retry');
  const other = fixtureStore('separate-store-result');
  let rejectOrders = true;
  const seen: string[] = [];
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '1.1.1.1', family: 4 }],
    request: async (target) => {
      seen.push(target.url.pathname);
      if (rejectOrders && target.url.pathname.endsWith('/orders')) {
        return new Response(JSON.stringify({ code: 'woocommerce_rest_cannot_view', message: 'This account cannot read orders.' }), {
          status: 403, headers: { 'Content-Type': 'application/json' },
        });
      }
      return fixtureWooResponse(target);
    },
  });
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(url, '/api/woo');
    return proxy(localProxyRequest(init));
  });
  t.after(async () => {
    await app.deleteStoreData(store.id); await app.deleteStoreData(other.id); await deleteCredentials(store.id);
  });
  await app.saveStore(store);
  await app.saveStore(other);
  await saveCredentials(store.id, { username: store.username!, appPassword: 'synthetic-password' });
  // Existing 2.3.0 databases have this row but no saved result summary.
  await app.setSyncState(store.id, 'orders', 'error', undefined, 'This API query is not permitted.');
  assert.match((await app.getLastSyncResult(store.id))?.message ?? '', /Orders could not sync: This API query is not permitted/);

  const failed = await app.syncStore(store.id);
  assert.equal(failed.ok, false);
  assert.match(failed.message, /Orders could not sync: This account cannot read orders/);
  assert.deepEqual(await app.getLastSyncResult(store.id), failed);
  assert.equal(await app.getLastSyncResult(other.id), null);
  assert.deepEqual(seen, ['/wp-json/wc/v3/orders']);
  const afterFailure = await app.getStore(store.id);
  assert.deepEqual([afterFailure?.lastSyncOrders, afterFailure?.lastSyncProducts, afterFailure?.lastSyncCustomers], [null, null, null]);
  assert.equal((await app.getStorageStats(store.id)).orders, 0);
  const storage = await openSnapshotStorage();
  const persisted = new SQL.Database((await loadSnapshot(storage))!);
  const saved = readRows<any>(persisted, 'SELECT value FROM settings WHERE key = ?', ['sync.lastResult.' + store.id])[0];
  assert.deepEqual(JSON.parse(saved.value), failed);
  persisted.close();
  storage.close();

  rejectOrders = false;
  const recovered = await app.syncStore(store.id);
  assert.equal(recovered.ok, true, recovered.message);
  assert.equal((await app.getStorageStats(store.id)).orders, 51);
  assert.ok((await app.getStore(store.id))?.lastSyncOrders);
  assert.deepEqual(await app.getLastSyncResult(store.id), recovered);
  assert.equal(await app.getLastSyncResult(other.id), null);
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

test('login resolves before slow history download and reconnecting preserves saved real-store records', { timeout: 5000 }, async (t) => {
  const app = await loadSyncHarness();
  const other = { ...fixtureStore('unrelated-real-store'), siteUrl: 'https://other.example.com' };
  let historyGate = deferred<void>();
  let historyStarted = deferred<void>();
  const running: Promise<unknown>[] = [];
  let connectedId: string | undefined;
  const stages: string[] = [];
  const progress: Array<NonNullable<ReturnType<SyncHarness['getSyncProgress']>>> = [];
  const subscription = app.onSyncProgress((_id, value) => { if (value) progress.push(value); });
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '1.1.1.1', family: 4 }],
    request: async (target) => {
      assert.equal(target.method, 'GET', 'Connecting and pulling history must not write to the store.');
      if (target.url.pathname.endsWith('/orders') && Number(target.url.searchParams.get('per_page')) > 1) {
        historyStarted.resolve();
        await historyGate.promise;
      }
      return fixtureWooResponse(target);
    },
  });
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(url, '/api/woo');
    return proxy(localProxyRequest(init));
  });
  t.after(async () => {
    historyGate.resolve();
    await Promise.allSettled(running);
    subscription.remove();
    if (connectedId) { await app.deleteStoreData(connectedId); await deleteCredentials(connectedId); }
    await app.deleteStoreData(other.id);
  });
  await app.saveStore(other);

  const connected = await app.connectAndStartSync('https://login.example.com', 'test-user', 'synthetic-password', {
    onProgress: (message) => { stages.push(message); },
  });
  connectedId = connected.store.id;
  running.push(connected.initialSync);
  await historyStarted.promise;
  assert.equal((await app.getStore(connectedId))?.isActive, true);
  assert.equal((await app.getStorageStats(connectedId)).orders, 0);
  assert.equal(app.getSyncProgress(connectedId)?.resource, 'orders');
  assert.equal(app.getSyncProgress(connectedId)?.page, 1);
  assert.deepEqual(stages, ['Checking your website…', 'Verifying order access…', 'Saving your connection…']);
  assert.ok(await getCredentials(connectedId));
  assert.ok(await app.getStore(other.id), 'Another real store remains saved.');

  historyGate.resolve();
  assert.equal((await connected.initialSync).ok, true);
  assert.equal((await app.getStorageStats(connectedId)).orders, 51);
  assert.ok(progress.some((value) => value.resource === 'orders' && value.page === 2 && value.totalPages === 2 && value.received === 51));
  assert.equal(app.getSyncProgress(connectedId), null);
  const saved = (await app.getStore(connectedId))!;

  historyGate = deferred<void>();
  historyStarted = deferred<void>();
  const reconnected = await app.connectAndStartSync('https://login.example.com', 'test-user', 'updated-synthetic-password');
  running.push(reconnected.initialSync);
  await historyStarted.promise;
  assert.equal(reconnected.store.id, connectedId, 'Reconnect reuses the same store and cache.');
  assert.deepEqual([reconnected.store.lastSyncOrders, reconnected.store.lastSyncProducts, reconnected.store.lastSyncCustomers],
    [saved.lastSyncOrders, saved.lastSyncProducts, saved.lastSyncCustomers]);
  assert.equal((await app.getStorageStats(connectedId)).orders, 51);
  assert.ok(await app.getStore(other.id));
  historyGate.resolve();
  assert.equal((await reconnected.initialSync).ok, true);
});

test('verification preserves discovery and order-access errors instead of masking them with system status', async (t) => {
  const { verifyConnection, WooError } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const seen: URL[] = [];
  let blockDiscovery = true;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const url = new URL(JSON.parse(String(init?.body)).url);
    seen.push(url);
    if (blockDiscovery) return new Response(JSON.stringify({ code: 'store_not_allowed', message: 'This store hostname is not enabled on this deployment.' }), {
      status: 403, headers: { 'Content-Type': 'application/json' },
    });
    if (url.pathname === '/wp-json') return new Response(JSON.stringify({ namespaces: ['wc/v3'] }), { headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ code: 'woocommerce_rest_cannot_view', message: 'This account cannot read orders.' }), {
      status: 403, headers: { 'Content-Type': 'application/json' },
    });
  });
  await assert.rejects(verifyConnection('https://store.example.com', 'test-user', 'synthetic'),
    (error) => error instanceof WooError && error.code === 'store_not_allowed' && /hostname is not enabled/.test(error.message));
  assert.equal(seen.length, 1);
  assert.ok(seen[0].searchParams.get('_fields')?.includes('namespaces'));
  blockDiscovery = false;
  await assert.rejects(verifyConnection('https://store.example.com', 'test-user', 'synthetic'),
    (error) => error instanceof WooError && error.status === 403 && /This account cannot read orders/.test(error.message));
  assert.equal(seen.length, 3);
  assert.ok(!seen.some((url) => url.pathname.endsWith('/system_status')));
});

test('the whole verification deadline includes a response body that never finishes', { timeout: 2000 }, async (t) => {
  const { verifyConnection, WooError } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  let body: ReadableStreamDefaultController<Uint8Array> | undefined;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) { body = controller; controller.enqueue(new TextEncoder().encode('{')); },
  }), { headers: { 'Content-Type': 'application/json' } }));
  t.after(() => { body?.close(); });
  await assert.rejects(verifyConnection('https://store.example.com', 'test-user', 'synthetic', { timeoutMs: 25 }),
    (error) => error instanceof WooError && error.code === 'timeout' && /verification timed out/.test(error.message));
});

test('native verification is bounded even when its HTTP plugin ignores abort signals', { timeout: 2000 }, async (t) => {
  const { verifyConnection, WooError } = await import('../src/services/woocommerce');
  t.mock.method(Capacitor, 'isNativePlatform', () => true);
  let requested: unknown;
  // In Node, CapacitorHttp uses its web implementation; the app still takes the native transport branch.
  t.mock.method(globalThis, 'fetch', (url: unknown) => { requested = url; return new Promise(() => undefined); });
  await assert.rejects(verifyConnection('https://store.example.com', 'test-user', 'synthetic', { timeoutMs: 25 }),
    (error) => error instanceof WooError && error.code === 'timeout');
  assert.match(String(requested), /^https:\/\/store\.example\.com\/wp-json\?/);
});

test('cancelling verification cannot save a store or start a late authenticated probe', { timeout: 2000 }, async (t) => {
  const app = await loadSyncHarness();
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const before = await app.getStores();
  const response = deferred<Response>();
  const started = deferred<void>();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; started.resolve(); return response.promise; });
  const controller = new AbortController();
  const connection = app.connectAndStartSync('https://cancelled.example.com', 'test-user', 'synthetic', { signal: controller.signal });
  const rejected = assert.rejects(connection, (error: any) => error?.code === 'cancelled');
  await started.promise;
  controller.abort();
  await rejected;
  response.resolve(new Response(JSON.stringify({ namespaces: ['wc/v3'] }), { headers: { 'Content-Type': 'application/json' } }));
  await Promise.resolve();
  assert.equal(requests, 1);
  assert.deepEqual(await app.getStores(), before);
});
