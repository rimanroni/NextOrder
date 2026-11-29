import { all, conditionalTransaction, count, first, run, transaction, type Bind } from './index';
import type {
  AnalyticsSnapshot,
  Category,
  ChecklistItem,
  Customer,
  NotificationRecord,
  Order,
  OrderNote,
  OrderTag,
  PendingOp,
  Product,
  Store,
  SyncStatus,
} from '@/types';

type Row = Record<string, any>;
const json = <T>(value: any, fallback: T): T => {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
};

/* ------------------------------------------------------------------ stores */

const storeFromRow = (r: Row): Store => ({
  id: r.id,
  siteUrl: r.site_url,
  name: r.name,
  description: r.description ?? undefined,
  currency: r.currency,
  currencySymbol: r.currency_symbol,
  locale: r.locale ?? undefined,
  avatarUrl: r.avatar_url ?? undefined,
  authType: r.auth_type,
  username: r.username ?? undefined,
  bridgeSecret: r.bridge_secret,
  pushEnabled: !!r.push_enabled,
  isActive: !!r.is_active,
  wcVersion: r.wc_version ?? undefined,
  createdAt: r.created_at,
  lastSyncOrders: r.last_sync_orders ?? null,
  lastSyncProducts: r.last_sync_products ?? null,
  lastSyncCustomers: r.last_sync_customers ?? null,
});

export async function getStores(): Promise<Store[]> {
  const rows = await all<Row>('SELECT * FROM stores ORDER BY created_at ASC');
  return rows.map(storeFromRow);
}

export async function getStore(id: string): Promise<Store | null> {
  const row = await first<Row>('SELECT * FROM stores WHERE id = ?', [id]);
  return row ? storeFromRow(row) : null;
}

export async function getActiveStore(): Promise<Store | null> {
  const row = await first<Row>('SELECT * FROM stores WHERE is_active = 1 LIMIT 1');
  return row ? storeFromRow(row) : null;
}

