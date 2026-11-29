/** Shared, runtime-neutral restrictions for NextOrder's credential-forwarding proxy. */
export const MAX_ENVELOPE_BYTES = 512 * 1024;
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const UPSTREAM_TIMEOUT_MS = 20_000;

export interface ProxyEnvironment {
  /** Comma-separated exact hostnames. No wildcards or URL paths. */
  ALLOWED_STORE_HOSTS?: string;
}

export interface ProxyEnvelope {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ValidatedProxyRequest {
  url: URL;
  hostname: string;
  method: 'GET' | 'POST' | 'PUT';
  headers: Record<string, string>;
  body?: string;
}

export class ProxyError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ProxyError';
  }
}

const encoder = new TextEncoder();

/** Conservative public-address check. Documentation, transition and special ranges are denied. */
export function isPublicAddress(input: string): boolean {
  const address = input.toLowerCase().replace(/^\[|\]$/g, '');
  if (!address.includes(':')) {
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) return false;
    const octets = address.split('.').map(Number);
    if (octets.some(value => value > 255)) return false;
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }

  if (!/^[0-9a-f:]+$/.test(address) || address.includes(':::')) return false;
  const halves = address.split('::');
  if (halves.length > 2) return false;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if ([...left, ...right].some(word => !/^[0-9a-f]{1,4}$/.test(word))) return false;
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return false;
  const words = [...left, ...Array(missing).fill('0'), ...right].map(word => parseInt(word, 16));
  // Globally routable unicast only. This also rejects mapped IPv4, NAT64, loopback,
  // unique-local, link-local, multicast and unspecified addresses.
  if ((words[0] & 0xe000) !== 0x2000) return false;
  if (words[0] === 0x2002 || words[0] === 0x3ffe) return false;
  if (words[0] === 0x2001 && (words[1] < 0x0200 || words[1] === 0x0db8)) return false;
  if (words[0] === 0x3fff && (words[1] & 0xf000) === 0) return false;
  return true;
}

export function isAddressLiteral(hostname: string): boolean {
  return hostname.includes(':') || /^\d+(?:\.\d+){3}$/.test(hostname);
}

function validHostname(hostname: string): boolean {
  if (isAddressLiteral(hostname)) return isPublicAddress(hostname);
  if (hostname.length > 253 || hostname.endsWith('.') || !hostname.includes('.')) return false;
  if (!hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  return !/(?:^|\.)(?:localhost|localdomain|local|internal|intranet|lan|home|arpa|onion|invalid|test|example)$/.test(hostname);
}

export function allowedStoreHosts(environment: ProxyEnvironment): Set<string> | undefined {
  const raw = environment.ALLOWED_STORE_HOSTS?.trim();
  if (!raw) return undefined;
  const hosts = raw.split(/[\s,;]+/).map(host => host.toLowerCase().replace(/^\[|\]$/g, ''));
  if (hosts.some(host => !validHostname(host))) {
    throw new ProxyError(503, 'proxy_configuration', 'The store host allowlist is not configured correctly.');
  }
  return new Set(hosts);
}

/** A browser-origin check limits cross-site use; the supplied store credentials authorize upstream access. */
export function assertSameOriginRequest(request: Request): void {
  if (request.method !== 'POST') {
    throw new ProxyError(405, 'method_not_allowed', 'Use POST with a JSON request.');
  }
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new ProxyError(415, 'json_required', 'The proxy accepts application/json only.');
  }
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    throw new ProxyError(403, 'origin_not_allowed', 'This proxy is available to its own website only.');
  }
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new ProxyError(403, 'origin_not_allowed', 'Cross-site proxy requests are not allowed.');
  }
}

export async function readBoundedBody(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      length += result.value.byteLength;
      if (length > limit) {
        await reader.cancel().catch(() => undefined);
        throw new ProxyError(413, 'payload_too_large', 'The request or response exceeds the permitted size.');
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export async function readProxyEnvelope(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > MAX_ENVELOPE_BYTES) {
    throw new ProxyError(413, 'payload_too_large', 'The proxy request is too large.');
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBoundedBody(request.body, MAX_ENVELOPE_BYTES)));
  } catch (error) {
    if (error instanceof ProxyError) throw error;
    throw new ProxyError(400, 'invalid_json', 'Send a valid JSON request.');
  }
}

