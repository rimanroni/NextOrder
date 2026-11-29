import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSameOriginRequest, isPublicAddress, MAX_BODY_BYTES, MAX_ENVELOPE_BYTES,
  ProxyError, proxyResponseHeaders, readBoundedBody, validateProxyEnvelope,
  type ProxyEnvelope,
} from '../server/proxy-policy.js';
import { createPinnedLookup, createWooProxyHandler, resolvePublicStore } from '../server/woo-proxy.js';
import { handleWorkerWooProxy } from '../server/worker-proxy.js';

const credentials = 'Basic ' + Buffer.from('test-user:application-password').toString('base64');
const api = 'https://store.example.org/wordpress/wp-json/wc/v3/';
function envelope(overrides: Partial<ProxyEnvelope> = {}): ProxyEnvelope {
  return { url: api + 'orders?per_page=50&page=1', method: 'GET', headers: { Authorization: credentials }, ...overrides };
}
function request(body: unknown = envelope(), headers: Record<string, string> = {}): Request {
  return new Request('https://nextorder.example.org/api/woo', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://nextorder.example.org', ...headers },
    body: JSON.stringify(body),
  });
}
function rejectsEnvelope(body: unknown, code?: string) {
  assert.throws(() => validateProxyEnvelope(body), error => error instanceof ProxyError && (!code || error.code === code));
}