export async function saveStore(store: Store): Promise<void> {
  await run(
    `INSERT OR REPLACE INTO stores (
      id, site_url, name, description, currency, currency_symbol, locale, avatar_url,
      auth_type, username, bridge_secret, push_enabled, is_active, wc_version, created_at,
      last_sync_orders, last_sync_products, last_sync_customers
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      store.id, store.siteUrl, store.name, store.description ?? null, store.currency,
      store.currencySymbol, store.locale ?? null, store.avatarUrl ?? null, store.authType,
      store.username ?? null, store.bridgeSecret, store.pushEnabled ? 1 : 0,
      store.isActive ? 1 : 0, store.wcVersion ?? null, store.createdAt,
      store.lastSyncOrders, store.lastSyncProducts, store.lastSyncCustomers,
    ],
  );
}

export async function setActiveStore(id: string): Promise<void> {
  await transaction(async ({ run }) => {
    await run('UPDATE stores SET is_active = 0');
    await run('UPDATE stores SET is_active = 1 WHERE id = ?', [id]);
  });
}

/** Leaves every store disconnected so the app opens the connect screen again. */
export async function clearActiveStore(): Promise<void> {
  await run('UPDATE stores SET is_active = 0');
}

export async function updateStoreSync(storeId: string, resource: 'orders' | 'products' | 'customers', ts: number): Promise<void> {
  const column = resource === 'orders' ? 'last_sync_orders' : resource === 'products' ? 'last_sync_products' : 'last_sync_customers';
  await run(`UPDATE stores SET ${column} = ? WHERE id = ?`, [ts, storeId]);
}

export async function updateStoreField(storeId: string, field: string, value: string | number | null): Promise<void> {
  const allowed = ['name', 'push_enabled', 'bridge_secret', 'wc_version', 'avatar_url'];
  if (!allowed.includes(field)) throw new Error(`Field ${field} is not updatable`);
  await run(`UPDATE stores SET ${field} = ? WHERE id = ?`, [value, storeId]);
}

export async function deleteStoreData(storeId: string): Promise<void> {
  await transaction(async ({ run }) => {
    for (const table of [
      'orders', 'order_notes', 'order_tags', 'order_checklist', 'products', 'customers',
      'categories', 'analytics_cache', 'sync_state', 'pending_ops', 'notifications',
      'search_history', 'courier_config',
    ]) {
      await run(`DELETE FROM ${table} WHERE store_id = ?`, [storeId]);
    }
    await run('DELETE FROM stores WHERE id = ?', [storeId]);
  });
}

/** Clears downloaded business data but keeps the store, credentials and offline queue. */
export async function clearCachedBusinessData(storeId: string): Promise<void> {
  await transaction(async ({ run }) => {
    for (const table of [
      'orders', 'order_notes', 'order_tags', 'order_checklist', 'products',
      'customers', 'categories', 'analytics_cache',
    ]) {
      await run(`DELETE FROM ${table} WHERE store_id = ?`, [storeId]);
    }
    await run(
      'UPDATE stores SET last_sync_orders = NULL, last_sync_products = NULL, last_sync_customers = NULL WHERE id = ?',
      [storeId],
    );
  });
}

/* ------------------------------------------------------------------ orders */

const addressFromRow = (r: Row | null) =>
  json<Order['billing']>(r, {
    firstName: '', lastName: '', address1: '', city: '', country: '',
  });

const orderFromRow = (r: Row): Order => ({
  storeId: r.store_id,
  id: r.id,
  number: r.number,
  status: r.status,
  dateCreated: r.date_created,
  dateModified: r.date_modified,
  currency: r.currency,
  currencySymbol: r.currency_symbol,
  total: r.total,
  subtotal: r.subtotal,
  shippingTotal: r.shipping_total,
  discountTotal: r.discount_total,
  taxTotal: r.tax_total,
  paymentMethod: r.payment_method ?? '',
  paymentMethodTitle: r.payment_method_title ?? '',
  paymentStatus: r.payment_status ?? '',
  customerId: r.customer_id ?? 0,
  customerName: r.customer_name ?? '',
  customerEmail: r.customer_email ?? '',
  customerPhone: r.customer_phone ?? '',
  billing: addressFromRow(r.billing),
  shipping: addressFromRow(r.shipping),
  customerNote: r.customer_note ?? '',
  lineItems: json(r.line_items, []),
  shippingLines: json(r.shipping_lines, []),
  orderKey: r.order_key ?? undefined,
  parentId: r.parent_id ?? 0,
  version: r.version ?? undefined,
  createdVia: r.created_via ?? undefined,
  datePaid: r.date_paid ?? undefined,
  dateCompleted: r.date_completed ?? undefined,
  pricesIncludeTax: !!r.prices_include_tax,
  shippingTax: r.shipping_tax ?? '0',
  cartTax: r.cart_tax ?? '0',
  feeLines: json(r.fee_lines, []),
  couponLines: json(r.coupon_lines, []),
  taxLines: json(r.tax_lines, []),
  refunds: json(r.refunds, []),
  metaData: json(r.meta_data, []),
  links: json(r.links, {}),
  customerIpAddress: r.customer_ip_address ?? undefined,
  customerUserAgent: r.customer_user_agent ?? undefined,
  raw: r.raw === undefined ? undefined : json<Record<string, any>>(r.raw, {}),
  syncStatus: r.sync_status as SyncStatus,
  syncedAt: r.synced_at,
});

const ORDER_COLUMNS = [
  'store_id', 'id', 'number', 'status', 'date_created', 'date_modified', 'currency', 'currency_symbol',
  'total', 'subtotal', 'shipping_total', 'discount_total', 'tax_total', 'payment_method',
  'payment_method_title', 'payment_status', 'customer_id', 'customer_name', 'customer_email',
  'customer_phone', 'billing', 'shipping', 'customer_note', 'line_items', 'shipping_lines',
  'sync_status', 'synced_at', 'raw', 'parent_id', 'order_key', 'version', 'created_via', 'date_paid',
  'date_completed', 'prices_include_tax', 'shipping_tax', 'cart_tax', 'fee_lines', 'coupon_lines',
  'tax_lines', 'refunds', 'meta_data', 'links', 'customer_ip_address', 'customer_user_agent',
];
// Cards, duplicate checks and selected-order CSV need these fields, but not the
// duplicate raw payload or detail-only metadata arrays. Detail/export reads remain full.
const ORDER_LIST_COLUMNS = ORDER_COLUMNS.filter(column => ![
  'raw', 'fee_lines', 'coupon_lines', 'tax_lines', 'refunds', 'meta_data', 'links',
].includes(column)).join(', ');
const UPSERT_ORDER_SQL = `INSERT OR REPLACE INTO orders (${ORDER_COLUMNS.join(', ')}) VALUES (${ORDER_COLUMNS.map(() => '?').join(',')})`;

function orderValues(storeId: string, incoming: Order, existing?: Row): Bind[] {
  const o = existing?.sync_status === 'pending'
    ? { ...incoming, status: existing.status, syncStatus: 'pending' as const, dateModified: existing.date_modified }
    : incoming;
  return [
    storeId, o.id, o.number, o.status, o.dateCreated, o.dateModified, o.currency,
    o.currencySymbol, o.total, o.subtotal, o.shippingTotal, o.discountTotal, o.taxTotal,
    o.paymentMethod, o.paymentMethodTitle, o.paymentStatus, o.customerId, o.customerName,
    o.customerEmail, o.customerPhone, JSON.stringify(o.billing), JSON.stringify(o.shipping),
    o.customerNote, JSON.stringify(o.lineItems), JSON.stringify(o.shippingLines),
    o.syncStatus, o.syncedAt, JSON.stringify(o.raw ?? {}), o.parentId ?? 0,
    o.orderKey ?? null, o.version ?? null, o.createdVia ?? null, o.datePaid ?? null,
    o.dateCompleted ?? null, o.pricesIncludeTax ? 1 : 0, o.shippingTax ?? '0',
    o.cartTax ?? '0', JSON.stringify(o.feeLines ?? []), JSON.stringify(o.couponLines ?? []),
    JSON.stringify(o.taxLines ?? []), JSON.stringify(o.refunds ?? []),
    JSON.stringify(o.metaData ?? []), JSON.stringify(o.links ?? {}),
    o.customerIpAddress ?? null, o.customerUserAgent ?? null,
  ];
}

/** Protect responses accepted during this request, without freezing a cache written under an old future device clock. */
function wasSyncedSinceRequest(row: Row | undefined, requestStartedAt: number | undefined): boolean {
  return requestStartedAt !== undefined && !!row
    && row.synced_at >= requestStartedAt && row.synced_at <= Date.now();
}

/** Return changed business records; repeated polls do not rewrite snapshots for syncedAt alone. */
export async function upsertOrders(
  storeId: string,
  orders: Order[],
  options: { ignoreSyncedAfter?: number } = {},
): Promise<number> {
  if (!orders.length) return 0;
  const unique = [...new Map(orders.map(order => [order.id, order])).values()];
  return await conditionalTransaction(async ({ all }) => {
    const existing = new Map<number, Row>();
    // Keep parameter counts within conservative SQLite limits, including large first downloads.
    for (let start = 0; start < unique.length; start += 250) {
      const ids = unique.slice(start, start + 250).map(order => order.id);
      const rows = await all<Row>(`SELECT * FROM orders WHERE store_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [storeId, ...ids]);
      for (const row of rows) existing.set(row.id, row);
    }
    const changed: Bind[][] = [];
    for (const incoming of unique) {
      const row = existing.get(incoming.id);
      if (wasSyncedSinceRequest(row, options.ignoreSyncedAfter)) continue;
      const values = orderValues(storeId, incoming, row);
      if (!row || ORDER_COLUMNS.some((column, index) => column !== 'synced_at' && row[column] !== values[index])) changed.push(values);
    }
    return changed.length ? changed : null;
  }, async ({ run }, changed) => {
    for (const values of changed) await run(UPSERT_ORDER_SQL, values);
    return changed.length;
  }) ?? 0;
}

