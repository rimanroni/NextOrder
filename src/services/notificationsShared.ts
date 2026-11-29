import type { NotificationRecord, Order } from '@/types';
import { addNotification } from '@/database/repositories';

export type NewOrderListener = (order: Order) => void;

const newOrderListeners = new Set<NewOrderListener>();

/** In-app top alert for a newly detected order (works on web and native). */
export function onNewOrderAlert(handler: NewOrderListener) {
  newOrderListeners.add(handler);
  return { remove: () => newOrderListeners.delete(handler) };
}

export function emitNewOrderAlert(order: Order) {
  for (const handler of newOrderListeners) handler(order);
}

export async function recordNotification(input: {
  title: string;
  body: string;
  storeId: string;
  orderId?: number;
  type: NotificationRecord['type'];
  record?: boolean;
}): Promise<void> {
  if (input.record === false) return;
  await addNotification({
    id: crypto.randomUUID(),
    storeId: input.storeId,
    title: input.title,
    body: input.body,
    type: input.type,
    orderId: input.orderId,
    read: false,
    createdAt: Date.now(),
  });
}