test('rejects loopback, private, metadata, reserved and IPv4 transition addresses', () => {
  const blocked = [
    '0.0.0.0', '10.8.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '100.100.100.200', '100.64.0.1', '192.0.0.1', '192.0.2.1',
    '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:7f00:1', '::ffff:8.8.8.8', 'fc00::1', 'fe80::1', 'ff02::1',
    '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '2001:0:4136:e378::1', '3fff::1',
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address), false, address);
  for (const address of ['1.1.1.1', '8.8.8.8', '172.32.1.1', '2001:4860:4860::8888', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('normalizes unusual IPv4 spelling before rejecting SSRF targets', () => {
  for (const host of ['127.1', '2130706433', '0x7f000001', '0177.0.0.1', '%31%32%37.0.0.1', '[::1]', '[::ffff:7f00:1]', 'metadata.google.internal', 'localhost', 'internal.lan']) {
    rejectsEnvelope(envelope({ url: `https://${host}/wp-json/wc/v3/orders` }), 'unsafe_host');
  }
});

test('requires HTTPS with normal port and forbids URL credentials and fragments', () => {
  for (const url of [
    'http://store.example.org/wp-json', 'https://store.example.org:8443/wp-json',
    'https://user:secret@store.example.org/wp-json', 'https://store.example.org/wp-json#section',
    'https://store.example.org\\@127.0.0.1/wp-json',
  ]) rejectsEnvelope(envelope({ url }), 'invalid_url');
});

test('supports subdirectory WordPress and case-insensitive credential headers', () => {
  const validated = validateProxyEnvelope(envelope({ headers: { aUtHoRiZaTiOn: credentials, 'content-type': 'application/json' } }));
  assert.equal(validated.url.pathname, '/wordpress/wp-json/wc/v3/orders');
  assert.equal(validated.headers.Authorization, credentials);
  assert.equal(validated.method, 'GET');
  const discovery = validateProxyEnvelope({ url: 'https://store.example.org/wordpress/wp-json/', headers: { Authorization: credentials } });
  assert.equal(discovery.headers.Authorization, undefined, 'discovery never forwards credentials');
  assert.equal(validateProxyEnvelope(envelope({ url: 'https://store.example.org/wordpress/wp-json/wp/v2/users/me' })).method, 'GET');
});

test('strict path and method allowlist blocks traversal and unrelated WordPress operations', () => {
  for (const path of [
    'orders/1/../../wp/v2/users', 'orders/%2e%2e/wp/v2/users', 'orders%2f1', 'orders%252f1',
    'orders//1', 'orders/0', 'orders/batch', '../wp/v2/users', 'plugins', 'settings',
  ]) rejectsEnvelope(envelope({ url: api + path }), 'path_not_allowed');
  rejectsEnvelope(envelope({ method: 'DELETE', url: api + 'orders/12' }), 'path_not_allowed');
  rejectsEnvelope(envelope({ method: 'POST', url: api + 'products', body: '{}' }), 'path_not_allowed');
  assert.equal(validateProxyEnvelope(envelope({ method: 'PUT', url: api + 'orders/12', body: '{"status":"completed"}' })).headers['Content-Type'], 'application/json');
  assert.equal(validateProxyEnvelope(envelope({ method: 'POST', url: api + 'orders/12/notes', body: '{"note":"Packed"}' })).method, 'POST');
  assert.equal(validateProxyEnvelope(envelope({ url: api + 'products/categories' })).method, 'GET');
});

test('blocks WordPress route/method overrides, credential query strings and ambiguous repeated parameters', () => {
  for (const query of [
    'rest_route=/wp/v2/users', '_method=DELETE', '_jsonp=callback', 'consumer_key=secret',
    'consumer_secret=secret', 'per_page=10&per_page=100', 'status[]=pending',
  ]) rejectsEnvelope(envelope({ url: api + 'orders?' + query }), 'query_not_allowed');
  for (const perPage of ['0', '101', '20.2', '-1']) rejectsEnvelope(envelope({ url: api + 'orders?per_page=' + perPage }), 'invalid_page_size');
  rejectsEnvelope(envelope({ method: 'PUT', url: api + 'orders/12', body: '{"_method":"DELETE"}' }), 'invalid_body');
});

test('allows the real sync GMT filters and read-only product variation route', () => {
  for (const collection of ['orders', 'products']) {
    for (const gmt of ['true', 'false']) {
      const query = new URLSearchParams({
        page: '1', per_page: '50', orderby: 'modified', order: 'asc', dates_are_gmt: gmt,
        modified_after: '2026-11-27T00:00:00.000Z', modified_before: '2026-11-28T00:00:00.000Z',
      });
      const target = validateProxyEnvelope(envelope({ url: api + collection + '?' + query }));
      assert.equal(target.url.searchParams.get('dates_are_gmt'), gmt);
    }
  }
  for (const value of ['', '1', 'yes', 'false,true']) {
    rejectsEnvelope(envelope({ url: api + 'orders?dates_are_gmt=' + value }), 'invalid_date_mode');
  }
  const variations = api + 'products/15/variations?per_page=100&page=1';
  assert.equal(validateProxyEnvelope(envelope({ url: variations })).method, 'GET');
  rejectsEnvelope(envelope({ url: variations, method: 'POST', body: '{}' }), 'path_not_allowed');
  rejectsEnvelope(envelope({ url: api + 'products/0/variations' }), 'path_not_allowed');
  rejectsEnvelope(envelope({ url: api + 'products/15/variations/batch' }), 'path_not_allowed');
});

test('requires credentials except discovery and prevents header smuggling', () => {
  rejectsEnvelope(envelope({ headers: {} }), 'credentials_required');
  rejectsEnvelope(envelope({ headers: { Authorization: 'Basic data\r\nHost: localhost' } }), 'invalid_headers');
  rejectsEnvelope(envelope({ headers: { Authorization: credentials, authorization: credentials } }), 'invalid_headers');
  rejectsEnvelope(envelope({ headers: { Authorization: credentials, Host: 'localhost' } }), 'invalid_headers');
  rejectsEnvelope(envelope({ headers: { Authorization: credentials, 'X-HTTP-Method-Override': 'DELETE' } }), 'invalid_headers');
  rejectsEnvelope(envelope({ body: '{}' }), 'invalid_body');
  rejectsEnvelope(envelope({ method: 'PUT', url: api + 'orders/12', body: JSON.stringify({ note: 'x'.repeat(MAX_BODY_BYTES) }) }), 'invalid_body');
});

test('optional exact host allowlist does not accept attacker suffixes or wildcard configuration', () => {
  const environment = { ALLOWED_STORE_HOSTS: 'STORE.EXAMPLE.ORG,shop.example.org' };
  assert.equal(validateProxyEnvelope(envelope(), environment).hostname, 'store.example.org');
  assert.throws(() => validateProxyEnvelope(envelope({ url: 'https://store.example.org.attacker.org/wp-json' }), environment), /not enabled/);
  assert.throws(() => validateProxyEnvelope(envelope(), { ALLOWED_STORE_HOSTS: '*.example.org' }), /not configured correctly/);
});

test('browser boundary requires JSON and exact same-origin requests', () => {
  assert.doesNotThrow(() => assertSameOriginRequest(request()));
  assert.throws(() => assertSameOriginRequest(request(undefined, { Origin: 'https://attacker.example.org' })), /own website/);
  assert.throws(() => assertSameOriginRequest(request(undefined, { 'Sec-Fetch-Site': 'same-site' })), /Cross-site/);
  assert.throws(() => assertSameOriginRequest(request(undefined, { 'Content-Type': 'text/plain' })), /application\/json/);
  assert.throws(() => assertSameOriginRequest(new Request('https://nextorder.example.org/api/woo')), /Use POST/);
});

test('DNS verification rejects mixed public/private answers and never connects to unverified targets', async () => {
  await assert.rejects(resolvePublicStore('store.example.org', async () => [
    { address: '1.1.1.1', family: 4 }, { address: '127.0.0.1', family: 4 },
  ]), /exclusively to public/);
  await assert.rejects(resolvePublicStore('store.example.org', async () => []), /exclusively to public/);
  let transportCalls = 0;
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '169.254.169.254', family: 4 }],
    request: async () => { transportCalls++; return new Response('unexpected'); },
  });
  const result = await proxy(request());
  assert.equal(result.status, 403);
  assert.equal(transportCalls, 0);
  assert.equal((await result.json()).code, 'unsafe_address');
});