/** A local pending edit uses the device clock, so it cannot seed a remote modification cursor. */
export async function getLatestOrderModified(storeId: string): Promise<number | null> {
  const row = await first<{ latest: number | null }>(
    "SELECT MAX(date_modified) AS latest FROM orders WHERE store_id = ? AND sync_status = 'synced'",
    [storeId],
  );
  return row?.latest != null && Number.isFinite(row.latest) && row.latest > 0 ? row.latest : null;
}

export interface OrderQuery {
  status?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export async function queryOrders(storeId: string, opts: OrderQuery = {}): Promise<{ items: Order[]; total: number }> {
  const where: string[] = ['store_id = ?'];
  const params: any[] = [storeId];
  if (opts.status && opts.status !== 'all') {
    where.push('status = ?');
    params.push(opts.status);
  }
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim()}%`;
    where.push('(number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ? OR customer_email LIKE ? OR line_items LIKE ?)');
    params.push(q, q, q, q, q);
  }
  const clause = where.join(' AND ');
  const total = await count(`SELECT COUNT(*) as c FROM orders WHERE ${clause}`, params);
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const rows = await all<Row>(`SELECT ${ORDER_LIST_COLUMNS} FROM orders WHERE ${clause} ORDER BY date_created DESC, id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
  return { items: rows.map(orderFromRow), total };
}

export async function getOrder(storeId: string, id: number): Promise<Order | null> {
  const row = await first<Row>('SELECT * FROM orders WHERE store_id = ? AND id = ?', [storeId, id]);
  return row ? orderFromRow(row) : null;
}

export async function getAllOrderIds(storeId: string): Promise<number[]> {
  const rows = await all<Row>('SELECT id FROM orders WHERE store_id = ?', [storeId]);
  return rows.map((r) => r.id as number);
}

export async function getOrderStatusMap(storeId: string): Promise<Record<number, string>> {
  const rows = await all<Row>('SELECT id, status FROM orders WHERE store_id = ?', [storeId]);
  const map: Record<number, string> = {};
  for (const r of rows) map[r.id] = r.status;
  return map;
}

export async function getRecentOrders(storeId: string, limit = 5): Promise<Order[]> {
  const rows = await all<Row>(`SELECT ${ORDER_LIST_COLUMNS} FROM orders WHERE store_id = ? ORDER BY date_created DESC, id DESC LIMIT ?`, [storeId, Math.min(Math.max(limit, 1), 100)]);
  return rows.map(orderFromRow);
}

