import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const source = (file: string) => path.join(root, 'src/adapters', file);
const webExtensions = ['.web.tsx', '.web.ts', '.web.jsx', '.web.js', '.mjs', '.js', '.ts', '.tsx', '.jsx', '.css', '.json'];

function localWooApi(): Plugin {
  return {
    name: 'nextorder-local-woo-api',
    configureServer(server) {
      server.middlewares.use('/api/woo', async (req, res) => {
        try {
          const { handleWooProxy } = await import('./server/woo-proxy.ts');
          const chunks: Buffer[] = [];
          let bytes = 0;
          for await (const chunk of req) {
            const data = Buffer.from(chunk);
            bytes += data.length;
            if (bytes > 1024 * 1024) {
              res.statusCode = 413;
              res.end(JSON.stringify({ message: 'Request is too large.' }));
              return;
            }
            chunks.push(data);
          }
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
          }
          const method = req.method || 'POST';
          const response = await handleWooProxy(new Request('http://' + (req.headers.host || 'localhost') + '/api/woo', {
            method, headers,
            ...(method === 'GET' || method === 'HEAD' ? {} : { body: Buffer.concat(chunks).toString('utf8') }),
          }));
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ message: 'The local store connection service could not complete this request.' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localWooApi()],
  resolve: {
    alias: [
      { find: '@', replacement: path.join(root, 'src') },
      { find: /^react-native$/, replacement: 'react-native-web' },
      { find: /^react-native-svg$/, replacement: path.join(root, 'node_modules/react-native-svg/lib/module/ReactNativeSVG.web.js') },
      { find: /^@react-native\/assets-registry\/registry$/, replacement: path.join(root, 'node_modules/react-native-web/dist/modules/AssetRegistry/index.js') },
      { find: /^\.\.\/fabric\/NativeSvgSoundModule(?:\.js)?$/, replacement: source('svg-sound.ts') },
      { find: /^expo-router$/, replacement: source('router.tsx') },
      { find: /^expo-linear-gradient$/, replacement: source('linear-gradient.tsx') },
      { find: /^expo-image$/, replacement: source('image.tsx') },
      { find: /^expo-crypto$/, replacement: source('crypto.ts') },
      { find: /^expo-constants$/, replacement: source('constants.ts') },
      { find: /^expo-web-browser$/, replacement: source('web-browser.ts') },
      { find: /^expo-file-system$/, replacement: source('file-system.ts') },
    ],
    extensions: webExtensions,
    dedupe: ['react', 'react-dom'],
  },
  define: { global: 'globalThis' },
  optimizeDeps: {
    // Vite 8's dependency optimizer has its own Rolldown resolver. Its nested
    // imports need the same platform priority as the normal Vite/build resolver.
    // Keep these packages optimized: SVG also contains CommonJS parser modules.
    include: ['react-native-svg', 'react-native-safe-area-context', 'lucide-react-native'],
    rolldownOptions: {
      resolve: {
        extensions: webExtensions,
        // This unreachable Android sound import is inside a CommonJS require;
        // the optimizer's internal resolver must share the existing web alias.
        alias: {
          '../fabric/NativeSvgSoundModule$': [source('svg-sound.ts')],
          '../fabric/NativeSvgSoundModule.js$': [source('svg-sound.ts')],
        },
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
});