const queryKeys = new Set([
  'page', 'per_page', 'search', 'after', 'before', 'modified_after', 'modified_before', 'dates_are_gmt',
  'order', 'orderby', 'status', 'customer', 'product', 'category', 'tag', 'sku', 'featured',
  'stock_status', 'on_sale', 'type', 'parent', 'include', 'exclude', 'slug', 'email',
  'role', 'context', '_fields', 'currency', 'date_min', 'date_max', 'period', 'offset',
]);

function permittedMethods(route: string): readonly string[] | undefined {
  if (route === '') return ['GET'];
  if (route === 'wp/v2/users/me') return ['GET'];
  if (/^wc\/v3\/(?:orders|products|customers|products\/categories|system_status|webhooks)$/.test(route)) {
    return route.endsWith('/webhooks') ? ['GET', 'POST'] : ['GET'];
  }
  if (/^wc\/v3\/(?:orders|products)\/[1-9]\d{0,14}$/.test(route)) return ['GET', 'PUT'];
  if (/^wc\/v3\/products\/[1-9]\d{0,14}\/variations$/.test(route)) return ['GET'];
  if (/^wc\/v3\/(?:customers|products\/categories|webhooks)\/[1-9]\d{0,14}$/.test(route)) return ['GET'];
  if (/^wc\/v3\/orders\/[1-9]\d{0,14}\/notes$/.test(route)) return ['GET', 'POST'];
  if (/^wc\/v3\/orders\/[1-9]\d{0,14}\/notes\/[1-9]\d{0,14}$/.test(route)) return ['GET'];
  if (/^wc\/v3\/reports\/(?:sales|top_sellers|orders\/totals|products\/totals|customers\/totals)$/.test(route)) return ['GET'];
  if (route === 'wc/v3/settings/general/woocommerce_currency') return ['GET'];
  return undefined;
}

