import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import type { Order, Store } from '@/types';
import {
  getStores, getActiveStore, getStore, saveStore, setActiveStore, clearActiveStore, deleteStoreData,
  updateStoreField, countPendingOps, getSetting, setSetting,
} from '@/database/repositories';
import { deleteCredentials, hasCredentials } from '@/services/credentials';
import { isOnline } from '@/services/network';
import { connectAndStartSync, type ConnectionOptions } from '@/services/connection';
import { getLastSyncResult, getFullSyncProgress, getOrdersRevision, onOrdersChanged, onSyncProgress, syncOrders, syncStore, type SyncProgress, type SyncResult } from '@/services/sync';
import { createForegroundOrderPoller } from '@/services/foregroundOrders';
import { configureNotifications, onNewOrderAlert, registerPushToken } from '@/services/notifications';
import { unregisterBridgeDevice } from '@/services/bridge';
import { DatabaseBusyError } from '@/database';

export interface AppSettings {
  language: 'en' | 'bn';
  instantPush: boolean;
  backgroundSync: boolean;
  chartPeriod: 'daily' | 'weekly' | 'monthly';
  haptics: boolean;
}
const DEFAULT_SETTINGS: AppSettings = {
  language: 'en', instantPush: false, backgroundSync: true, chartPeriod: 'weekly', haptics: true,
};
function describeFatalError(error: unknown): string {
  if (error instanceof DatabaseBusyError) return error.message;
  return error instanceof Error ? error.message : 'NextOrder could not open local storage. Restart the app or try again.';
}
function sameRecord<T extends object>(left: T | null, right: T | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  const keys = Object.keys(left) as (keyof T)[];
  return keys.length === Object.keys(right).length && keys.every((key) => Object.is(left[key], right[key]));
}
interface AppContextValue {
  ready: boolean;
  fatalError: string | null;
  stores: Store[];
  activeStore: Store | null;
  online: boolean;
  syncing: boolean;
  syncProgress: SyncProgress | null;
  ordersRevision: number;
  ordersRefreshing: boolean;
  autoOrdersActive: boolean;
  lastResult: SyncResult | null;
  pendingCount: number;
  newOrderAlert: Order | null;
  dismissNewOrderAlert: () => void;
  settings: AppSettings;
  connectStore: (siteUrl: string, username: string, password: string, options?: ConnectionOptions) => Promise<Store>;
  switchStore: (id: string) => Promise<void>;
  refresh: (notify?: boolean) => Promise<SyncResult | null>;
  refreshOrders: (notify?: boolean, forceFresh?: boolean) => Promise<SyncResult | null>;
  disconnectStore: (id: string, removeData: boolean) => Promise<void>;
  updateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
  setPushEnabled: (enabled: boolean) => Promise<void>;
  reload: () => Promise<void>;
  refreshPendingCount: () => Promise<void>;
}
const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [activeStore, setActiveStoreState] = useState<Store | null>(null);
  const [online, setOnline] = useState(true);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const syncing = syncProgress !== null;
  const [ordersRevision, setOrdersRevision] = useState(0);
  const [ordersRefreshing, setOrdersRefreshing] = useState(false);
  const [appVisible, setAppVisible] = useState(() => document.visibilityState !== 'hidden');
  const [lastResult, setLastResult] = useState<SyncResult | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [newOrderAlert, setNewOrderAlert] = useState<Order | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  const reloadSequence = useRef(0);
  const activeStoreRef = useRef<Store | null>(null);
  const lastResultRef = useRef<SyncResult | null>(null);
  const fullProgressRef = useRef<SyncProgress | null>(null);
  const manualOrdersSequence = useRef(0);
  const pollerRef = useRef<ReturnType<typeof createForegroundOrderPoller> | null>(null);
  const visibleRef = useRef(appVisible);
  const initialRecovery = useRef({ storeId: '', attempted: false });
  const autoOrdersActive = ready && !!activeStore && settings.backgroundSync && online && appVisible;
  const dismissNewOrderAlert = useCallback(() => setNewOrderAlert(null), []);

  const applyActiveStore = useCallback((store: Store | null) => {
    if (activeStoreRef.current?.id !== store?.id) {
      manualOrdersSequence.current++;
      setOrdersRefreshing(false);
      setOrdersRevision(store ? getOrdersRevision(store.id) : 0);
    }
    activeStoreRef.current = store;
    setActiveStoreState((current) => sameRecord(current, store) ? current : store);
  }, []);

  const applyResult = useCallback((result: SyncResult | null) => {
    lastResultRef.current = result;
    setLastResult((current) => sameRecord(current, result) ? current : result);
  }, []);

  useEffect(() => {
    const subscription = onNewOrderAlert((order) => setNewOrderAlert(order));
    return () => { subscription.remove(); };
  }, []);

  const reload = useCallback(async () => {
    const sequence = ++reloadSequence.current;
    setFatalError(null);
    try {
      const [storeList, active, connected, loadedSettings] = await Promise.all([
        getStores(), getActiveStore(), isOnline(), getSetting<Partial<AppSettings>>('settings', DEFAULT_SETTINGS),
      ]);
      const [pending, result] = active ? await Promise.all([
        countPendingOps(active.id), getLastSyncResult(active.id),
      ]) : [0, null];
      if (sequence !== reloadSequence.current) return;
      const nextSettings = { ...DEFAULT_SETTINGS, ...loadedSettings };
      settingsRef.current = nextSettings;
      setStores((current) => current.length === storeList.length && current.every((store, index) => sameRecord(store, storeList[index])) ? current : storeList);
      applyActiveStore(active);
      const progress = active ? getFullSyncProgress(active.id) : null;
      fullProgressRef.current = progress;
      setSyncProgress((current) => sameRecord(current, progress) ? current : progress);
      setOrdersRevision(active ? getOrdersRevision(active.id) : 0);
      setOnline(connected);
      setSettings((current) => sameRecord(current, nextSettings) ? current : nextSettings);
      setPendingCount(pending);
      applyResult(result);
      setReady(true);
    } catch (error) {
      if (sequence !== reloadSequence.current) return;
      setReady(false);
      setFatalError(describeFatalError(error));
    }
  }, [applyActiveStore, applyResult]);

  const refreshPendingCount = useCallback(async () => {
    const store = await getActiveStore();
    const pending = store ? await countPendingOps(store.id) : 0;
    if (activeStoreRef.current?.id === store?.id) setPendingCount(pending);
  }, []);

  const refresh = useCallback(async (notify = true): Promise<SyncResult | null> => {
    const store = activeStoreRef.current;
    return store ? syncStore(store.id, { notify }) : null;
  }, []);

  const applyOrdersResult = useCallback(async (storeId: string, result: SyncResult, explicit = false) => {
    if (activeStoreRef.current?.id !== storeId) return;
    const changed = (result.changedOrders ?? 0) > 0 || result.appliedOps > 0;
    // Successful no-change checks leave the main context and cached screens alone.
    if (!explicit && !changed && result.ok && lastResultRef.current?.ok !== false) return;
    const [savedResult, store, pending] = await Promise.all([
      getLastSyncResult(storeId),
      explicit || changed ? getStore(storeId) : Promise.resolve(null),
      explicit || result.appliedOps || result.failedOps ? countPendingOps(storeId) : Promise.resolve(null),
    ]);
    if (activeStoreRef.current?.id !== storeId) return;
    const next = savedResult ?? result;
    const prior = lastResultRef.current;
    if (explicit || changed || prior?.ok !== next.ok || (!next.ok && prior?.message !== next.message)) applyResult(next);
    if (store) applyActiveStore(store);
    if (pending !== null) setPendingCount(pending);
  }, [applyActiveStore, applyResult]);

  const refreshOrders = useCallback(async (notify = true, forceFresh = true): Promise<SyncResult | null> => {
    const store = activeStoreRef.current;
    if (!store) return null;
    const sequence = ++manualOrdersSequence.current;
    setOrdersRefreshing(true);
    try {
      const result = await syncOrders(store.id, { notify, forceFresh });
      await applyOrdersResult(store.id, result, true);
      return result;
    } finally {
      if (sequence === manualOrdersSequence.current) setOrdersRefreshing(false);
    }
  }, [applyOrdersResult]);

  useEffect(() => {
    void reload().then(() => configureNotifications()).catch(() => undefined);
  }, [reload]);

  useEffect(() => {
    const progressSubscription = onSyncProgress((storeId) => {
      if (activeStoreRef.current?.id !== storeId) return;
      const progress = getFullSyncProgress(storeId);
      const prior = fullProgressRef.current;
      fullProgressRef.current = progress;
      setSyncProgress((current) => sameRecord(current, progress) ? current : progress);
      // Catalog page progress must not re-query orders or rebuild the store on each page.
      if (progress?.resource !== prior?.resource) {
        void getStore(storeId).then((store) => {
          if (store && activeStoreRef.current?.id === storeId) applyActiveStore(store);
        }).catch(() => undefined);
      }
    });
    const ordersSubscription = onOrdersChanged((storeId, revision) => {
      if (activeStoreRef.current?.id === storeId) setOrdersRevision(revision);
    });
    const completed = (event: Event) => {
      const detail = (event as CustomEvent<{ storeId: string; result: SyncResult; scope?: 'orders' | 'full'; changedOrders?: number }>).detail;
      if (activeStoreRef.current?.id !== detail.storeId) return;
      if ((detail.scope ?? detail.result.scope) === 'orders') void applyOrdersResult(detail.storeId, { ...detail.result, changedOrders: detail.changedOrders ?? detail.result.changedOrders }).catch(() => undefined);
      else void reload().catch(() => undefined);
    };
    window.addEventListener('nextorder:sync-complete', completed);
    return () => {
      progressSubscription.remove();
      ordersSubscription.remove();
      window.removeEventListener('nextorder:sync-complete', completed);
    };
  }, [reload, applyActiveStore, applyOrdersResult]);

  useEffect(() => {
    const poller = createForegroundOrderPoller(async (storeId) => {
      if (activeStoreRef.current?.id !== storeId || !visibleRef.current || document.visibilityState === 'hidden' || !settingsRef.current.backgroundSync) return;
      const result = await syncOrders(storeId, { notify: true });
      return result.ok;
    });
    pollerRef.current = poller;
    return () => { poller.stop(); pollerRef.current = null; };
  }, []);

  useEffect(() => {
    visibleRef.current = appVisible;
    pollerRef.current?.update({ storeId: activeStore?.id ?? null, enabled: ready && settings.backgroundSync, online, visible: appVisible });
  }, [activeStore?.id, ready, settings.backgroundSync, online, appVisible]);

  const initialDownloadIncomplete = !!activeStore && (!activeStore.lastSyncOrders || !activeStore.lastSyncProducts || !activeStore.lastSyncCustomers);
  useEffect(() => {
    const storeId = activeStore?.id ?? '';
    if (initialRecovery.current.storeId !== storeId) initialRecovery.current = { storeId, attempted: false };
    if (!initialDownloadIncomplete) { initialRecovery.current.attempted = false; return; }
    if (!ready || !online || !appVisible || initialRecovery.current.attempted) return;
    initialRecovery.current.attempted = true;
    // Resume an interrupted initial download once; ordinary checks remain orders-only.
    void syncStore(storeId, { notify: false }).catch(() => undefined);
  }, [activeStore?.id, initialDownloadIncomplete, ready, online, appVisible]);

  useEffect(() => {
    let nativeActive = true;
    let alive = true;
    const resume = async () => {
      const visible = nativeActive && document.visibilityState !== 'hidden';
      visibleRef.current = visible;
      setAppVisible(visible);
      const connected = await isOnline();
      if (!alive) return;
      setOnline(connected);
      if (visible && connected) await pollerRef.current?.checkNow();
    };
    const handleOnline = () => { void resume().catch(() => undefined); };
    const handleOffline = () => setOnline(false);
    const handleVisibility = () => {
      visibleRef.current = nativeActive && document.visibilityState !== 'hidden';
      setAppVisible(visibleRef.current);
      if (document.visibilityState === 'visible') handleOnline();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    const nativeHandles = Capacitor.isNativePlatform() ? [
      NativeApp.addListener('appStateChange', ({ isActive }) => { nativeActive = isActive; visibleRef.current = isActive && document.visibilityState !== 'hidden'; setAppVisible(visibleRef.current); if (isActive) handleOnline(); }),
      Network.addListener('networkStatusChange', ({ connected }) => {
        setOnline(connected);
        if (connected) handleOnline();
      }),
    ] : [];
    return () => {
      alive = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      for (const handle of nativeHandles) void handle.then((listener) => listener.remove());
    };
  }, []);

  const connectStore = useCallback(async (siteUrl: string, username: string, password: string, options?: ConnectionOptions): Promise<Store> => {
    const { store, initialSync } = await connectAndStartSync(siteUrl, username, password, options);
    applyResult(null);
    setNewOrderAlert(null);
    await reload();
    // Login is complete. Keep downloading in the app, with visible progress and a saved result.
    void initialSync.then(() => reload()).catch(() => undefined);
    return store;
  }, [reload, applyResult]);

  const switchStore = useCallback(async (id: string) => {
    if (!(await hasCredentials(id))) throw new Error('Reconnect this store to restore its saved credentials.');
    applyResult(null);
    setNewOrderAlert(null);
    await setActiveStore(id);
    await reload();
  }, [reload, applyResult]);

  const disconnectStore = useCallback(async (id: string, removeData: boolean) => {
    const result = await unregisterBridgeDevice(id);
    if (!result.ok) throw new Error(result.message);
    await deleteCredentials(id);
    if (removeData) await deleteStoreData(id);
    else {
      const store = await getStore(id);
      if (store) await saveStore({ ...store, isActive: false, pushEnabled: false });
    }
    const current = await getActiveStore();
    if (!current || current.id === id) {
      const remaining = (await getStores()).filter((store) => store.id !== id);
      let fallback: Store | undefined;
      for (const candidate of remaining) {
        if (await hasCredentials(candidate.id)) { fallback = candidate; break; }
      }
      if (fallback) await setActiveStore(fallback.id);
      else await clearActiveStore();
    }
    setNewOrderAlert(null);
    await reload();
  }, [reload]);

  const updateSetting = useCallback(async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    const next = { ...settingsRef.current, [key]: value };
    await setSetting('settings', next);
    settingsRef.current = next;
    setSettings(next);
  }, []);

  const setPushEnabled = useCallback(async (enabled: boolean) => {
    const store = await getActiveStore();
    if (!store) return;
    if (!enabled) {
      const result = await unregisterBridgeDevice(store.id);
      if (!result.ok) throw new Error(result.message);
    }
    await updateStoreField(store.id, 'push_enabled', enabled ? 1 : 0);
    if (enabled) await registerPushToken();
    await reload();
  }, [reload]);

  const value = useMemo<AppContextValue>(() => ({
    ready, fatalError, stores, activeStore, online, syncing, syncProgress, ordersRevision, ordersRefreshing, autoOrdersActive, lastResult, pendingCount,
    newOrderAlert, dismissNewOrderAlert, settings, connectStore, switchStore, refresh, refreshOrders,
    disconnectStore, updateSetting, setPushEnabled, reload, refreshPendingCount,
  }), [
    ready, fatalError, stores, activeStore, online, syncing, syncProgress, ordersRevision, ordersRefreshing, autoOrdersActive, lastResult, pendingCount,
    newOrderAlert, dismissNewOrderAlert, settings, connectStore, switchStore, refresh, refreshOrders,
    disconnectStore, updateSetting, setPushEnabled, reload, refreshPendingCount,
  ]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
