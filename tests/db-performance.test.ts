import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { migrateDatabase, readRows } from '../src/database/sqlite';
import { MIGRATIONS, SCHEMA_VERSION } from '../src/database/schema';
import { mapOrder, mapProduct } from '../src/services/woocommerce';
import { buildOrdersCsv } from '../src/services/exportShared';
import type { Store } from '../src/types';

type Harness = typeof import('../src/database/repositories') & Pick<typeof import('../src/database'), 'getDb'>;
const wasmPath = fileURLToPath(import.meta.resolve('sql.js/dist/sql-wasm.wasm'));
const bundled = await build({
  stdin: {
    contents: 'export * from "./src/database/repositories"; export { getDb } from "./src/database/index";',
    resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{
    name: 'node-test-wasm-path',
    setup(builder) {
      builder.onResolve({ filter: /sql-wasm\.wasm\?url$/ }, () => ({ path: wasmPath, namespace: 'wasm-url' }));
      builder.onLoad({ filter: /.*/, namespace: 'wasm-url' }, () => ({ contents: 'export default ' + JSON.stringify(wasmPath), loader: 'js' }));
      builder.onResolve({ filter: /^(?:sql\.js|idb)$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    },
  }],
});
const database = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')) as Harness;

function store(id: string): Store {
  return {
    id, siteUrl: 'https://store.example.com', name: id, username: 'fixture-user',
    currency: 'BDT', currencySymbol: '৳', authType: 'app_password', bridgeSecret: '',
    pushEnabled: false, isActive: false, createdAt: 1,
    lastSyncOrders: null, lastSyncProducts: null, lastSyncCustomers: null,
  };
}
function order(storeId: string, id: number, overrides: Record<string, unknown> = {}) {
  return mapOrder({
    id, number: String(id), status: 'processing', currency: 'BDT', total: '100', shipping_total: '10',
    date_created_gmt: '2026-11-28T10:00:00', date_modified_gmt: '2026-11-28T10:01:00', customer_id: 12,
    billing: { first_name: 'Fixture', last_name: 'Buyer', email: 'fixture@example.invalid', phone: '01700000000' },
    line_items: [{ id: id * 10, product_id: 99, name: 'Fixture product', quantity: 2, total: '90', subtotal: '90' }],
    ...overrides,
  }, store(storeId));
}

test('unchanged order polls and empty categories perform no database export or durable write', async (t) => {
  const id = 'db-noop';
  await database.saveStore(store(id));
  const original = order(id, 1);
  assert.equal(await database.upsertOrders(id, [original]), 1);
  const db = await database.getDb();
  const originalExport = db.export.bind(db);
  const originalPut = IDBObjectStore.prototype.put;
  let exports = 0;
  let snapshots = 0;
  t.mock.method(db, 'export', () => { exports++; return originalExport(); });
  t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    if (this.name === 'snapshots') snapshots++;
    return originalPut.apply(this, args);
  });
  assert.equal(await database.upsertOrders(id, [{ ...original, syncedAt: original.syncedAt + 15_000 }]), 0);
  assert.equal(await database.upsertOrders(id, []), 0);
  await database.upsertCategories(id, []);
  assert.equal(exports, 0);
  assert.equal(snapshots, 0);
  assert.equal((await database.getOrder(id, 1))?.syncedAt, original.syncedAt);
  assert.equal(await database.upsertOrders(id, [{ ...original, total: '125', syncedAt: original.syncedAt + 30_000 }]), 1);
  assert.equal(exports, 2, 'one rollback snapshot and one committed snapshot');
  assert.equal(snapshots, 1);
  assert.equal((await database.getOrder(id, 1))?.total, '125');
});

test('pending local edits, tags and queues survive remote refresh; remote cursor stays store-scoped', async () => {
  const a = 'db-pending-a';
  const b = 'db-pending-b';
  await database.saveStore(store(a));
  await database.saveStore(store(b));
  await database.upsertOrders(a, [order(a, 1), order(a, 2, { date_modified_gmt: '2026-11-28T09:00:00' })]);
  await database.upsertOrders(b, [order(b, 1, { total: '999', date_modified_gmt: '2030-01-01T00:00:00' })]);
  await database.setLocalOrderStatus(a, 1, 'completed');
  await database.addTag({ storeId: a, orderId: 1, tag: 'Local label' });
  await database.enqueueOp({ id: 'db-pending-op', storeId: a, resource: 'order', resourceId: 1, action: 'update_order_status', payload: { status: 'completed' } });
  const pending = await database.getOrder(a, 1);
  assert.equal(await database.getLatestOrderModified(a), Date.parse('2026-11-28T09:00:00Z'));
  const incoming = order(a, 1, { total: '150', date_modified_gmt: '2026-11-28T11:00:00' });
  assert.equal(await database.upsertOrders(a, [incoming]), 1);
  const result = await database.getOrder(a, 1);
  assert.equal(result?.status, 'completed');
  assert.equal(result?.syncStatus, 'pending');
  assert.equal(result?.dateModified, pending?.dateModified);
  assert.equal(result?.total, '150');
  assert.equal(result?.raw?.date_modified_gmt, '2026-11-28T11:00:00');
  assert.deepEqual(await database.getTags(a, 1), ['Local label']);
  assert.equal((await database.getPendingOps(a)).length, 1);
  assert.equal((await database.getOrder(b, 1))?.total, '999');
  assert.equal(await database.getLatestOrderModified('missing-store'), null);
  assert.equal(await database.upsertOrders(a, [{ ...incoming, syncedAt: incoming.syncedAt + 1 }]), 0);
});

