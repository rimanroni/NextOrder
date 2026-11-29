import test from 'node:test';
import assert from 'node:assert/strict';
import { createForegroundOrderPoller, ORDER_POLL_INTERVAL_MS, type ForegroundOrderState } from '../src/services/foregroundOrders';

function clock() {
  let id = 0;
  let now = 0;
  const pending = new Map<number, { at: number; callback: () => void }>();
  return {
    schedule(callback: () => void, delay: number) { pending.set(++id, { at: now + delay, callback }); return id; },
    cancel(handle: unknown) { pending.delete(handle as number); },
    advance(ms: number) {
      now += ms;
      for (const [key, timer] of [...pending]) {
        if (timer.at <= now) { pending.delete(key); timer.callback(); }
      }
    },
    get count() { return pending.size; },
  };
}
const active: ForegroundOrderState = { storeId: 'test-store-a', enabled: true, online: true, visible: true };
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('foreground order checks start immediately, repeat after 15 seconds, and stop when hidden', async () => {
  const timer = clock();
  const calls: string[] = [];
  const poller = createForegroundOrderPoller(async (storeId) => { calls.push(storeId); }, timer);
  poller.update(active);
  await settle();
  assert.deepEqual(calls, ['test-store-a']);
  timer.advance(ORDER_POLL_INTERVAL_MS - 1);
  await settle();
  assert.equal(calls.length, 1);
  timer.advance(1);
  await settle();
  assert.equal(calls.length, 2);
  poller.update({ ...active, visible: false });
  assert.equal(timer.count, 0);
  timer.advance(60_000);
  await settle();
  assert.equal(calls.length, 2);
  poller.update(active);
  await settle();
  assert.equal(calls.length, 3);
  poller.stop();
  assert.equal(timer.count, 0);
});

test('offline, disabled and disconnected states do not check; reconnect checks immediately', async () => {
  const timer = clock();
  let calls = 0;
  const poller = createForegroundOrderPoller(async () => { calls++; }, timer);
  for (const state of [{ ...active, online: false }, { ...active, enabled: false }, { ...active, storeId: null }]) {
    poller.update(state);
    await poller.checkNow();
  }
  assert.equal(calls, 0);
  poller.update(active);
  await settle();
  assert.equal(calls, 1);
  poller.update({ ...active, online: false });
  timer.advance(60_000);
  await settle();
  assert.equal(calls, 1);
  poller.update(active);
  await settle();
  assert.equal(calls, 2);
  poller.stop();
});

test('focus and timer triggers cannot overlap; switching stores waits for the current check', async () => {
  const timer = clock();
  const calls: string[] = [];
  let finish!: () => void;
  const poller = createForegroundOrderPoller((storeId) => {
    calls.push(storeId);
    return new Promise<void>((resolve) => { finish = resolve; });
  }, timer);
  poller.update(active);
  await settle();
  void poller.checkNow();
  void poller.checkNow();
  timer.advance(60_000);
  poller.update({ ...active, storeId: 'test-store-b' });
  await settle();
  assert.deepEqual(calls, ['test-store-a']);
  finish();
  await settle();
  assert.deepEqual(calls, ['test-store-a', 'test-store-b']);
  poller.stop();
  finish();
  await settle();
  assert.equal(timer.count, 0);
});

test('hiding during an in-flight check prevents a trailing timer; errors do not disable later checks', async () => {
  const timer = clock();
  let finish!: () => void;
  let calls = 0;
  const poller = createForegroundOrderPoller(() => {
    calls++;
    if (calls === 1) return new Promise<void>((resolve) => { finish = resolve; });
    return Promise.reject(new Error('Synthetic connection failure'));
  }, timer);
  poller.update(active);
  await settle();
  poller.update({ ...active, visible: false });
  finish();
  await settle();
  assert.equal(timer.count, 0);
  poller.update(active);
  await settle();
  assert.equal(calls, 2);
  assert.equal(timer.count, 1);
  timer.advance(30_000);
  await settle();
  assert.equal(calls, 3);
  poller.stop();
});

test('a queued check is cancelled before it starts when the app becomes hidden', async () => {
  const timer = clock();
  let calls = 0;
  const poller = createForegroundOrderPoller(async () => { calls++; }, timer);
  poller.update(active);
  poller.update({ ...active, visible: false });
  await settle();
  assert.equal(calls, 0);
  assert.equal(timer.count, 0);
  poller.stop();
});

test('failed checks back off to 30 then 60 seconds, and a success restores 15 seconds', async () => {
  const timer = clock();
  let calls = 0;
  const poller = createForegroundOrderPoller(async () => ++calls >= 3, timer);
  poller.update(active);
  await settle();
  timer.advance(29_999);
  await settle();
  assert.equal(calls, 1);
  timer.advance(1);
  await settle();
  assert.equal(calls, 2);
  timer.advance(59_999);
  await settle();
  assert.equal(calls, 2);
  timer.advance(1);
  await settle();
  assert.equal(calls, 3);
  timer.advance(ORDER_POLL_INTERVAL_MS);
  await settle();
  assert.equal(calls, 4);
  poller.stop();
});
