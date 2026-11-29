import 'fake-indexeddb/auto';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { Capacitor } from '@capacitor/core';
import { createWooProxyHandler } from '../server/woo-proxy';
import type { ValidatedProxyRequest } from '../server/proxy-policy';
import { saveCredentials, deleteCredentials } from '../src/services/credentials';
import type { Store } from '../src/types';

const localValues = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => localValues.get(key) ?? null,
    setItem: (key: string, value: string) => { localValues.set(key, value); },
    removeItem: (key: string) => { localValues.delete(key); },
  },
});

type Harness = typeof import('../src/services/sync') & typeof import('../src/services/woocommerce')
  & typeof import('../src/database/repositories');
const bundled = await build({
  stdin: {
    contents: 'export * from "./src/services/sync"; export * from "./src/services/woocommerce"; export * from "./src/database/repositories";',
    resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', write: false, define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'node-assets', setup(builder) {
    const wasm = fileURLToPath(import.meta.resolve('sql.js/dist/sql-wasm.wasm'));
    builder.onResolve({ filter: /sql-wasm\.wasm\?url$/ }, () => ({ path: wasm, namespace: 'wasm-url' }));
    builder.onLoad({ filter: /.*/, namespace: 'wasm-url' }, () => ({ contents: 'export default ' + JSON.stringify(wasm), loader: 'js' }));
    builder.onResolve({ filter: /^(?:\.\/credentials|@\/services\/credentials)$/ }, () => ({
      path: new URL('../src/services/credentials.ts', import.meta.url).href, external: true,
    }));
    builder.onResolve({ filter: /^(?:sql\.js|idb|@capacitor\/[^/]+)$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
  } }],
});
const app: Harness = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const SERVER_NOW = Date.UTC(2026, 10, 28, 12);
const iso = (time: number) => new Date(time).toISOString().slice(0, 19);
function order(id: number, modified: number, number = String(id)) {
  return {
    id, number, status: 'processing', currency: 'BDT', total: '100',
    date_created_gmt: iso(modified), date_modified_gmt: iso(modified), customer_id: 1,
    billing: { first_name: 'Synthetic', last_name: 'Customer', email: 'synthetic@example.invalid' },
    line_items: [{ id, product_id: 101, name: 'Fixture item', quantity: 1, subtotal: '100', total: '100' }],
  };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
async function seed(t: TestContext, id: string, rows: any[], historyComplete = true): Promise<Store> {
  const store: Store = {
    id, name: id, siteUrl: 'https://store.example.com', description: '', currency: 'BDT', currencySymbol: '৳',
    authType: 'app_password', username: 'synthetic-user', bridgeSecret: 'synthetic-only', pushEnabled: false, isActive: false,
    createdAt: SERVER_NOW - 86400000, lastSyncOrders: historyComplete ? SERVER_NOW - 60000 : null,
    lastSyncProducts: null, lastSyncCustomers: null,
  };
  await app.saveStore(store);
  await saveCredentials(id, { username: store.username!, appPassword: 'synthetic-only' });
  await app.upsertOrders(id, rows.map((raw) => app.mapOrder(raw, store)));
  t.after(async () => { await app.deleteStoreData(id); await deleteCredentials(id); });
  return store;
}

class WooFixture {
  now = SERVER_NOW;
  sendDate = true;
  siteOffsetMinutes = 360;
  requests: Array<{ url: URL; method: string }> = [];
  product: any = { id: 101, name: 'Fixture product', type: 'simple', price: '10', regular_price: '10', stock_quantity: 2, manage_stock: true };
  constructor(public orders: any[]) {}
  response(target: ValidatedProxyRequest): Response {
    const path = target.url.pathname;
    const detailId = path.match(/\/orders\/(\d+)$/)?.[1];
    if (detailId) {
      const index = this.orders.findIndex((row) => row.id === Number(detailId));
      if (index < 0) return this.json({ message: 'Order not found.' }, 404);
      if (target.method === 'PUT') {
        this.orders[index] = { ...this.orders[index], ...JSON.parse(target.body ?? '{}'), date_modified_gmt: iso(this.now) };
      }
      return this.json(this.orders[index]);
    }
    if (path.endsWith('/products/101') && target.method === 'PUT') {
      this.product = { ...this.product, ...JSON.parse(target.body ?? '{}') };
      return this.json(this.product);
    }
    if (path.endsWith('/products')) return this.page([this.product], target.url);
    if (path.endsWith('/customers') || path.endsWith('/products/categories')) return this.page([], target.url);
    if (!path.endsWith('/orders')) throw new Error('Unexpected fixture route: ' + path);
    const parseBoundary = (value: string): number => {
      // Reproduce the documented older WP_Date_Query behavior on a UTC+06 store.
      const explicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
      return explicitOffset ? Date.parse(value) + this.siteOffsetMinutes * 60000 : Date.parse(value + 'Z');
    };
    let rows = [...this.orders];
    const after = target.url.searchParams.get('modified_after');
    const before = target.url.searchParams.get('modified_before');
    if (after) rows = rows.filter((raw) => Date.parse(raw.date_modified_gmt + 'Z') > parseBoundary(after));
    if (before) rows = rows.filter((raw) => Date.parse(raw.date_modified_gmt + 'Z') < parseBoundary(before));
    const key = target.url.searchParams.get('orderby') === 'date' ? 'date_created_gmt' : 'date_modified_gmt';
    const direction = target.url.searchParams.get('order') === 'desc' ? -1 : 1;
    rows.sort((a, b) => direction * (Date.parse(a[key] + 'Z') - Date.parse(b[key] + 'Z') || a.id - b.id));
    return this.page(rows, target.url);
  }
  json(value: unknown, status = 200, extra: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(value), { status, headers: {
      'Content-Type': 'application/json', ...(this.sendDate ? { Date: new Date(this.now).toUTCString() } : {}), ...extra,
    } });
  }
  page(rows: any[], url: URL): Response {
    const size = Number(url.searchParams.get('per_page')) || 50;
    const page = Number(url.searchParams.get('page')) || 1;
    return this.json(rows.slice((page - 1) * size, page * size), 200, {
      'X-WP-Total': String(rows.length), 'X-WP-TotalPages': String(Math.ceil(rows.length / size)),
    });
  }
}
function installProxy(t: TestContext, fixture: WooFixture, override?: (target: ValidatedProxyRequest) => Promise<Response | undefined>) {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '1.1.1.1', family: 4 }],
    request: async (target) => {
      fixture.requests.push({ url: target.url, method: target.method });
      return await override?.(target) ?? fixture.response(target);
    },
  });
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(url, '/api/woo');
    const headers = new Headers(init?.headers);
    headers.set('Origin', 'http://localhost:5173');
    return proxy(new Request('http://localhost:5173/api/woo', { ...init, headers }));
  });
}

