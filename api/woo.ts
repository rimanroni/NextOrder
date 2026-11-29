import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleWooProxy } from '../server/woo-proxy.js';
import { MAX_ENVELOPE_BYTES, ProxyError, proxyErrorResponse } from '../server/proxy-policy.js';

type VercelRequest = IncomingMessage & { body?: unknown };

async function requestBody(request: VercelRequest): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers['content-length']) > MAX_ENVELOPE_BYTES) {
    throw new ProxyError(413, 'payload_too_large', 'The proxy request is too large.');
  }
  if (request.body !== undefined) {
    const bytes = Buffer.isBuffer(request.body) ? request.body : Buffer.from(
      typeof request.body === 'string' ? request.body : JSON.stringify(request.body),
    );
    if (bytes.byteLength > MAX_ENVELOPE_BYTES) throw new ProxyError(413, 'payload_too_large', 'The proxy request is too large.');
    return new Uint8Array(bytes);
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const part of request) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    length += bytes.byteLength;
    if (length > MAX_ENVELOPE_BYTES) throw new ProxyError(413, 'payload_too_large', 'The proxy request is too large.');
    chunks.push(bytes);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export default async function handler(request: VercelRequest, response: ServerResponse): Promise<void> {
  let result: Response;
  try {
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (Array.isArray(value)) value.forEach(item => headers.append(name, item));
      else if (value !== undefined) headers.set(name, value);
    }
    const protocol = request.headers['x-forwarded-proto'] === 'http' ? 'http' : 'https';
    const origin = `${protocol}://${request.headers.host ?? 'localhost'}`;
    const method = request.method ?? 'GET';
    const bytes = ['GET', 'HEAD'].includes(method) ? undefined : await requestBody(request);
    result = await handleWooProxy(new Request(new URL(request.url ?? '/api/woo', origin), {
      method, headers, body: bytes,
    }));
  } catch (error) {
    result = proxyErrorResponse(error);
  }
  response.statusCode = result.status;
  result.headers.forEach((value, name) => response.setHeader(name, value));
  response.end(Buffer.from(await result.arrayBuffer()));
}