export async function getOrdersByCustomer(
  storeId: string,
  customerId: number,
  identity?: { email?: string; phone?: string; name?: string },
): Promise<Order[]> {
  const rows = customerId > 0 ? await all<Row>(
    'SELECT * FROM orders WHERE store_id = ? AND customer_id = ? ORDER BY date_created DESC',
    [storeId, customerId],
  ) : [];
  if (rows.length) return rows.map(orderFromRow);

  // Order-derived customers get a synthetic negative ID, and guest orders have no
  // customer ID. Match by the identity saved from billing instead.
  const email = (identity?.email || '').trim().toLowerCase();
  const phone = (identity?.phone || '').replace(/\D/g, '');
  const name = (identity?.name || '').trim().toLowerCase();
  if (!email && !phone && !name) return [];
  const allRows = await all<Row>('SELECT * FROM orders WHERE store_id = ? ORDER BY date_created DESC', [storeId]);
  const matched = allRows.filter((row) => {
    const rowEmail = String(row.customer_email || '').trim().toLowerCase();
    const rowPhone = String(row.customer_phone || '').replace(/\D/g, '');
    const rowName = String(row.customer_name || '').trim().toLowerCase();
    return (!!email && rowEmail === email)
      || (!!phone && rowPhone === phone)
      || (!email && !phone && !!name && rowName === name);
  });
  return matched.map(orderFromRow);
}

/** Full local order set for CSV export — not paginated. */
export async function getOrdersForExport(storeId: string): Promise<Order[]> {
  const rows = await all<Row>('SELECT * FROM orders WHERE store_id = ? ORDER BY date_created DESC', [storeId]);
  return rows.map(orderFromRow);
}

export async function getOrdersInRange(storeId: string, from: number, to: number): Promise<Order[]> {
  const rows = await all<Row>(
    'SELECT * FROM orders WHERE store_id = ? AND date_created >= ? AND date_created <= ? ORDER BY date_created ASC',
    [storeId, from, to],
  );
  return rows.map(orderFromRow);
}

export type OrderAnalyticsRow = Pick<Order, 'id' | 'storeId' | 'dateCreated' | 'status' | 'total' | 'shippingTotal' | 'lineItems'>;

/** Analytics scans amounts and items only; it does not decode each full WooCommerce response. */
export async function getOrderAnalyticsRows(storeId: string, from: number, to: number): Promise<OrderAnalyticsRow[]> {
  const rows = await all<Row>(
    'SELECT id, store_id, date_created, status, total, shipping_total, line_items FROM orders WHERE store_id = ? AND date_created >= ? AND date_created <= ? ORDER BY date_created ASC, id ASC',
    [storeId, from, to],
  );
  return rows.map(row => ({
    id: row.id, storeId: row.store_id, dateCreated: row.date_created,
    status: row.status, total: row.total, shippingTotal: row.shipping_total,
    lineItems: json<Order['lineItems']>(row.line_items, []),
  }));
}

export async function getOrdersSince(storeId: string, since: number): Promise<Order[]> {
  const rows = await all<Row>(`SELECT ${ORDER_LIST_COLUMNS} FROM orders WHERE store_id = ? AND date_created >= ? ORDER BY date_created DESC, id DESC`, [storeId, since]);
  return rows.map(orderFromRow);
}

export async function countOrdersByStatus(storeId: string): Promise<Record<string, number>> {
  const rows = await all<Row>('SELECT status, COUNT(*) as c FROM orders WHERE store_id = ? GROUP BY status', [storeId]);
  const result: Record<string, number> = {};
  for (const r of rows) result[r.status] = r.c;
  return result;
}

export async function setOrderSyncStatus(storeId: string, id: number, status: SyncStatus): Promise<void> {
  await run('UPDATE orders SET sync_status = ?, synced_at = ? WHERE store_id = ? AND id = ?', [status, Date.now(), storeId, id]);
}

export async function setLocalOrderStatus(storeId: string, id: number, status: string): Promise<void> {
  await run('UPDATE orders SET status = ?, sync_status = ?, date_modified = ? WHERE store_id = ? AND id = ?', [
    status, 'pending', Date.now(), storeId, id,
  ]);
}

/* -------------------------------------------------------------- order notes */

export async function getNotes(storeId: string, orderId: number): Promise<OrderNote[]> {
  const rows = await all<Row>('SELECT * FROM order_notes WHERE store_id = ? AND order_id = ? ORDER BY date_created DESC', [storeId, orderId]);
  return rows.map((r) => ({
    id: r.id, orderId: r.order_id, author: r.author ?? '', authorEmail: r.author_email ?? undefined,
    content: r.content, dateCreated: r.date_created, isLocal: !!r.is_local,
  }));
}

export async function addLocalNote(storeId: string, orderId: number, content: string): Promise<number> {
  const id = -Date.now();
  await run(
    'INSERT OR REPLACE INTO order_notes (store_id, order_id, id, author, content, date_created, is_local, sync_status) VALUES (?,?,?,?,?,?,?,?)',
    [storeId, orderId, id, 'You (local)', content, Date.now(), 1, 'synced'],
  );
  return id;
}

export async function deleteNote(storeId: string, orderId: number, id: number): Promise<void> {
  await run('DELETE FROM order_notes WHERE store_id = ? AND order_id = ? AND id = ?', [storeId, orderId, id]);
}

