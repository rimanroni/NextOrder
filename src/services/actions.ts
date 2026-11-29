import { transaction, type TransactionAccess } from '@/database';
import { getOrder, getPendingOps } from '@/database/repositories';
import type { PendingOp, PendingOpAction } from '@/types';
import { isOnline } from './network';
import { flushPendingOps } from './sync';

async function queue(
  storeId: string, resource: 'order' | 'product', resourceId: number,
  action: PendingOpAction, payload: Record<string, unknown>,
  updateLocal: (tx: TransactionAccess) => Promise<void>,
): Promise<{ synced: boolean; error?: string }> {
  const now = Date.now();
  const opId = crypto.randomUUID();
  await transaction(async (tx) => {
    await updateLocal(tx);
    await tx.run(
      'INSERT INTO pending_ops (id,store_id,resource,resource_id,action,payload,status,attempts,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [opId, storeId, resource, resourceId, action, JSON.stringify(payload), 'pending', 0, now, now],
    );
  });
  if (!(await isOnline())) {
    return { synced: false, error: 'Device is offline. Queued to sync automatically when online.' };
  }
  await flushPendingOps(storeId);
  const remaining = await getPendingOps(storeId);
  const stillPending = remaining.find((op: PendingOp) => op.id === opId);
  if (stillPending) {
    return { synced: false, error: stillPending.lastError || 'Could not reach WooCommerce right now. Queued for retry.' };
  }
  if (resource === 'order') {
    const order = await getOrder(storeId, resourceId);
    if (order && order.syncStatus === 'pending') {
      return { synced: false, error: 'Saved locally · waiting for WooCommerce sync.' };
    }
  }
  return { synced: true };
}

/** Local data and its queued remote write are committed in the same durable transaction. */
export async function changeOrderStatus(storeId: string, orderId: number, status: string): Promise<{ synced: boolean; error?: string }> {
  if (!status.trim()) throw new Error('Choose an order status.');
  return queue(storeId, 'order', orderId, 'update_order_status', { status }, async ({ run }) => {
    const changed = await run('UPDATE orders SET status = ?, sync_status = ?, date_modified = ? WHERE store_id = ? AND id = ?',
      [status, 'pending', Date.now(), storeId, orderId]);
    if (!changed) throw new Error('This order is no longer in the local cache. Refresh the store first.');
  });
}
export async function submitOrderNote(storeId: string, orderId: number, input: string): Promise<void> {
  const note = input.trim();
  if (!note) throw new Error('Enter a note before saving.');
  const tempId = -(Date.now() * 1000 + Math.floor(Math.random() * 1000));
  await queue(storeId, 'order', orderId, 'add_order_note', { note, tempId }, async ({ run, first }) => {
    if (!(await first('SELECT id FROM orders WHERE store_id = ? AND id = ?', [storeId, orderId]))) {
      throw new Error('This order is no longer in the local cache. Refresh the store first.');
    }
    await run(
      'INSERT INTO order_notes (store_id,order_id,id,author,content,date_created,is_local,sync_status) VALUES (?,?,?,?,?,?,?,?)',
      [storeId, orderId, tempId, 'You (local)', note, Date.now(), 1, 'pending'],
    );
  });
}
export async function changeProductStock(storeId: string, productId: number, quantity: number): Promise<void> {
  if (!Number.isInteger(quantity) || quantity < 0) throw new Error('Stock must be a whole number of zero or more.');
  await queue(storeId, 'product', productId, 'update_product_stock', { stock_quantity: quantity }, async ({ run }) => {
    const changed = await run(
      'UPDATE products SET stock_quantity = ?, stock_status = ?, manage_stock = 1, sync_status = ?, synced_at = ? WHERE store_id = ? AND id = ?',
      [quantity, quantity > 0 ? 'instock' : 'outofstock', 'pending', Date.now(), storeId, productId],
    );
    if (!changed) throw new Error('This product is no longer in the local cache. Refresh the store first.');
  });
}
export async function changeProductPrice(storeId: string, productId: number, price: string, salePrice = ''): Promise<void> {
  if (!price.trim() || !Number.isFinite(Number(price)) || Number(price) < 0) throw new Error('Enter a valid regular price.');
  if (salePrice !== '' && (!Number.isFinite(Number(salePrice)) || Number(salePrice) < 0 || Number(salePrice) > Number(price))) {
    throw new Error('Sale price must be between zero and the regular price.');
  }
  const currentPrice = salePrice !== '' && Number(salePrice) < Number(price) ? salePrice : price;
  await queue(storeId, 'product', productId, 'update_product_price', { price, sale_price: salePrice }, async ({ run }) => {
    const changed = await run(
      'UPDATE products SET price = ?, regular_price = ?, sale_price = ?, sync_status = ?, synced_at = ? WHERE store_id = ? AND id = ?',
      [currentPrice, price, salePrice, 'pending', Date.now(), storeId, productId],
    );
    if (!changed) throw new Error('This product is no longer in the local cache. Refresh the store first.');
  });
}
