import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(project, 'dist');

function runNode(file, args = []) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [join(project, file), ...args], {
      cwd: project, stdio: 'inherit', env: process.env,
    });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolveRun() : reject(new Error(`Build stopped (exit ${code}).`)));
  });
}

async function listFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === 'server') continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files.sort();
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8',
};

async function writeServiceWorker() {
  const files = await listFiles(output);
  const digest = createHash('sha256');
  const paths = [];
  for (const file of files) {
    const path = '/' + relative(output, file).split('\\').join('/');
    if (path === '/sw.js' || path.endsWith('.map')) continue;
    digest.update(path).update(await readFile(file));
    paths.push(path);
  }
  const version = digest.digest('hex').slice(0, 16);
  // This cache contains only the shipped shell. No WooCommerce, credentials,
  // cross-origin images, user data or arbitrary GET responses are cached here.
  const worker = `/* NextOrder shell cache. Store data lives in IndexedDB. */
const CACHE = 'nextorder-shell-${version}';
const FILES = ${JSON.stringify(paths)};
const STATIC_PATHS = new Set(FILES);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('nextorder-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match('/index.html'))));
    return;
  }
  if (STATIC_PATHS.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname)).then(cached => cached || fetch(request)));
  }
});
`;
  await writeFile(join(output, 'sw.js'), worker);
  console.log(`Offline app shell: ${paths.length} files, version ${version}.`);
}

async function writeSiteWorker() {
  const { build } = await import('esbuild');
  const assets = {};
  for (const file of await listFiles(output)) {
    const path = '/' + relative(output, file).split('\\').join('/');
    if (path.endsWith('.map')) continue;
    const bytes = await readFile(file);
    assets[path] = {
      data: bytes.toString('base64'),
      type: mimeTypes[extname(file)] ?? 'application/octet-stream',
      etag: '"' + createHash('sha256').update(bytes).digest('hex').slice(0, 24) + '"',
    };
  }
  const worker = `
import { handleWorkerWooProxy } from './server/worker-proxy.ts';
const ASSETS = ${JSON.stringify(assets)};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/woo') return handleWorkerWooProxy(request, env);
    if (url.pathname.startsWith('/api/')) return Response.json({error:'Not found'}, {status:404,headers:{'Cache-Control':'no-store'}});
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', {status:405,headers:{Allow:'GET, HEAD'}});
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return new Response('Invalid path', {status:400}); }
    if (path === '/') path = '/index.html';
    let asset = ASSETS[path];
    if (!asset && !path.split('/').pop().includes('.') && request.headers.get('accept')?.includes('text/html')) {
      path = '/index.html'; asset = ASSETS[path];
    }
    if (!asset) return new Response('Not found', {status:404});
    const headers = new Headers({
      'Content-Type':asset.type, 'ETag':asset.etag,
      'Cache-Control':path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'strict-origin-when-cross-origin',
    });
    if (path === '/sw.js') headers.set('Service-Worker-Allowed', '/');
    if (request.headers.get('if-none-match') === asset.etag) return new Response(null,{status:304,headers});
    const body = request.method === 'HEAD' ? null : Uint8Array.from(atob(asset.data), c => c.charCodeAt(0));
    return new Response(body, {headers});
  }
};
`;
  await mkdir(join(output, 'server'), { recursive: true });
  await build({
    stdin: { contents: worker, resolveDir: project, sourcefile: 'nextorder-site-worker.js' },
    outfile: join(output, 'server/index.js'), bundle: true, format: 'esm', platform: 'browser',
    target: 'es2022', minify: true, sourcemap: false, logLevel: 'warning',
  });
  console.log('Private preview Worker packaged with the same web assets.');
}

try {
  await runNode('node_modules/typescript/bin/tsc', ['--noEmit']);
  await runNode('node_modules/vite/bin/vite.js', ['build']);
  await writeServiceWorker();
  // Portable Vercel and Android builds contain only the ordinary static dist.
  if (process.env.SITES_MANAGED_LINUX_CONTAINER === '1' && !process.argv.includes('--web-only')) {
    await writeSiteWorker();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
