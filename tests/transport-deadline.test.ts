import test from 'node:test';
import assert from 'node:assert/strict';
import { Capacitor } from '@capacitor/core';
import { apiFetch, bridgeFetch } from '../src/services/transport';

const target = 'https://store.example.org/wp-json/wc/v3/orders';

test('order download times out when headers arrive but the response body never finishes', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  let reachedHeaders = false;
  t.mock.method(globalThis, 'fetch', async () => {
    reachedHeaders = true;
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('[')); } }));
  });
  await assert.rejects(apiFetch(target, {}, 20), (error: Error) => error.name === 'AbortError');
  assert.equal(reachedHeaders, true);
});

test('response buffering preserves API errors, pagination and the server clock', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  t.mock.method(globalThis, 'fetch', async () => new Response('{"code":"denied"}', {
    status: 403, headers: { 'Content-Type': 'application/json', 'X-WP-TotalPages': '4', Date: 'Sat, 28 Nov 2026 18:00:00 GMT' },
  }));
  const response = await apiFetch(target);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('x-wp-totalpages'), '4');
  assert.equal(response.headers.get('date'), 'Sat, 28 Nov 2026 18:00:00 GMT');
  assert.deepEqual(await response.json(), { code: 'denied' });
});

test('an already cancelled download never starts a network request', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response('[]'); });
  const controller = new AbortController();
  const reason = new Error('Cancelled by user');
  controller.abort(reason);
  await assert.rejects(apiFetch(target, { signal: controller.signal }), error => error === reason);
  assert.equal(calls, 0);
});

test('native orders time out even when the platform HTTP request ignores cancellation', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => true);
  // CapacitorHttp takes its web implementation in Node, while apiFetch follows the native branch.
  t.mock.method(globalThis, 'fetch', () => new Promise(() => undefined));
  await assert.rejects(apiFetch(target, {}, 20), (error: Error) => error.name === 'AbortError');
});

test('bridge reads also stop if their response body stalls', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => false);
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({ start() {} })));
  await assert.rejects(bridgeFetch('https://bridge.example.org/events', {}, 20), (error: Error) => error.name === 'AbortError');
});
