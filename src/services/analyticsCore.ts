import type { AnalyticsPoint, AnalyticsSnapshot, Order } from '../types';

export type AnalyticsPeriod = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'last_month' | 'custom';
export type AnalyticsOrder = Pick<Order, 'dateCreated' | 'status' | 'total' | 'shippingTotal' | 'lineItems'>;

const DAY = 24 * 60 * 60 * 1000;

export function periodRange(period: AnalyticsPeriod, custom?: { from: number; to: number }): { from: number; to: number; points: number } {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  switch (period) {
    case 'today':
      return { from: startOfToday, to: now.getTime(), points: 1 };
    case 'yesterday':
      return { from: startOfToday - DAY, to: startOfToday - 1, points: 1 };
    case '7d':
      return { from: startOfToday - 6 * DAY, to: now.getTime(), points: 7 };
    case '30d':
      return { from: startOfToday - 29 * DAY, to: now.getTime(), points: 30 };
    case 'month':
      return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: now.getTime(), points: now.getDate() };
    case 'last_month': {
      const from = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
      const to = new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1;
      return { from, to, points: new Date(now.getFullYear(), now.getMonth(), 0).getDate() };
    }
    case 'custom': {
      const from = custom?.from ?? startOfToday - 6 * DAY;
      const to = custom?.to ?? now.getTime();
      return { from, to, points: Math.max(1, Math.min(366, Math.ceil((to - from + 1) / DAY))) };
    }
  }
}

function bucketLabel(ts: number, period: AnalyticsPeriod): string {
  const d = new Date(ts);
  if (period === 'today' || period === 'yesterday' || period === '7d' ) {
    return d.toLocaleDateString('en-US', { weekday: 'short' });
  }
  return d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
}

export function buildAnalyticsSnapshot(storeId: string, period: AnalyticsPeriod, input: AnalyticsOrder[], custom?: { from: number; to: number }): AnalyticsSnapshot {
  const range = periodRange(period, custom);
  const allOrders = input.filter((order) => order.dateCreated >= range.from && order.dateCreated <= range.to);
  const orders = allOrders.filter(
    (o) => o.status !== 'cancelled' && o.status !== 'failed' && o.status !== 'trash',
  );

  const totalSales = orders.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const netSales = orders.reduce((sum, o) => sum + Number(o.total || 0) - Number(o.shippingTotal || 0), 0);
  const totalOrders = orders.length;
  const productsSold = orders.reduce((sum, o) => sum + o.lineItems.reduce((s, li) => s + li.quantity, 0), 0);

  const dateKey = (timestamp: number) => {
    const date = new Date(timestamp);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
  };
  const buckets = new Map<string, AnalyticsPoint>();
  for (let i = 0; i < range.points; i++) {
    const ts = range.from + i * DAY;
    buckets.set(dateKey(ts), { label: bucketLabel(ts, period), value: 0 });
  }
  for (const order of orders) {
    const key = dateKey(order.dateCreated);
    const point = buckets.get(key);
    if (point) point.value += Number(order.total || 0);
    else buckets.set(key, { label: bucketLabel(order.dateCreated, period), value: Number(order.total || 0) });
  }
  const points = [...buckets.values()].slice(-Math.max(range.points, 7));

  const productMap = new Map<string, { name: string; quantity: number; revenue: number }>();
  for (const order of orders) {
    for (const item of order.lineItems) {
      const entry = productMap.get(item.name) || { name: item.name, quantity: 0, revenue: 0 };
      entry.quantity += item.quantity;
      entry.revenue += Number(item.total || 0);
      productMap.set(item.name, entry);
    }
  }
  const topProducts = [...productMap.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5);

  const snapshot: AnalyticsSnapshot = {
    storeId,
    period,
    totalSales,
    netSales,
    totalOrders,
    averageOrderValue: totalOrders ? totalSales / totalOrders : 0,
    productsSold,
    pendingOrders: allOrders.filter((o) => o.status === 'pending').length,
    completedOrders: allOrders.filter((o) => o.status === 'completed').length,
    cancelledOrders: allOrders.filter((o) => o.status === 'cancelled').length,
    points,
    topProducts,
    basedOnCache: true,
    computedAt: Date.now(),
  };
  return snapshot;
}

export function statusCounts(orders: Order[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of orders) out[o.status] = (out[o.status] || 0) + 1;
  return out;
}
