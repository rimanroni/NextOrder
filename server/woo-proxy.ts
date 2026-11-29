import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import type { IncomingMessage } from 'node:http';
import type { LookupFunction } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { Readable } from 'node:stream';
import {
  assertSameOriginRequest, isAddressLiteral, isPublicAddress, MAX_RESPONSE_BYTES,
  ProxyError, proxyErrorResponse, proxyResponseHeaders, readProxyEnvelope,
  UPSTREAM_TIMEOUT_MS, validateProxyEnvelope,
  type ProxyEnvironment, type ValidatedProxyRequest,
} from './proxy-policy.js';

export interface ResolvedAddress { address: string; family: number }
export type StoreResolver = (hostname: string) => Promise<ResolvedAddress[]>;

export async function resolvePublicStore(
  hostname: string,
  resolver: StoreResolver = name => dnsLookup(name, { all: true, verbatim: true }),
): Promise<ResolvedAddress> {
  const addresses = isAddressLiteral(hostname)
    ? [{ address: hostname, family: hostname.includes(':') ? 6 : 4 }]
    : await resolver(hostname);
  // Do not silently pick a public record when the same response also contains a private one.
  if (!addresses.length || addresses.some(item => ![4, 6].includes(item.family) || !isPublicAddress(item.address))) {
    throw new ProxyError(403, 'unsafe_address', 'The store must resolve exclusively to public IP addresses.');
  }
  return addresses.find(item => item.family === 4) ?? addresses[0];
}

/** One verified address is reused by the connection. TLS still verifies the original hostname. */
export function createPinnedLookup(address: ResolvedAddress): LookupFunction {
  return ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
    if (options?.all) callback(null, [{ address: address.address, family: address.family }]);
    else callback(null, address.address, address.family);
  }) as LookupFunction;
}

function deadline<T>(promise: Promise<T>, timeout: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ProxyError(504, 'upstream_timeout', 'The store took too long to respond.')), timeout);
    promise.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

function requestPinnedStore(target: ValidatedProxyRequest, address: ResolvedAddress, signal: AbortSignal, timeout: number): Promise<Response> {
  return new Promise((resolve, reject) => {
    let complete = false;
    let upstream: IncomingMessage | undefined;
    let decoded: Readable | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (error?: Error, value?: Response) => {
      if (complete) return;
      complete = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (error) {
        upstream?.destroy();
        decoded?.destroy();
        outgoing.destroy();
        reject(error);
      } else resolve(value!);
    };
    const abort = () => finish(new ProxyError(499, 'request_cancelled', 'The request was cancelled.'));
    const outgoing = httpsRequest(target.url, {
      method: target.method,
      headers: {
        ...target.headers,
        'Accept-Encoding': 'identity',
        'User-Agent': 'NextOrder-Store-Client/3',
        ...(target.body === undefined ? {} : { 'Content-Length': Buffer.byteLength(target.body) }),
      },
      lookup: createPinnedLookup(address),
      // An explicit family disables Node's automatic dual-stack family selection.
      family: address.family,
      agent: false,
      rejectUnauthorized: true,
      maxHeaderSize: 16 * 1024,
    }, response => {
      upstream = response;
      const status = response.statusCode ?? 502;
      if (status >= 300 && status < 400) {
        finish(new ProxyError(502, 'redirect_blocked', 'The store redirected the request. Connect using its final HTTPS address, including www or a subdirectory when needed.'));
        return;
      }
      if (status < 200 || status > 599) {
        finish(new ProxyError(502, 'invalid_upstream_response', 'The store returned an unsupported response.'));
        return;
      }
      if (Number(response.headers['content-length']) > MAX_RESPONSE_BYTES) {
        finish(new ProxyError(502, 'response_too_large', 'The store response is too large. Request fewer records.'));
        return;
      }
      const encoding = String(response.headers['content-encoding'] ?? 'identity').toLowerCase();
      if (encoding === 'gzip') decoded = response.pipe(createGunzip());
      else if (encoding === 'deflate') decoded = response.pipe(createInflate());
      else if (encoding === 'br') decoded = response.pipe(createBrotliDecompress());
      else if (encoding === 'identity') decoded = response;
      else {
        finish(new ProxyError(502, 'unsupported_encoding', 'The store returned an unsupported content encoding.'));
        return;
      }
      let compressedLength = 0;
      response.on('data', (chunk: Buffer) => {
        compressedLength += chunk.length;
        if (compressedLength > MAX_RESPONSE_BYTES) finish(new ProxyError(502, 'response_too_large', 'The store response is too large. Request fewer records.'));
      });
      const chunks: Buffer[] = [];
      let length = 0;
      decoded.on('data', (chunk: Buffer) => {
        if (complete) return;
        length += chunk.length;
        if (length > MAX_RESPONSE_BYTES) {
          finish(new ProxyError(502, 'response_too_large', 'The store response is too large. Request fewer records.'));
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      const brokenResponse = () => finish(new ProxyError(502, 'upstream_response_error', 'The store response was interrupted. Try again.'));
      response.on('aborted', brokenResponse);
      response.on('error', brokenResponse);
      decoded.on('error', brokenResponse);
      decoded.on('end', () => {
        if (complete) return;
        try {
          const headers = new Headers();
          for (const name of ['content-type', 'x-wp-total', 'x-wp-totalpages', 'retry-after', 'date', 'age']) {
            const value = response.headers[name];
            if (typeof value === 'string') headers.set(name, value);
          }
          const bytes = new Uint8Array(Buffer.concat(chunks));
          finish(undefined, new Response([204, 205, 304].includes(status) ? null : bytes, {
            status, headers: proxyResponseHeaders(headers),
          }));
        } catch {
          finish(new ProxyError(502, 'invalid_upstream_response', 'The store returned an unsupported response.'));
        }
      });
    });
    outgoing.on('error', () => finish(new ProxyError(502, 'upstream_unavailable', 'The store could not be reached securely. Check its HTTPS address and try again.')));
    timer = setTimeout(() => finish(new ProxyError(504, 'upstream_timeout', 'The store took too long to respond.')), timeout);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { abort(); return; }
    outgoing.end(target.body);
  });
}

export interface NodeProxyDependencies {
  /** Tests can supply DNS answers and a transport without making network requests. */
  resolve?: StoreResolver;
  request?: typeof requestPinnedStore;
}

export function createWooProxyHandler(environment: ProxyEnvironment = {}, dependencies: NodeProxyDependencies = {}) {
  return async (request: Request): Promise<Response> => {
    try {
      assertSameOriginRequest(request);
      const target = validateProxyEnvelope(await readProxyEnvelope(request), environment);
      const started = Date.now();
      const address = await deadline(resolvePublicStore(target.hostname, dependencies.resolve), 5000);
      return await (dependencies.request ?? requestPinnedStore)(
        target, address, request.signal, Math.max(1, UPSTREAM_TIMEOUT_MS - (Date.now() - started)),
      );
    } catch (error) {
      // Deliberately do not log the request, Authorization value, URL query or raw upstream error.
      return proxyErrorResponse(error);
    }
  };
}

/** Shared by Vercel Functions and the Vite development API middleware. */
export async function handleWooProxy(request: Request): Promise<Response> {
  return createWooProxyHandler({ ALLOWED_STORE_HOSTS: process.env.ALLOWED_STORE_HOSTS })(request);
}