export function validateProxyEnvelope(input: unknown, environment: ProxyEnvironment = {}): ValidatedProxyRequest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ProxyError(400, 'invalid_request', 'A JSON request object is required.');
  }
  const envelope = input as ProxyEnvelope;
  if (typeof envelope.url !== 'string' || envelope.url.length > 4096 || /[\u0000-\u0020\u007f\\]/.test(envelope.url)) {
    throw new ProxyError(400, 'invalid_url', 'Provide a valid HTTPS store API URL.');
  }
  let url: URL;
  try { url = new URL(envelope.url); } catch {
    throw new ProxyError(400, 'invalid_url', 'Provide a valid HTTPS store API URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) {
    throw new ProxyError(400, 'invalid_url', 'Use HTTPS on port 443 without URL credentials or fragments.');
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!validHostname(hostname)) {
    throw new ProxyError(403, 'unsafe_host', 'Only public store hostnames or public IP addresses are allowed.');
  }
  const allowlist = allowedStoreHosts(environment);
  if (allowlist && !allowlist.has(hostname)) {
    throw new ProxyError(403, 'store_not_allowed', 'This store hostname is not enabled on this deployment.');
  }

  // Reject ambiguous encodings before URL/WordPress normalization can change routing.
  const rawPath = envelope.url.replace(/^https:\/\/[^/]+/i, '').split(/[?#]/, 1)[0];
  if (/%(?:2e|2f|5c|00|25)/i.test(rawPath) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(rawPath)) {
    throw new ProxyError(403, 'path_not_allowed', 'Encoded separators and path traversal are not allowed.');
  }
  let pathname: string;
  try { pathname = decodeURIComponent(url.pathname); } catch {
    throw new ProxyError(400, 'invalid_url', 'The URL path contains invalid encoding.');
  }
  if (pathname.includes('//')) throw new ProxyError(403, 'path_not_allowed', 'Duplicate path separators are not allowed.');
  const parts = pathname.replace(/^\/|\/$/g, '').split('/');
  const marker = parts.indexOf('wp-json');
  if (marker < 0 || parts.lastIndexOf('wp-json') !== marker || parts.some(part => !/^[a-zA-Z0-9._~-]+$/.test(part))) {
    throw new ProxyError(403, 'path_not_allowed', 'Only supported WordPress and WooCommerce REST paths are allowed.');
  }
  const route = parts.slice(marker + 1).join('/');
  const method = typeof envelope.method === 'string' ? envelope.method.toUpperCase() : 'GET';
  const permitted = permittedMethods(route);
  if (!permitted || !permitted.includes(method)) {
    throw new ProxyError(403, 'path_not_allowed', 'This API path or operation is not supported by NextOrder.');
  }
  const seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (!queryKeys.has(key) || seen.has(key) || value.length > 1024 || seen.size >= 30) {
      throw new ProxyError(403, 'query_not_allowed', 'This API query is not permitted.');
    }
    if (key === 'per_page' && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 100)) {
      throw new ProxyError(400, 'invalid_page_size', 'Request at most 100 records per page.');
    }
    if (key === 'dates_are_gmt' && value !== 'true' && value !== 'false') {
      throw new ProxyError(400, 'invalid_date_mode', 'The GMT date mode must be true or false.');
    }
    seen.add(key);
  }

  const headers: Record<string, string> = { Accept: 'application/json', 'Cache-Control': 'no-cache', Pragma: 'no-cache' };
  if (envelope.headers !== undefined) {
    if (!envelope.headers || typeof envelope.headers !== 'object' || Array.isArray(envelope.headers)) {
      throw new ProxyError(400, 'invalid_headers', 'Headers must be an object.');
    }
    const supplied = new Set<string>();
    for (const [key, value] of Object.entries(envelope.headers)) {
      const lower = key.toLowerCase();
      if (!['authorization', 'content-type', 'accept'].includes(lower) || supplied.has(lower) || typeof value !== 'string' || /[\r\n\0]/.test(value) || value.length > 16_384) {
        throw new ProxyError(400, 'invalid_headers', 'Only one Authorization, Content-Type and Accept header is permitted.');
      }
      supplied.add(lower);
      if (lower === 'authorization') {
        if (!/^Basic [a-zA-Z0-9+/]+={0,2}$/.test(value)) {
          throw new ProxyError(400, 'invalid_authorization', 'Use HTTP Basic authentication with your WordPress Application Password or WooCommerce key.');
        }
        if (route !== '') headers.Authorization = value;
      }
      if (lower === 'content-type' && !/^application\/json(?:\s*;|$)/i.test(value)) {
        throw new ProxyError(415, 'json_required', 'Upstream request bodies must be JSON.');
      }
    }
  }
  if (route !== '' && !headers.Authorization) {
    throw new ProxyError(401, 'credentials_required', 'Store credentials are required for this API operation.');
  }
  let body: string | undefined;
  if (envelope.body !== undefined) {
    if (method === 'GET' || typeof envelope.body !== 'string' || encoder.encode(envelope.body).byteLength > MAX_BODY_BYTES) {
      throw new ProxyError(400, 'invalid_body', 'Use a bounded JSON string body with a write request.');
    }
    let parsed: unknown;
    try { parsed = JSON.parse(envelope.body); } catch {
      throw new ProxyError(400, 'invalid_body', 'The upstream body must contain valid JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ProxyError(400, 'invalid_body', 'The upstream JSON body must be an object.');
    }
    if (Object.keys(parsed).some(key => ['_method', 'rest_route', '__proto__', 'constructor', 'prototype'].includes(key.toLowerCase()))) {
      throw new ProxyError(403, 'invalid_body', 'Routing and prototype overrides are not permitted.');
    }
    body = envelope.body;
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && body === undefined) {
    throw new ProxyError(400, 'invalid_body', 'A JSON body is required for write operations.');
  }
  return { url, hostname, method: method as ValidatedProxyRequest['method'], headers, body };
}

export function proxyResponseHeaders(upstream?: Headers): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store, private',
    'CDN-Cache-Control': 'no-store',
    'Vercel-CDN-Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    'Referrer-Policy': 'no-referrer',
  });
  for (const name of ['content-type', 'x-wp-total', 'x-wp-totalpages', 'retry-after', 'date', 'age']) {
    const value = upstream?.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export function proxyErrorResponse(error: unknown): Response {
  const known = error instanceof ProxyError;
  const headers = proxyResponseHeaders();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (known && error.status === 405) headers.set('Allow', 'POST');
  return new Response(JSON.stringify({
    code: known ? error.code : 'upstream_unavailable',
    message: known ? error.message : 'The store could not be reached securely. Check its HTTPS address and try again.',
  }), { status: known ? error.status : 502, headers });
}