export async function addRemoteNote(storeId: string, orderId: number, note: OrderNote): Promise<void> {
  await run(
    'INSERT OR REPLACE INTO order_notes (store_id, order_id, id, author, author_email, content, date_created, is_local, sync_status) VALUES (?,?,?,?,?,?,?,?,?)',
    [storeId, orderId, note.id, note.author, note.authorEmail ?? null, note.content, note.dateCreated, 0, 'synced'],
  );
}

/* --------------------------------------------------------------- order tags */

export async function getTags(storeId: string, orderId: number): Promise<string[]> {
  const rows = await all<Row>('SELECT tag FROM order_tags WHERE store_id = ? AND order_id = ?', [storeId, orderId]);
  return rows.map((r) => r.tag as string);
}

export async function addTag(tag: OrderTag): Promise<void> {
  await run('INSERT OR IGNORE INTO order_tags (store_id, order_id, tag) VALUES (?,?,?)', [tag.storeId, tag.orderId, tag.tag]);
}

export async function removeTag(storeId: string, orderId: number, tag: string): Promise<void> {
  await run('DELETE FROM order_tags WHERE store_id = ? AND order_id = ? AND tag = ?', [storeId, orderId, tag]);
}

/* ------------------------------------------------------------ order checklist */

export async function getChecklist(storeId: string, orderId: number): Promise<ChecklistItem[]> {
  const row = await first<Row>('SELECT items FROM order_checklist WHERE store_id = ? AND order_id = ?', [storeId, orderId]);
  if (row) return json<ChecklistItem[]>(row.items, []);
  const templates = await all<Row>('SELECT label FROM checklist_templates ORDER BY position ASC');
  return templates.map((t) => ({ id: `tpl-${t.label}`, label: t.label, done: false }));
}

export async function saveChecklist(storeId: string, orderId: number, items: ChecklistItem[]): Promise<void> {
  await run(
    'INSERT OR REPLACE INTO order_checklist (store_id, order_id, items, updated_at) VALUES (?,?,?,?)',
    [storeId, orderId, JSON.stringify(items), Date.now()],
  );
}

/* ----------------------------------------------------------------- products */

const productFromRow = (r: Row): Product => ({
  storeId: r.store_id,
  id: r.id,
  name: r.name,
  slug: r.slug ?? '',
  sku: r.sku ?? '',
  status: r.status ?? 'publish',
  description: r.description ?? '',
  shortDescription: r.short_description ?? '',
  price: r.price ?? '0',
  regularPrice: r.regular_price ?? '0',
  salePrice: r.sale_price ?? '',
  stockStatus: r.stock_status ?? 'instock',
  stockQuantity: r.stock_quantity ?? null,
  manageStock: !!r.manage_stock,
  categories: json(r.categories, []),
  images: json(r.images, []),
  variations: json(r.variations, []),
  totalSales: r.total_sales ?? 0,
  syncStatus: r.sync_status ?? 'synced',
  syncedAt: r.synced_at,
});

