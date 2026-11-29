export const ORDER_POLL_INTERVAL_MS = 15_000;

export interface ForegroundOrderState {
  storeId: string | null;
  enabled: boolean;
  online: boolean;
  visible: boolean;
}

interface Clock {
  schedule: (callback: () => void, delay: number) => unknown;
  cancel: (handle: unknown) => void;
}

const browserClock: Clock = {
  schedule: (callback, delay) => setTimeout(callback, delay),
  cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** One active store, one request at a time, and no timer while hidden or offline. */
export function createForegroundOrderPoller(
  checkOrders: (storeId: string) => Promise<unknown>,
  clock: Clock = browserClock,
) {
  let state: ForegroundOrderState = { storeId: null, enabled: false, online: false, visible: false };
  let timer: unknown = null;
  let inFlight: Promise<void> | null = null;
  let disposed = false;
  const failures = new Map<string, number>();
  const eligible = () => !disposed && !!state.storeId && state.enabled && state.online && state.visible;
  const clearTimer = () => {
    if (timer !== null) clock.cancel(timer);
    timer = null;
  };

  const checkNow = (): Promise<void> => {
    if (!eligible()) return Promise.resolve();
    if (inFlight) return inFlight;
    clearTimer();
    const storeId = state.storeId!;
    const request = Promise.resolve().then(async () => {
      if (!eligible() || state.storeId !== storeId) return;
      try {
        const success = await checkOrders(storeId);
        failures.set(storeId, success === false ? (failures.get(storeId) ?? 0) + 1 : 0);
      } catch {
        failures.set(storeId, (failures.get(storeId) ?? 0) + 1);
      }
    });
    inFlight = request.finally(() => {
      inFlight = null;
      if (!eligible()) return;
      if (state.storeId !== storeId) {
        void checkNow();
      } else {
        timer = clock.schedule(() => {
          timer = null;
          void checkNow();
        }, Math.min(60_000, ORDER_POLL_INTERVAL_MS * 2 ** Math.min(failures.get(storeId) ?? 0, 2)));
      }
    });
    return inFlight;
  };

  return {
    update(next: ForegroundOrderState) {
      if (disposed) return;
      const wasEligible = eligible();
      const previousStore = state.storeId;
      state = next;
      if (!eligible()) clearTimer();
      else if (!wasEligible || previousStore !== next.storeId) void checkNow();
    },
    checkNow,
    stop() { disposed = true; clearTimer(); },
  };
}