test('GMT-safe incremental sync repairs more than one recent head despite an advanced device checkpoint', async (t) => {
  let tick = 0;
  t.mock.method(Date, 'now', () => SERVER_NOW + 6 * 3600000 + tick++);
  const old = order(1, SERVER_NOW - 2 * 3600000);
  const store = await seed(t, 'legacy-gmt-repair', [old]);
  await app.saveStore({ ...store, lastSyncOrders: SERVER_NOW + 6 * 3600000 });
  const unrelated = await seed(t, 'other-gmt-store', [order(9002, SERVER_NOW - 86400000, 'unrelated')]);
  const additions = Array.from({ length: 61 }, (_, index) => order(9000 + index, SERVER_NOW - 61000 + index * 1000,
    index === 60 ? '25644' : String(25000 + index)));
  const fixture = new WooFixture([old, ...additions]);
  installProxy(t, fixture);
  const result = await app.syncOrders(store.id, { forceFresh: true });
  assert.equal(result.ok, true, result.message);
  assert.equal((await app.getStorageStats(store.id)).orders, 62);
  assert.equal((await app.getOrder(store.id, 9060))?.number, '25644');
  assert.equal((await app.getOrder(unrelated.id, 9002))?.number, 'unrelated');
  const scans = fixture.requests.filter(({ url }) => url.searchParams.get('orderby') === 'modified');
  assert.ok(scans.length >= 2, 'The missing gap must be paginated, not replaced by only the newest 25.');
  for (const { url } of scans) {
    assert.match(url.searchParams.get('modified_after')!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    assert.equal(url.searchParams.get('modified_before'), iso(SERVER_NOW));
    assert.equal(url.searchParams.get('dates_are_gmt'), 'true');
  }
  assert.equal(scans[0].url.searchParams.get('modified_after'), iso(SERVER_NOW - 2 * 3600000 - 5 * 60000));
  const cursor = await app.getSetting<any>('sync.ordersCursor.v1.' + store.id, null);
  assert.equal(cursor.through, SERVER_NOW, 'Remote cursor must not use the six-hours-ahead device clock.');
  assert.ok(fixture.requests.every(({ url }) => url.pathname.endsWith('/orders')));
});

test('a manual refresh during an active order check awaits one fresh follow-up pass', { timeout: 5000 }, async (t) => {
  const old = order(1, SERVER_NOW - 60000);
  const store = await seed(t, 'fresh-follow-up', [old]);
  const fixture = new WooFixture([old]);
  const held = deferred();
  const started = deferred();
  let heads = 0;
  installProxy(t, fixture, async (target) => {
    if (target.url.searchParams.get('orderby') === 'date' && ++heads === 1) {
      const snapshot = fixture.response(target);
      started.resolve();
      await held.promise;
      return snapshot;
    }
  });
  const first = app.syncOrders(store.id);
  t.after(() => held.resolve());
  await started.promise;
  const manual = app.syncOrders(store.id, { forceFresh: true });
  assert.notEqual(manual, first);
  assert.equal(app.syncOrders(store.id, { forceFresh: true }), manual, 'Repeated clicks coalesce the follow-up.');
  assert.equal(app.syncOrders(store.id), first, 'Automatic polls reuse the current pass.');
  fixture.now += 60000;
  fixture.orders.push(order(2, fixture.now - 1000, '25644'));
  held.resolve();
  assert.equal((await first).ok, true);
  assert.equal((await manual).ok, true);
  assert.equal(heads, 2);
  assert.equal((await app.getOrder(store.id, 2))?.number, '25644');
});

test('orders refresh during a slow catalog download and stale catalog data cannot revert an acknowledged edit', { timeout: 5000 }, async (t) => {
  const old = order(1, SERVER_NOW - 60000);
  const store = await seed(t, 'parallel-catalog', [old]);
  const fixture = new WooFixture([old]);
  await app.upsertProducts(store.id, [app.mapProduct(fixture.product, store)]);
  const productStarted = deferred();
  const releaseProduct = deferred();
  installProxy(t, fixture, async (target) => {
    if (target.url.pathname.endsWith('/products') && target.method === 'GET') {
      const stale = fixture.response(target);
      productStarted.resolve();
      await releaseProduct.promise;
      return stale;
    }
  });
  const full = app.syncStore(store.id);
  t.after(() => releaseProduct.resolve());
  await productStarted.promise;
  await app.setProductStockLocal(store.id, 101, 9);
  await app.enqueueOp({ id: 'stock-in-flight', storeId: store.id, resource: 'product', resourceId: 101,
    action: 'update_product_stock', payload: { stock_quantity: 9 } });
  assert.equal((await app.flushPendingOps(store.id)).applied, 1);
  fixture.now += 60000;
  fixture.orders.push(order(2, fixture.now - 1000, '25644'));
  const live = await app.syncOrders(store.id, { forceFresh: true });
  assert.equal(live.ok, true, live.message);
  assert.equal((await app.getOrder(store.id, 2))?.number, '25644');
  assert.equal(app.getFullSyncProgress(store.id)?.resource, 'products');
  releaseProduct.resolve();
  assert.equal((await full).ok, true);
  assert.equal((await app.getProduct(store.id, 101))?.stockQuantity, 9);
});

test('first history publishes saved pages promptly and does not advance a failed pagination checkpoint', async (t) => {
  const rows = Array.from({ length: 80 }, (_, index) => order(index + 1, SERVER_NOW - (100 - index) * 1000));
  const store = await seed(t, 'partial-history', [], false);
  const fixture = new WooFixture(rows);
  let rejectSecond = true;
  let commits = 0;
  const subscription = app.onOrdersChanged((id) => { if (id === store.id) commits++; });
  t.after(() => subscription.remove());
  installProxy(t, fixture, async (target) => {
    if (rejectSecond && target.url.pathname.endsWith('/orders') && target.url.searchParams.get('page') === '2') {
      return fixture.json({ message: 'Temporary fixture error.' }, 503);
    }
  });
  const failed = await app.syncStore(store.id);
  assert.equal(failed.ok, false);
  assert.ok(commits >= 2, 'The head and a completed history page publish before the failing page.');
  assert.equal((await app.getOrder(store.id, 80))?.id, 80);
  assert.equal((await app.getStorageStats(store.id)).orders, 50);
  assert.equal((await app.getStore(store.id))?.lastSyncOrders, null);
  assert.equal(await app.getSetting('sync.ordersCursor.v1.' + store.id, null), null);
  rejectSecond = false;
  assert.equal((await app.syncStore(store.id)).ok, true);
  assert.equal((await app.getStorageStats(store.id)).orders, 80);
  assert.ok((await app.getStore(store.id))?.lastSyncOrders);
});

test('an unchanged poll avoids cache snapshots and preserves an existing catalog error', async (t) => {
  const rows = [order(1, SERVER_NOW - 60000)];
  const store = await seed(t, 'no-op-poll', rows);
  const fixture = new WooFixture(rows);
  installProxy(t, fixture);
  assert.equal((await app.syncOrders(store.id, { forceFresh: true })).ok, true);
  await app.setSyncState(store.id, 'products', 'error', undefined, 'Catalog access denied.');
  const revision = app.getOrdersRevision(store.id);
  let snapshots = 0;
  const original = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if (this.name === 'snapshots') snapshots++;
    return Reflect.apply(original, this, args);
  });
  fixture.now += 15000;
  const unchanged = await app.syncOrders(store.id);
  assert.equal(unchanged.changedOrders, 0);
  assert.equal(app.getOrdersRevision(store.id), revision);
  assert.equal(snapshots, 0);
  const combined = await app.getLastSyncResult(store.id);
  assert.equal(combined?.ok, false);
  assert.match(combined?.message ?? '', /Products could not sync: Catalog access denied/);
});

