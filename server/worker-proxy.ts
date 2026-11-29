import {
  allowedStoreHosts, assertSameOriginRequest, isAddressLiteral, isPublicAddress,
  MAX_RESPONSE_BYTES, ProxyError, proxyErrorResponse, proxyResponseHeaders,
  readBoundedBody, readProxyEnvelope, UPSTREAM_TIMEOUT_MS, validateProxyEnvelope,
  type ProxyEnvironment,
} from './proxy-policy.js';

interface DnsAnswer { type: number; data: string }
interface DnsJson { Status?: number; Answer?: DnsAnswer[] }

async function validateEdgeDns(hostname: string, signal: AbortSignal): Promise<void> {
  if (isAddressLiteral(hostname)) {
    if (!isPublicAddress(hostname)) throw new ProxyError(403, 'unsafe_address', 'A public store address is required.');
    return;
  }
  const results = await Promise.all(['A', 'AAAA'].map(async type => {
    const endpoint = new URL('https://cloudflare-dns.com/dns-query');
    endpoint.searchParams.set('name', hostname);
    endpoint.searchParams.set('type', type);
    const response = await fetch(endpoint, {
      headers: { Accept: 'application/dns-json' }, redirect: 'error', signal,
    });
    if (!response.ok) throw new ProxyError(502, 'dns_unavailable', 'Could not verify the public store address.');
    const bytes = await readBoundedBody(response.body, 64 * 1024);
    const data = JSON.parse(new TextDecoder().decode(bytes)) as DnsJson;
    if (data.Status !== 0) throw new ProxyError(502, 'dns_unavailable', 'The store hostname could not be resolved.');
    return (data.Answer ?? []).filter(item => item.type === 1 || item.type === 28).map(item => item.data);
  }));
  const addresses = results.flat();
  if (!addresses.length || addresses.some(address => !isPublicAddress(address))) {
    throw new ProxyError(403, 'unsafe_address', 'The store must resolve exclusively to public IP addresses.');
  }
}

/**
 * Edge preview transport. Workers fetch cannot pin an arbitrary third-party TLS
 * connection to a vetted IP. Consequently this adapter requires an owner-set,
 * exact hostname allowlist; untrusted arbitrary stores use the DNS-pinned Node
 * endpoint instead. The DNS precheck is additional defense, not DNS pinning.
 */
export async function handleWorkerWooProxy(request: Request, environment: ProxyEnvironment = {}): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, UPSTREAM_TIMEOUT_MS);
  request.signal.addEventListener('abort', abort, { once: true });
  try {
    assertSameOriginRequest(request);
    if (!allowedStoreHosts(environment)?.size) {
      throw new ProxyError(503, 'preview_proxy_restricted', 'Live store connections are disabled on this preview. Its owner must enable the store hostname, or use the Vercel deployment.');
    }
    const target = validateProxyEnvelope(await readProxyEnvelope(request), environment);
    if (request.signal.aborted) controller.abort();
    await validateEdgeDns(target.hostname, controller.signal);
    const upstream = await fetch(target.url, {
      method: target.method, headers: target.headers, body: target.body,
      redirect: 'manual', signal: controller.signal, cache: 'no-store',
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel().catch(() => undefined);
      throw new ProxyError(502, 'redirect_blocked', 'The store redirected the request. Connect using its final HTTPS address.');
    }
    if (Number(upstream.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
      await upstream.body?.cancel().catch(() => undefined);
      throw new ProxyError(502, 'response_too_large', 'The store response is too large. Request fewer records.');
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try { bytes = await readBoundedBody(upstream.body, MAX_RESPONSE_BYTES); } catch (error) {
      if (error instanceof ProxyError && error.status === 413) {
        throw new ProxyError(502, 'response_too_large', 'The store response is too large. Request fewer records.');
      }
      throw error;
    }
    return new Response([204, 205, 304].includes(upstream.status) ? null : bytes, {
      status: upstream.status, headers: proxyResponseHeaders(upstream.headers),
    });
  } catch (error) {
    return proxyErrorResponse(timedOut
      ? new ProxyError(504, 'upstream_timeout', 'The store took too long to respond.')
      : error);
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener('abort', abort);
  }
}
