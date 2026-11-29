import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { AnalyticsSnapshot, Order, Product } from '@/types';
import { queryOrders, queryProducts } from '@/database/repositories';
import { computeAnalytics, type AnalyticsPeriod } from '@/services/analytics';
import { useApp } from '@/context/AppContext';
import { readQueryWindow, type CachedPage } from './queryWindow';

interface WindowState<T> extends CachedPage<T> { key: string; revision: string; error: string | null }

function useCachedWindow<T>(
  key: string, revision: string, limit: number, enabled: boolean,
  query: (offset: number, limit: number) => Promise<CachedPage<T>>,
) {
  const [state, setState] = useState<WindowState<T>>({ key: '', revision: '', items: [], total: 0, error: null });
  const stateRef = useRef(state);
  const queryRef = useRef(query);
  queryRef.current = query;
  const sequence = useRef(0);
  const identity = useRef(key);
  identity.current = key;
  const load = useCallback(async (append: boolean) => {
    const request = ++sequence.current;
    if (!enabled) return;
    const previous = stateRef.current;
    const seed = append && previous.key === key && previous.revision === revision && previous.items.length < limit
      ? previous : undefined;
    try {
      const page = await readQueryWindow(queryRef.current, limit, seed, () => request !== sequence.current || identity.current !== key);
      if (request !== sequence.current || identity.current !== key) return;
      const next = { ...page, key, revision, error: null };
      stateRef.current = next;
      setState(next);
    } catch (error) {
      if (request !== sequence.current || identity.current !== key) return;
      const next = {
        key, revision, items: previous.key === key ? previous.items : [], total: previous.key === key ? previous.total : 0,
        error: error instanceof Error ? error.message : 'Could not read saved store data. Please try again.',
      };
      stateRef.current = next;
      setState(next);
    }
  }, [key, revision, limit, enabled]);
  // One effect handles route focus, filters, resource changes and pagination.
  useFocusEffect(useCallback(() => {
    void load(true);
    return () => { sequence.current++; };
  }, [load]));
  const reload = useCallback(() => load(false), [load]);
  const current = state.key === key;
  return { items: current ? state.items : [], total: current ? state.total : 0, loading: enabled && !current, error: current ? state.error : null, reload };
}

export function useOrders(options: { status?: string; search?: string; limit?: number } = {}) {
  const { activeStore, ordersRevision } = useApp();
  const { status, search, limit = 25 } = options;
  const storeId = activeStore?.id ?? '';
  const result = useCachedWindow<Order>(
    JSON.stringify([storeId, status ?? 'all', search ?? '']), `${ordersRevision}:${!!activeStore?.lastSyncOrders}`, limit, !!storeId,
    (offset, pageSize) => queryOrders(storeId, { status, search, limit: pageSize, offset }),
  );
  return { ...result, orders: result.items };
}

export function useProducts(options: { search?: string; stock?: 'all' | 'instock' | 'low' | 'outofstock'; limit?: number } = {}) {
  const { activeStore } = useApp();
  const { search, stock, limit = 60 } = options;
  const storeId = activeStore?.id ?? '';
  const result = useCachedWindow<Product>(
    JSON.stringify([storeId, stock ?? 'all', search ?? '']), String(activeStore?.lastSyncProducts ?? 0), limit, !!storeId,
    (offset, pageSize) => queryProducts(storeId, { search, stock, limit: pageSize, offset }),
  );
  return { ...result, products: result.items };
}

export function useAnalytics(period: AnalyticsPeriod) {
  const { activeStore, ordersRevision } = useApp();
  const storeId = activeStore?.id;
  const ordersSynced = !!activeStore?.lastSyncOrders;
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot | null>(null);
  const sequence = useRef(0);
  const identity = useRef(storeId);
  identity.current = storeId;

  const reload = useCallback(async () => {
    const request = ++sequence.current;
    if (!storeId) { setSnapshot(null); return; }
    const result = await computeAnalytics(storeId, period);
    if (sequence.current === request && identity.current === storeId) setSnapshot(result);
  }, [storeId, period, ordersRevision, ordersSynced]);

  useFocusEffect(useCallback(() => {
    void reload().catch(() => undefined);
    return () => { sequence.current++; };
  }, [reload]));

  const current = snapshot?.storeId === storeId && snapshot?.period === period ? snapshot : null;
  return { snapshot: current, loading: !!storeId && !current, reload };
}
