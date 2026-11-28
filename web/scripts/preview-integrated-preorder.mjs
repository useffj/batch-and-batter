import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { integratedStore } from '../../backend/scripts/integrated-preorder-store.mjs';
if (process.env.NODE_ENV === 'production')
  throw Error('Local simulation cannot be hosted');
const web = fileURLToPath(new URL('../', import.meta.url)),
  store = await integratedStore();
const server = await createServer({
  root: resolve(web, 'preview/integrated'),
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      'next/image': resolve(web, 'preview/integrated/image.tsx'),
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
      name: 'integrated-local-only',
      async closeBundle() {
        await store.close();
      },
      configureServer(s) {
        s.middlewares.use(async (req, res, next) => {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1:4176'),
            path = url.pathname;
          if (
            !path.startsWith('/__preview/') &&
            !path.startsWith('/api/admin/products') &&
            path !== '/illustration.png'
          )
            return next();
          try {
            if (
              req.headers.host !== '127.0.0.1:4176' ||
              (req.headers.origin &&
                req.headers.origin !== 'http://127.0.0.1:4176')
            )
              throw Error('LOCAL_ONLY');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            if (path === '/illustration.png') {
              res.setHeader('Content-Type', 'image/png');
              res.end(
                await readFile(resolve(web, 'preview/preorder/cookies.png')),
              );
              return;
            }
            if (path.startsWith('/__preview/image/')) {
              const parts = path.split('/');
              const image = await store.image(
                parts[3],
                parts[4],
                url.searchParams.get('menu') ?? undefined,
              );
              res.setHeader('Content-Type', image.contentType);
              res.end(image.bytes);
              return;
            }
            let chunks = [],
              size = 0;
            for await (const chunk of req) {
              size += chunk.length;
              if (
                size >
                (path.startsWith('/__preview/media-upload/') ? 8388608 : 32768)
              )
                throw Error('PAYLOAD_TOO_LARGE');
              chunks.push(chunk);
            }
            const bytes = Buffer.concat(chunks);
            let result;
            if (path.startsWith('/__preview/media-upload/')) {
              if (req.method !== 'POST') throw Error('METHOD_NOT_ALLOWED');
              const parts = path.split('/');
              result = await store.upload(parts[3], parts[4], bytes);
            } else {
              if (
                req.method !== 'GET' &&
                !(req.headers['content-type'] ?? '').startsWith(
                  'application/json',
                )
              )
                throw Error('JSON_REQUIRED');
              const body = bytes.length ? JSON.parse(bytes.toString()) : {};
              if (path.startsWith('/api/admin/products')) {
                if (!['GET', 'POST', 'PUT'].includes(req.method))
                  throw Error('METHOD_NOT_ALLOWED');
                result = await store.productRequest(
                  path + url.search,
                  req.method,
                  body,
                  req.headers,
                );
              } else {
                const action = path.slice('/__preview/'.length);
                if (
                  !['GET', 'POST'].includes(req.method) ||
                  (!['shop', 'admin/state', 'admin/csv'].includes(action) &&
                    req.method !== 'POST')
                )
                  throw Error('METHOD_NOT_ALLOWED');
                result = await store.request(action, body);
                if (action === 'admin/csv') {
                  res.setHeader('Content-Type', 'text/csv;charset=utf-8');
                  res.setHeader(
                    'Content-Disposition',
                    'attachment; filename="weekly-production.csv"',
                  );
                  res.end(result);
                  return;
                }
              }
            }
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
          } catch (e) {
            res.statusCode = e.status ?? 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error:
                  e.name === 'ZodError'
                    ? 'VALIDATION_ERROR'
                    : (e.code ?? e.message),
                code:
                  e.name === 'ZodError'
                    ? 'VALIDATION_ERROR'
                    : (e.code ?? e.message),
                message: e.name === 'ZodError' ? 'VALIDATION_ERROR' : e.message,
              }),
            );
          }
        });
      },
    },
  ],
});
try {
  await server.listen();
  console.log(
    'LOCAL ONLY: http://127.0.0.1:4176 — integrated sample bakery; no AWS or Stripe connection',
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
  process.exit(0);
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