test('missing Date headers use remote modification timestamps instead of the device clock', async (t) => {
  const old = order(1, SERVER_NOW - 3600000);
  const store = await seed(t, 'no-server-date', [old]);
  const fixture = new WooFixture([old, order(2, SERVER_NOW - 1000)]);
  fixture.sendDate = false;
  installProxy(t, fixture);
  const result = await app.syncOrders(store.id, { forceFresh: true });
  assert.equal(result.ok, true, result.message);
  const cursor = await app.getSetting<any>('sync.ordersCursor.v1.' + store.id, null);
  assert.equal(cursor.through, SERVER_NOW - 1000);
  assert.ok(fixture.requests.every(({ url }) => !url.searchParams.has('modified_before')));
});

test('an old detail response cannot undo or re-pend a status acknowledged while its GET was in flight', { timeout: 5000 }, async (t) => {
  const row = order(1, SERVER_NOW - 60000);
  const store = await seed(t, 'detail-status-race', [row]);
  const fixture = new WooFixture([row]);
  await app.setLocalOrderStatus(store.id, row.id, 'completed');
  await app.enqueueOp({ id: 'ack-during-detail', storeId: store.id, resource: 'order', resourceId: row.id,
    action: 'update_order_status', payload: { status: 'completed' } });
  const started = deferred();
  const release = deferred();
  installProxy(t, fixture, async (target) => {
    if (target.method === 'GET' && target.url.pathname.endsWith('/orders/1')) {
      const oldResponse = fixture.response(target);
      started.resolve();
      await release.promise;
      return oldResponse;
    }
  });
  const detail = app.refreshOrderDetails(store.id, row.id);
  t.after(() => release.resolve());
  await started.promise;
  const beforeAcknowledgement = app.getOrdersRevision(store.id);
  assert.equal((await app.flushPendingOps(store.id)).applied, 1);
  assert.ok(app.getOrdersRevision(store.id) > beforeAcknowledgement, 'An acknowledged queued edit publishes an order revision.');
  const acknowledgedRevision = app.getOrdersRevision(store.id);
  release.resolve();
  assert.equal(await detail, true);
  const saved = await app.getOrder(store.id, row.id);
  assert.equal(saved?.status, 'completed');
  assert.equal(saved?.syncStatus, 'synced');
  assert.equal(app.getOrdersRevision(store.id), acknowledgedRevision, 'The ignored stale GET must not publish a false change.');
});