test('pinned lookup returns the verified address instead of performing a second DNS resolution', async () => {
  const selected = await resolvePublicStore('store.example.org', async () => [{ address: '8.8.8.8', family: 4 }]);
  const lookup = createPinnedLookup(selected);
  const lookedUp = await new Promise<{ address: unknown; family: unknown }>((resolve, reject) => {
    lookup('store.example.org', { family: 4 }, (error, address, family) => error ? reject(error) : resolve({ address, family }));
  });
  assert.deepEqual(lookedUp, { address: '8.8.8.8', family: 4 });
});

test('proxy preserves the store HTTP status, raw body, pagination and server clock without caching live orders', async () => {
  let observedAuthorization = '';
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '8.8.8.8', family: 4 }],
    request: async (target, address) => {
      observedAuthorization = target.headers.Authorization;
      assert.equal(address.address, '8.8.8.8');
      assert.equal(target.url.pathname, '/wordpress/wp-json/wc/v3/orders');
      assert.equal(target.headers['Cache-Control'], 'no-cache');
      assert.equal(target.headers.Pragma, 'no-cache');
      return new Response('{"code":"woocommerce_rest_cannot_view","message":"Denied"}', {
        status: 401, headers: proxyResponseHeaders(new Headers({ 'Content-Type': 'application/json', 'X-WP-Total': '20', 'X-WP-TotalPages': '2', Date: 'Sat, 28 Nov 2026 18:00:00 GMT', Age: '0' })),
      });
    },
  });
  const response = await proxy(request());
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('x-wp-totalpages'), '2');
  assert.equal(response.headers.get('x-wp-total'), '20');
  assert.equal(response.headers.get('date'), 'Sat, 28 Nov 2026 18:00:00 GMT');
  assert.equal(response.headers.get('age'), '0');
  assert.match(response.headers.get('cache-control')!, /no-store/);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(observedAuthorization, credentials);
  assert.equal((await response.json()).code, 'woocommerce_rest_cannot_view');
});

test('sanitizes transport errors and enforces incoming and stream byte limits', async () => {
  const proxy = createWooProxyHandler({}, {
    resolve: async () => [{ address: '8.8.8.8', family: 4 }],
    request: async () => { throw new Error('SECRET ' + credentials); },
  });
  const result = await proxy(request());
  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /SECRET|application-password|Basic/);
  const tooBig = await proxy(request({ extra: 'x'.repeat(MAX_ENVELOPE_BYTES) }));
  assert.equal(tooBig.status, 413);
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(20)); },
    cancel() { cancelled = true; },
  });
  await assert.rejects(readBoundedBody(stream, 10), /permitted size/);
  assert.equal(cancelled, true);
});

test('private Worker preview refuses arbitrary live stores without owner allowlist', async () => {
  const result = await handleWorkerWooProxy(request());
  assert.equal(result.status, 503);
  assert.equal((await result.json()).code, 'preview_proxy_restricted');
  const otherStore = await handleWorkerWooProxy(request(), { ALLOWED_STORE_HOSTS: 'different.example.org' });
  assert.equal(otherStore.status, 403);
  assert.equal((await otherStore.json()).code, 'store_not_allowed');
});

test('configured private Worker reaches only its enabled store and preserves authentication failures', async (t) => {
  let storeRequests = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'cloudflare-dns.com') {
      assert.equal(url.searchParams.get('name'), 'store.example.org');
      return Response.json({ Status: 0, Answer: url.searchParams.get('type') === 'A' ? [{ type: 1, data: '8.8.8.8' }] : [] });
    }
    storeRequests++;
    assert.equal(url.hostname, 'store.example.org');
    assert.equal(init?.redirect, 'manual');
    assert.equal(init?.cache, 'no-store');
    assert.equal(new Headers(init?.headers).get('cache-control'), 'no-cache');
    assert.equal(new Headers(init?.headers).get('authorization'), credentials);
    return Response.json({ code: 'woocommerce_rest_cannot_view', message: 'This account cannot read orders.' }, { status: 401 });
  });
  const response = await handleWorkerWooProxy(request(envelope({ url: api + 'orders?per_page=1&_fields=id,currency' })), {
    ALLOWED_STORE_HOSTS: 'store.example.org',
  });
  assert.equal(storeRequests, 1);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, 'woocommerce_rest_cannot_view');
});
