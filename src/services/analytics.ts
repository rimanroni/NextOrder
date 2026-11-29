import { getOrderAnalyticsRows } from '@/database/repositories';
import { buildAnalyticsSnapshot, periodRange, type AnalyticsPeriod } from './analyticsCore';
import type { AnalyticsSnapshot } from '@/types';
export { periodRange, statusCounts } from './analyticsCore';
export type { AnalyticsPeriod } from './analyticsCore';

export async function computeAnalytics(
  storeId: string, period: AnalyticsPeriod, custom?: { from: number; to: number },
): Promise<AnalyticsSnapshot> {
  const range = periodRange(period, custom);
  const orders = await getOrderAnalyticsRows(storeId, range.from, range.to);
  // The source orders already persist offline. Rendering a chart must not rewrite
  // the complete SQLite snapshot or block the order list behind a storage write.
  return buildAnalyticsSnapshot(storeId, period, orders, custom);
}
