// Run only with DynamoDB Local on loopback port 18765. Never part of a hosted build.
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { previewStore } from '../../backend/scripts/preorder-preview-store.mjs';
if (process.env.NODE_ENV === 'production') throw Error('Local preview only');
const web = fileURLToPath(new URL('../', import.meta.url)),
  store = await previewStore();
const server = await createServer({
  root: resolve(web, 'preview/preorder'),
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      react: resolve(web, 'node_modules/react'),
      'react-dom': resolve(web, 'node_modules/react-dom'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4176,
    strictPort: true,
    fs: { allow: [web] },
  },
  plugins: [
    {
      name: 'local-preorder-only',
      async closeBundle() {
        await store.close();
      },
      configureServer(s) {
        s.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/__preview/')) return next();
          const path = req.url.split('?')[0].slice('/__preview/'.length);
          try {
            if (
              req.headers.host !== '127.0.0.1:4176' ||
              (req.headers.origin &&
                req.headers.origin !== 'http://127.0.0.1:4176')
            )
              throw Error('LOCAL_ONLY');
            if (
              !['GET', 'POST'].includes(req.method) ||
              (!['state', 'csv'].includes(path) && req.method !== 'POST')
            )
              throw Error('METHOD_NOT_ALLOWED');
            if (req.method === 'POST' && req.headers['x-local-preview'] !== '1')
              throw Error('LOCAL_ONLY');
            let raw = '';
            for await (const chunk of req) {
              raw += chunk;
              if (raw.length > 20000) throw Error('TOO_LARGE');
            }
            const result = await store.request(
              path,
              raw ? JSON.parse(raw) : {},
            );
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader(
              'Content-Type',
              path === 'csv' ? 'text/csv;charset=utf-8' : 'application/json',
            );
            res.end(path === 'csv' ? result : JSON.stringify(result));
          } catch (e) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message }));
          }
        });
      },
    },
  ],
});
try {
  await server.listen();
  console.log(
    'LOCAL ONLY: http://127.0.0.1:4176 — sample data, no Stripe or AWS connection',
  );
} catch (e) {
  await store.close();
  throw e;
}
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await server.close();
  await store.close();
  process.exit(0);
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
