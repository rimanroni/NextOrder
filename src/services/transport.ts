import { Capacitor, CapacitorHttp } from '@capacitor/core';

function plainHeaders(headers?: HeadersInit): Record<string, string> {
  const output: Record<string, string> = {};
  new Headers(headers).forEach((value, key) => { output[key] = value; });
  return output;
}
function assertTarget(url: string): URL {
  const target = new URL(url);
  if (target.hostname.endsWith('.invalid')) throw new Error('Enter a valid public store address.');
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('Use an HTTPS website address without embedded credentials.');
  }
  return target;
}

/** Bound the entire response, including its body; a server may send headers and then stall. */
async function withDeadline<T>(init: RequestInit, timeoutMs: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort(init.signal?.reason);
  init.signal?.addEventListener('abort', cancel, { once: true });
  if (init.signal?.aborted) cancel();
  const timer = setTimeout(() => controller.abort(new DOMException('The website took too long to respond. Try again.', 'AbortError')), timeoutMs);
  let rejectAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', rejectAbort, { once: true });
    if (controller.signal.aborted) rejectAbort();
  });
  try {
    if (controller.signal.aborted) return await aborted;
    return await Promise.race([work(controller.signal), aborted]);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', cancel);
    controller.signal.removeEventListener('abort', rejectAbort);
  }
}

async function bufferedResponse(response: Response): Promise<Response> {
  const bytes = await response.arrayBuffer();
  return new Response([204, 205, 304].includes(response.status) ? null : bytes, {
    status: response.status, statusText: response.statusText, headers: response.headers,
  });
}
/** Hosted browsers use the same-origin function; Android calls the store through native HTTP. */
export async function apiFetch(url: string, init: RequestInit = {}, timeoutMs = 25_000): Promise<Response> {
  const target = assertTarget(url);
  const method = (init.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) throw new Error('Unsupported request method.');
  const headers = plainHeaders(init.headers);
  const body = typeof init.body === 'string' ? init.body : undefined;
  return withDeadline(init, timeoutMs, async (signal) => {
    if (Capacitor.isNativePlatform()) {
      const response = await CapacitorHttp.request({
        url: target.toString(), method, headers: { ...headers, 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
        ...(body !== undefined ? { data: body } : {}),
        responseType: 'text', connectTimeout: timeoutMs, readTimeout: timeoutMs, disableRedirects: true,
      });
      if (response.status >= 300 && response.status < 400) {
        throw new Error('The website redirected the request. Connect using its final HTTPS address.');
      }
      const responseBody = typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? null);
      return new Response([204, 205, 304].includes(response.status) ? null : responseBody, {
        status: response.status, headers: response.headers,
      });
    }
    return bufferedResponse(await fetch('/api/woo', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ url: target.toString(), method, headers, ...(body !== undefined ? { body } : {}) }),
      signal,
    }));
  });
}
/** Bridge endpoints must be HTTPS. Web bridges must permit the configured app origin. */
export async function bridgeFetch(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const target = assertTarget(url);
  return withDeadline(init, timeoutMs, async (signal) => {
    if (Capacitor.isNativePlatform()) {
      const response = await CapacitorHttp.request({
        url: target.toString(), method: init.method ?? 'POST', headers: plainHeaders(init.headers),
        data: typeof init.body === 'string' ? init.body : undefined,
        responseType: 'text', connectTimeout: timeoutMs, readTimeout: timeoutMs, disableRedirects: true,
      });
      if (response.status >= 300 && response.status < 400) throw new Error('Use the bridge’s final HTTPS address.');
      const body = typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? null);
      return new Response([204, 205, 304].includes(response.status) ? null : body, {
        status: response.status, headers: response.headers,
      });
    }
    return bufferedResponse(await fetch(target.toString(), { ...init, signal, redirect: 'error', cache: 'no-store' }));
  });
}