test('list and analytics projections skip raw blobs while details and full export preserve them', async (t) => {
  const id = 'db-projection';
  await database.saveStore(store(id));
  const marker = '__large_raw_projection_marker__';
  const original = order(id, 3, { custom_payload: marker + 'x'.repeat(40_000), meta_data: [{ key: 'extra', value: marker }] });
  await database.upsertOrders(id, [original]);
  const originalParse = JSON.parse;
  let rawParses = 0;
  t.mock.method(JSON, 'parse', (text: string, reviver?: (this: any, key: string, value: any) => any) => {
    if (text.includes(marker)) rawParses++;
    return originalParse(text, reviver);
  });
  const list = await database.queryOrders(id);
  const recent = await database.getRecentOrders(id);
  const duplicates = await database.getOrdersSince(id, 0);
  const analytics = await database.getOrderAnalyticsRows(id, 0, Date.parse('2030-01-01T00:00:00Z'));
  assert.equal(rawParses, 0);
  assert.equal(list.items[0].raw, undefined);
  assert.equal(recent[0].lineItems[0].name, 'Fixture product');
  assert.equal(duplicates[0].customerPhone, '01700000000');
  assert.equal(analytics[0].shippingTotal, '10');
  assert.equal(analytics[0].lineItems[0].quantity, 2);
  assert.equal('raw' in analytics[0], false);
  assert.equal(buildOrdersCsv(list.items), buildOrdersCsv([original]));
  const detail = await database.getOrder(id, 3);
  assert.deepEqual(detail?.raw, original.raw);
  assert.deepEqual((await database.getOrdersForExport(id))[0].raw, original.raw);
  assert.ok(rawParses >= 2);
});

test('offset pages continue past 100 with deterministic ID ties and separate store totals', async () => {
  const id = 'db-pages';
  await database.saveStore(store(id));
  await database.upsertOrders(id, Array.from({ length: 151 }, (_, index) => order(id, index + 1)));
  const first = await database.queryOrders(id, { limit: 100 });
  const second = await database.queryOrders(id, { limit: 100, offset: 100 });
  assert.equal(first.total, 151);
  assert.equal(second.total, 151);
  assert.equal(first.items.length, 100);
  assert.equal(second.items.length, 51);
  assert.deepEqual([...first.items, ...second.items].map(item => item.id), Array.from({ length: 151 }, (_, index) => 151 - index));
  assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 151);
  assert.equal((await database.queryOrders(id, { status: 'completed' })).total, 0);
});

test('conditional writes restore memory and durable data when snapshot persistence fails', async (t) => {
  const id = 'db-rollback';
  await database.saveStore(store(id));
  const original = order(id, 1);
  await database.upsertOrders(id, [original]);
  const originalPut = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    if (this.name === 'snapshots') throw new Error('Synthetic quota failure');
    return originalPut.apply(this, args);
  });
  await assert.rejects(database.upsertOrders(id, [{ ...original, total: '500' }]), /Synthetic quota failure/);
  assert.equal((await database.getOrder(id, 1))?.total, '100');
  assert.equal(await database.upsertOrders(id, [{ ...original, syncedAt: original.syncedAt + 1 }]), 0);
});

