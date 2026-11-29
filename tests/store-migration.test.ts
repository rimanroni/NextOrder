import test from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs, { type Database } from 'sql.js';
import { MIGRATIONS, SCHEMA_VERSION } from '../src/database/schema';
import { migrateDatabase, readRows } from '../src/database/sqlite';

const SQL = await initSqlJs();

function previousDatabase(): Database {
  const db = new SQL.Database();
  for (const migration of MIGRATIONS.filter(item => item.version <= 3)) {
    for (const statement of migration.statements) db.run(statement);
  }
  db.run('INSERT INTO schema_meta (version) VALUES (3)');
  return db;
}

function addStore(db: Database, id: string, url: string, active: number): void {
  db.run('INSERT INTO stores (id,site_url,name,bridge_secret,created_at,is_active) VALUES (?,?,?,?,?,?)',
    [id, url, 'Stored shop', 'synthetic-secret', 1, active]);
  db.run('INSERT INTO orders (store_id,id,number,status,date_created,date_modified,currency,currency_symbol,synced_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, 42, '42', 'processing', 1, 1, 'BDT', '৳', 1]);
  db.run('INSERT INTO products (store_id,id,name,synced_at) VALUES (?,?,?,?)', [id, 10, 'Saved product', 1]);
  db.run('INSERT INTO pending_ops (id,store_id,resource,resource_id,action,payload,status,attempts,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    ['queue-' + id, id, 'order', 42, 'update_order_status', '{"status":"completed"}', 'pending', 0, 1, 1]);
  db.run('INSERT INTO settings (key,value) VALUES (?,?)', ['sync.lastResult.' + id, '{"ok":true}']);
}

test('upgrade removes the retired sample store and retains real stores, cached records, settings and pending writes', () => {
  const db = previousDatabase();
  addStore(db, 'nextorder-demo', 'https://demo.nextorder.invalid', 0);
  addStore(db, 'real-shop', 'https://shop.example.com', 1);
  db.run('INSERT INTO settings (key,value) VALUES (?,?)', ['settings', '{"backgroundSync":true}']);
  const realBefore = Object.fromEntries(['stores', 'orders', 'products', 'pending_ops'].map(table => [table,
    readRows(db, `SELECT * FROM ${table} WHERE ${table === 'stores' ? 'id' : 'store_id'} = ?`, ['real-shop']),
  ]));

  migrateDatabase(db);
  migrateDatabase(db);

  assert.equal(readRows<{ version: number }>(db, 'SELECT version FROM schema_meta')[0].version, SCHEMA_VERSION);
  for (const table of ['stores', 'orders', 'products', 'pending_ops']) {
    const key = table === 'stores' ? 'id' : 'store_id';
    assert.deepEqual(readRows(db, `SELECT * FROM ${table} WHERE ${key} = ?`, ['nextorder-demo']), []);
    assert.deepEqual(readRows(db, `SELECT * FROM ${table} WHERE ${key} = ?`, ['real-shop']), realBefore[table]);
  }
  assert.equal(readRows(db, 'SELECT * FROM settings WHERE key = ?', ['sync.lastResult.nextorder-demo']).length, 0);
  assert.equal(readRows(db, 'SELECT * FROM settings WHERE key = ?', ['sync.lastResult.real-shop']).length, 1);
  assert.equal(readRows(db, 'SELECT * FROM settings WHERE key = ?', ['settings']).length, 1);
  db.close();
});

test('retired-store cleanup requires both the generated identifier and its reserved hostname', () => {
  const db = previousDatabase();
  addStore(db, 'nextorder-demo', 'https://shop.example.com', 1);
  migrateDatabase(db);
  assert.equal(readRows(db, 'SELECT * FROM stores').length, 1);
  assert.equal(readRows(db, 'SELECT * FROM orders').length, 1);
  assert.equal(readRows(db, 'SELECT * FROM products').length, 1);
  assert.equal(readRows(db, 'SELECT * FROM pending_ops').length, 1);
  assert.equal(readRows(db, 'SELECT * FROM settings WHERE key = ?', ['sync.lastResult.nextorder-demo']).length, 1);
  db.close();
});