export async function upsertProducts(
  storeId: string,
  products: Product[],
  options: { ignoreSyncedAfter?: number } = {},
): Promise<void> {
  if (!products.length) return;
  await transaction(async ({ run, first }) => {
    for (const incoming of products) {
      const pending = await first<Row>('SELECT * FROM products WHERE store_id = ? AND id = ?', [storeId, incoming.id]);
      // A catalog response can finish after a queued edit was confirmed by the
      // independent orders lane. Keep that newer local result; mutation replies
      // intentionally omit this request-start guard. Equality is conservative
      // because the request and acknowledgement can share one millisecond.
      if (wasSyncedSinceRequest(pending ?? undefined, options.ignoreSyncedAfter)) continue;
      const p = pending?.sync_status === 'pending'
        ? { ...incoming, price: pending.price, regularPrice: pending.regular_price, salePrice: pending.sale_price,
            stockQuantity: pending.stock_quantity, stockStatus: pending.stock_status,
            manageStock: !!pending.manage_stock, syncStatus: 'pending' as const }
        : incoming;
      await run(
        `INSERT OR REPLACE INTO products (
          store_id, id, name, slug, sku, status, description, short_description, price,
          regular_price, sale_price, stock_status, stock_quantity, manage_stock, categories,
          images, variations, total_sales, sync_status, synced_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          storeId, p.id, p.name, p.slug, p.sku, p.status, p.description, p.shortDescription,
          p.price, p.regularPrice, p.salePrice, p.stockStatus, p.stockQuantity,
          p.manageStock ? 1 : 0, JSON.stringify(p.categories), JSON.stringify(p.images),
          JSON.stringify(p.variations), p.totalSales, p.syncStatus, p.syncedAt,
        ],
      );
    }
  });
}

export interface ProductQuery {
  search?: string;
  stock?: 'all' | 'instock' | 'low' | 'outofstock';
  categoryId?: number;
  limit?: number;
  offset?: number;
}

export async function queryProducts(storeId: string, opts: ProductQuery = {}): Promise<{ items: Product[]; total: number }> {
  const where: string[] = ['store_id = ?'];
  const params: any[] = [storeId];
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim()}%`;
    where.push('(name LIKE ? OR sku LIKE ? OR short_description LIKE ?)');
    params.push(q, q, q);
  }
  if (opts.stock === 'instock') where.push("stock_status = 'instock' AND (stock_quantity IS NULL OR stock_quantity > 5)");
  if (opts.stock === 'low') where.push('stock_quantity IS NOT NULL AND stock_quantity > 0 AND stock_quantity <= 5');
  if (opts.stock === 'outofstock') where.push("(stock_status = 'outofstock' OR stock_quantity = 0)");
  if (opts.categoryId) {
    where.push('categories LIKE ?');
    params.push(`%${opts.categoryId}%`);
  }
  const clause = where.join(' AND ');
  const total = await count(`SELECT COUNT(*) as c FROM products WHERE ${clause}`, params);
  const rows = await all<Row>(
    `SELECT * FROM products WHERE ${clause} ORDER BY name ASC LIMIT ? OFFSET ?`,
    [...params, Math.min(opts.limit ?? 30, 100), Math.max(opts.offset ?? 0, 0)],
  );
  return { items: rows.map(productFromRow), total };
}

export async function getProduct(storeId: string, id: number): Promise<Product | null> {
  const row = await first<Row>('SELECT * FROM products WHERE store_id = ? AND id = ?', [storeId, id]);
  return row ? productFromRow(row) : null;
}

export async function countProducts(storeId: string): Promise<{ total: number; low: number; out: number }> {
  const total = await count('SELECT COUNT(*) as c FROM products WHERE store_id = ?', [storeId]);
  const low = await count('SELECT COUNT(*) as c FROM products WHERE store_id = ? AND stock_quantity > 0 AND stock_quantity <= 5', [storeId]);
  const out = await count("SELECT COUNT(*) as c FROM products WHERE store_id = ? AND (stock_status = 'outofstock' OR stock_quantity = 0)", [storeId]);
  return { total, low, out };
}

export async function setProductStockLocal(storeId: string, id: number, quantity: number): Promise<void> {
  await run('UPDATE products SET stock_quantity = ?, stock_status = ?, manage_stock = 1, sync_status = ?, synced_at = ? WHERE store_id = ? AND id = ?', [
    quantity, quantity > 0 ? 'instock' : 'outofstock', 'pending', Date.now(), storeId, id,
  ]);
}

export async function markProductSynced(storeId: string, id: number): Promise<void> {
  await run('UPDATE products SET sync_status = ?, synced_at = ? WHERE store_id = ? AND id = ?', [
    'synced', Date.now(), storeId, id,
  ]);
}

export async function setProductPriceLocal(storeId: string, id: number, price: string, salePrice?: string): Promise<void> {
  const sale = salePrice ?? '';
  const current = sale !== '' && Number(sale) < Number(price) ? sale : price;
  await run('UPDATE products SET price = ?, regular_price = ?, sale_price = ?, sync_status = ?, synced_at = ? WHERE store_id = ? AND id = ?', [
    current, price, sale, 'pending', Date.now(), storeId, id,
  ]);
}

/* ---------------------------------------------------------------- customers */

const customerFromRow = (r: Row): Customer => ({
  storeId: r.store_id,
  id: r.id,
  name: r.name,
  username: r.username ?? undefined,
  firstName: r.first_name ?? undefined,
  lastName: r.last_name ?? undefined,
  role: r.role ?? undefined,
  email: r.email ?? '',
  phone: r.phone ?? '',
  avatarUrl: r.avatar_url ?? undefined,
  billing: addressFromRow(r.billing),
  shipping: addressFromRow(r.shipping),
  ordersCount: r.orders_count ?? 0,
  totalSpent: r.total_spent ?? '0',
  dateRegistered: r.date_registered ?? 0,
  dateModified: r.date_modified ?? undefined,
  locale: r.locale ?? undefined,
  metaData: json<Customer['metaData']>(r.meta_data, []),
  links: json<Record<string, any> | undefined>(r.links, undefined),
  raw: json<Record<string, any> | undefined>(r.raw, undefined),
  syncedAt: r.synced_at,
});

export async function upsertCustomers(storeId: string, customers: Customer[]): Promise<void> {
  if (!customers.length) return;
  await transaction(async ({ run }) => {
    for (const c of customers) {
      await run(
        `INSERT OR REPLACE INTO customers (
          store_id, id, name, username, first_name, last_name, role, email, phone,
          avatar_url, billing, shipping, orders_count, total_spent, date_registered,
          date_modified, locale, meta_data, links, raw, synced_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          storeId, c.id, c.name, c.username ?? null, c.firstName ?? null,
          c.lastName ?? null, c.role ?? null, c.email, c.phone, c.avatarUrl ?? null,
          JSON.stringify(c.billing), JSON.stringify(c.shipping), c.ordersCount,
          c.totalSpent, c.dateRegistered, c.dateModified ?? null, c.locale ?? null,
          JSON.stringify(c.metaData ?? []), JSON.stringify(c.links ?? null),
          JSON.stringify(c.raw ?? null), c.syncedAt,
        ],
      );
    }
  });
}

export async function queryCustomers(storeId: string, search?: string, limit = 30): Promise<Customer[]> {
  const params: any[] = [storeId];
  let where = 'store_id = ?';
  if (search?.trim()) {
    const q = `%${search.trim()}%`;
    where += ' AND (name LIKE ? OR email LIKE ? OR phone LIKE ? OR username LIKE ? OR billing LIKE ? OR shipping LIKE ?)';
    params.push(q, q, q, q, q, q);
  }
  const rows = await all<Row>(`SELECT * FROM customers WHERE ${where} ORDER BY name ASC LIMIT ?`, [...params, limit]);
  return rows.map(customerFromRow);
}

export async function getCustomer(storeId: string, id: number): Promise<Customer | null> {
  const row = await first<Row>('SELECT * FROM customers WHERE store_id = ? AND id = ?', [storeId, id]);
  return row ? customerFromRow(row) : null;
}

/* --------------------------------------------------------------- categories */

export async function upsertCategories(storeId: string, categories: Category[]): Promise<void> {
  if (!categories.length) return;
  await transaction(async ({ run }) => {
    for (const c of categories) {
      await run(
        'INSERT OR REPLACE INTO categories (store_id, id, name, slug, parent_id, count, synced_at) VALUES (?,?,?,?,?,?,?)',
        [storeId, c.id, c.name, c.slug, c.parentId, c.count, c.syncedAt],
      );
    }
  });
}

export async function getCategories(storeId: string): Promise<Category[]> {
  const rows = await all<Row>('SELECT * FROM categories WHERE store_id = ? ORDER BY name ASC', [storeId]);
  return rows.map((r) => ({
    storeId: r.store_id, id: r.id, name: r.name, slug: r.slug ?? '', parentId: r.parent_id ?? 0,
    count: r.count ?? 0, syncedAt: r.synced_at,
  }));
}

/* ------------------------------------------------------------- analytics cache */

export async function saveAnalytics(snapshot: AnalyticsSnapshot): Promise<void> {
  await run(
    'INSERT OR REPLACE INTO analytics_cache (store_id, period, data, computed_at) VALUES (?,?,?,?)',
    [snapshot.storeId, snapshot.period, JSON.stringify(snapshot), snapshot.computedAt],
  );
}

export async function getAnalytics(storeId: string, period: string): Promise<AnalyticsSnapshot | null> {
  const row = await first<Row>('SELECT data FROM analytics_cache WHERE store_id = ? AND period = ?', [storeId, period]);
  return row ? json<AnalyticsSnapshot>(row.data, null as any) : null;
}

/* --------------------------------------------------------------- sync state */

export async function getSyncState(storeId: string, resource: string): Promise<{ lastSync: number | null; status: string; error?: string }> {
  const row = await first<Row>('SELECT * FROM sync_state WHERE store_id = ? AND resource = ?', [storeId, resource]);
  return { lastSync: row?.last_sync ?? null, status: row?.status ?? 'idle', error: row?.last_error ?? undefined };
}

export async function setSyncState(storeId: string, resource: string, status: string, lastSync?: number, error?: string): Promise<void> {
  await run(
    `INSERT OR REPLACE INTO sync_state (store_id, resource, last_sync, status, last_error) VALUES (?,?,?,?,?)`,
    [storeId, resource, lastSync ?? null, status, error ?? null],
  );
}

/* --------------------------------------------------------------- pending ops */

const opFromRow = (r: Row): PendingOp => ({
  id: r.id, storeId: r.store_id, resource: r.resource, resourceId: r.resource_id,
  action: r.action, payload: json(r.payload, {}), status: r.status, attempts: r.attempts,
  lastError: r.last_error ?? undefined, createdAt: r.created_at, updatedAt: r.updated_at,
});

export async function enqueueOp(op: Omit<PendingOp, 'status' | 'attempts' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const now = Date.now();
  await run(
    `INSERT OR REPLACE INTO pending_ops (id, store_id, resource, resource_id, action, payload, status, attempts, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [op.id, op.storeId, op.resource, op.resourceId, op.action, JSON.stringify(op.payload), 'pending', 0, now, now],
  );
  return op.id;
}

export async function getPendingOps(storeId?: string): Promise<PendingOp[]> {
  const rows = storeId
    ? await all<Row>("SELECT * FROM pending_ops WHERE status IN ('pending','failed') AND store_id = ? ORDER BY created_at ASC", [storeId])
    : await all<Row>("SELECT * FROM pending_ops WHERE status IN ('pending','failed') ORDER BY created_at ASC");
  return rows.map(opFromRow);
}

export async function updateOp(id: string, patch: Partial<Pick<PendingOp, 'status' | 'attempts' | 'lastError'>>): Promise<void> {
  const fields: string[] = [];
  const params: any[] = [];
  if (patch.status) { fields.push('status = ?'); params.push(patch.status); }
  if (patch.attempts !== undefined) { fields.push('attempts = ?'); params.push(patch.attempts); }
  if (patch.lastError !== undefined) { fields.push('last_error = ?'); params.push(patch.lastError); }
  fields.push('updated_at = ?'); params.push(Date.now());
  params.push(id);
  await run(`UPDATE pending_ops SET ${fields.join(', ')} WHERE id = ?`, params);
}

export async function deleteOp(id: string): Promise<void> {
  await run('DELETE FROM pending_ops WHERE id = ?', [id]);
}

export async function countPendingOps(storeId?: string): Promise<number> {
  return storeId
    ? count("SELECT COUNT(*) as c FROM pending_ops WHERE status IN ('pending','failed','processing') AND store_id = ?", [storeId])
    : count("SELECT COUNT(*) as c FROM pending_ops WHERE status IN ('pending','failed','processing')");
}

/* --------------------------------------------------------------- storage stats */

export async function getStorageStats(storeId: string) {
  const [orders, products, customers, notes, notifications, pending] = await Promise.all([
    count('SELECT COUNT(*) as c FROM orders WHERE store_id = ?', [storeId]),
    count('SELECT COUNT(*) as c FROM products WHERE store_id = ?', [storeId]),
    count('SELECT COUNT(*) as c FROM customers WHERE store_id = ?', [storeId]),
    count('SELECT COUNT(*) as c FROM order_notes WHERE store_id = ?', [storeId]),
    count('SELECT COUNT(*) as c FROM notifications WHERE store_id = ?', [storeId]),
    countPendingOps(storeId),
  ]);
  return { orders, products, customers, notes, notifications, pending };
}

/* -------------------------------------------------------------- notifications */

export async function addNotification(n: NotificationRecord): Promise<void> {
  await run(
    'INSERT OR REPLACE INTO notifications (id, store_id, title, body, type, order_id, read, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [n.id, n.storeId, n.title, n.body, n.type, n.orderId ?? null, n.read ? 1 : 0, n.createdAt],
  );
}

export async function getNotifications(storeId: string, limit = 50): Promise<NotificationRecord[]> {
  const rows = await all<Row>('SELECT * FROM notifications WHERE store_id = ? ORDER BY created_at DESC LIMIT ?', [storeId, limit]);
  return rows.map((r) => ({
    id: r.id, storeId: r.store_id, title: r.title, body: r.body, type: r.type,
    orderId: r.order_id ?? undefined, read: !!r.read, createdAt: r.created_at,
  }));
}

export async function markNotificationRead(id: string): Promise<void> {
  await run('UPDATE notifications SET read = 1 WHERE id = ?', [id]);
}

export async function markAllNotificationsRead(storeId: string): Promise<void> {
  await run('UPDATE notifications SET read = 1 WHERE store_id = ?', [storeId]);
}

export async function clearNotifications(storeId: string): Promise<void> {
  await run('DELETE FROM notifications WHERE store_id = ?', [storeId]);
}

/* ------------------------------------------------------------------ settings */

export async function getSetting<T = string>(key: string, fallback: T): Promise<T> {
  const row = await first<Row>('SELECT value FROM settings WHERE key = ?', [key]);
  if (!row) return fallback;
  try { return JSON.parse(row.value) as T; } catch { return row.value as T; }
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [key, JSON.stringify(value)]);
}

/* ------------------------------------------------------------- search history */

export async function addSearch(storeId: string, query: string, scope = 'orders'): Promise<void> {
  if (!query.trim()) return;
  await run('INSERT INTO search_history (store_id, query, scope, created_at) VALUES (?,?,?,?)', [storeId, query.trim(), scope, Date.now()]);
  await run(`DELETE FROM search_history WHERE id NOT IN (SELECT id FROM search_history ORDER BY created_at DESC LIMIT 50)`);
}

export async function getSearchHistory(storeId: string, scope = 'orders'): Promise<string[]> {
  const rows = await all<Row>('SELECT query FROM search_history WHERE store_id = ? AND scope = ? ORDER BY created_at DESC LIMIT 8', [storeId, scope]);
  return rows.map((r) => r.query as string);
}

export async function clearSearchHistory(storeId: string): Promise<void> {
  await run('DELETE FROM search_history WHERE store_id = ?', [storeId]);
}

/* ------------------------------------------------------------ courier config */

export async function getCourierConfigs(storeId: string) {
  const rows = await all<Row>('SELECT * FROM courier_config WHERE store_id = ?', [storeId]);
  return rows.map((r) => ({ provider: r.provider, enabled: !!r.enabled, updatedAt: r.updated_at }));
}

export async function saveCourierConfig(storeId: string, provider: string, enabled: boolean, credentialRef?: string): Promise<void> {
  await run(
    'INSERT OR REPLACE INTO courier_config (store_id, provider, credential_ref, enabled, updated_at) VALUES (?,?,?,?,?)',
    [storeId, provider, credentialRef ?? null, enabled ? 1 : 0, Date.now()],
  );
}