test('a catalog response cannot overwrite a product edit confirmed after its request began', async (t) => {
  const a = 'db-product-race-a';
  const b = 'db-product-race-b';
  await database.saveStore(store(a));
  await database.saveStore(store(b));
  const raw = { id: 7, name: 'Original product', regular_price: '100', price: '100', stock_quantity: 10, stock_status: 'instock', manage_stock: true };
  const original = { ...mapProduct(raw, store(a)), syncedAt: 1_000 };
  await database.upsertProducts(a, [original]);
  await database.upsertProducts(b, [{ ...original, storeId: b }]);
  const requestStartedAt = 1_500;
  let now = 2_000;
  t.mock.method(Date, 'now', () => now);
  await database.setProductPriceLocal(a, 7, '250');
  await database.setProductStockLocal(a, 7, 30);
  now = 2_500;
  await database.markProductSynced(a, 7);
  const stale = { ...original, name: 'Older catalog response', syncedAt: 3_000 };
  await database.upsertProducts(a, [stale], { ignoreSyncedAfter: requestStartedAt });
  const kept = await database.getProduct(a, 7);
  assert.equal(kept?.regularPrice, '250');
  assert.equal(kept?.stockQuantity, 30);
  assert.equal(kept?.syncStatus, 'synced');
  assert.equal(kept?.syncedAt, 2_500);
  await database.upsertProducts(a, [stale], { ignoreSyncedAfter: 2_500 });
  assert.equal((await database.getProduct(a, 7))?.regularPrice, '250', 'equal-millisecond acknowledgement is protected');
  // The guard is store-scoped and accepts a response when there was no later edit.
  await database.upsertProducts(b, [{ ...stale, storeId: b }], { ignoreSyncedAfter: requestStartedAt });
  assert.equal((await database.getProduct(b, 7))?.name, 'Older catalog response');
  // A direct mutation response bypasses the stale-catalog guard.
  await database.upsertProducts(a, [{ ...original, regularPrice: '275', price: '275', stockQuantity: 31, syncedAt: 4_000 }]);
  assert.equal((await database.getProduct(a, 7))?.regularPrice, '275');
  assert.equal((await database.getProduct(a, 7))?.stockQuantity, 31);
});

test('late order reads preserve newer acknowledgements while allowing old clock corrections', async (t) => {
  const id = 'db-order-read-race';
  await database.saveStore(store(id));
  const original = { ...order(id, 8), syncedAt: 1_000 };
  await database.upsertOrders(id, [original]);
  let now = 2_000;
  t.mock.method(Date, 'now', () => now);
  await database.setLocalOrderStatus(id, 8, 'completed');
  // The old GET has already been decoded, but acknowledgement commits before its upsert.
  const oldResponse = { ...original, syncedAt: 2_100 };
  now = 2_500;
  await database.setOrderSyncStatus(id, 8, 'synced');
  assert.equal(await database.upsertOrders(id, [oldResponse], { ignoreSyncedAfter: 1_500 }), 0);
  assert.equal((await database.getOrder(id, 8))?.status, 'completed');
  assert.equal((await database.getOrder(id, 8))?.syncedAt, 2_500);
  assert.equal(await database.upsertOrders(id, [oldResponse], { ignoreSyncedAfter: 2_500 }), 0);

  // An old cached device timestamp in the future must not block all future reads.
  await database.upsertOrders(id, [{ ...original, total: '120', syncedAt: 99_000 }]);
  now = 4_500;
  const corrected = { ...original, total: '130', dateModified: Date.parse('2020-01-01T00:00:00Z'), syncedAt: 4_400 };
  assert.equal(await database.upsertOrders(id, [corrected], { ignoreSyncedAfter: 4_000 }), 1);
  assert.equal((await database.getOrder(id, 8))?.total, '130');
  assert.equal((await database.getOrder(id, 8))?.dateModified, corrected.dateModified);
  assert.equal((await database.getOrder(id, 8))?.syncedAt, 4_400);

  now = 5_000;
  await database.setLocalOrderStatus(id, 8, 'on-hold');
  now = 5_200;
  assert.equal(await database.upsertOrders(id, [{ ...corrected, total: '140', syncedAt: 5_200 }], { ignoreSyncedAfter: 5_100 }), 1);
  assert.equal((await database.getOrder(id, 8))?.status, 'on-hold');
  assert.equal((await database.getOrder(id, 8))?.syncStatus, 'pending');
});

test('additive index migration preserves existing rows and supports ordered filtered pages', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  for (const migration of MIGRATIONS.filter(item => item.version <= 4)) {
    for (const statement of migration.statements) db.run(statement);
  }
  db.run('DELETE FROM schema_meta');
  db.run('INSERT INTO schema_meta VALUES (4)');
  db.run('INSERT INTO settings (key,value) VALUES (?,?)', ['retained-setting', 'kept']);
  migrateDatabase(db);
  assert.equal(readRows<{ version: number }>(db, 'SELECT version FROM schema_meta')[0].version, SCHEMA_VERSION);
  assert.equal(readRows<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', ['retained-setting'])[0].value, 'kept');
  const plan = readRows<{ detail: string }>(db,
    'EXPLAIN QUERY PLAN SELECT id FROM orders WHERE store_id = ? AND status = ? ORDER BY date_created DESC, id DESC LIMIT 100 OFFSET 100',
    ['store', 'processing']);
  assert.ok(plan.some(row => row.detail.includes('idx_orders_store_status_date_id')));
  assert.equal(plan.some(row => row.detail.includes('TEMP B-TREE')), false);
  migrateDatabase(db);
  assert.equal(readRows<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', ['retained-setting'])[0].value, 'kept');
  db.close();
});
