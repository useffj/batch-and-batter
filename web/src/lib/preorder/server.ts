import 'server-only';
import { authorize, AdminFailure } from '../admin/runtime';
import type { RuntimeConfig } from '../admin/session-key';
export const PREORDER_ORIGIN =
  'https://admin-dev-3b23b18.d1aw7cfglvejmo.amplifyapp.com';
export const PREORDER_API =
  'https://7otpu9y03a.execute-api.us-east-2.amazonaws.com';
export type PreorderConfig = RuntimeConfig & {
  PREORDER_MODE?: string;
  CHECKOUT_SUBMISSION_MODE?: string;
  PREORDER_STRIPE_PUBLISHABLE_KEY?: string;
};
export function preorderEnabled(c: PreorderConfig) {
  return (
    c.PREORDER_MODE === 'CONTROLLED_DEV' &&
    c.ADMIN_ORIGIN === PREORDER_ORIGIN &&
    c.ADMIN_API_BASE_URL === PREORDER_API &&
    c.CHECKOUT_SUBMISSION_MODE === 'locked'
  );
}
const getActions = new Set(['shop', 'admin/state', 'admin/csv']);
const postActions = new Set([
  'admin/draft/new',
  'admin/draft/save',
  'admin/draft/preview',
  'admin/draft/publish',
  'admin/media',
  'admin/limit',
  'admin/pause',
  'admin/collect',
  'quote',
  'begin',
  'order',
  'recover',
  'payment-action',
]);
const headers = {
  'Cache-Control': 'no-store, private',
  Vary: 'Cookie',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
// Amplify's outer Basic Authentication layer can turn an application 401 into
// a native browser challenge. Deny the expired application session without
// challenging that separate site credential or forwarding an upstream token.
const expiredSession = () =>
  Response.json({ error: 'SESSION_EXPIRED' }, { status: 403, headers });
export async function preorderRelay(
  request: Request,
  segments: string[],
  config: PreorderConfig,
) {
  try {
    if (!preorderEnabled(config))
      return Response.json(
        { error: 'PREORDER_DISABLED' },
        { status: 404, headers },
      );
    const path = segments.join('/'),
      method = request.method,
      isImage = /^image\/[0-9A-HJKMNP-TV-Z]{26}\/[0-9A-HJKMNP-TV-Z]{26}$/.test(
        path,
      );
    if (
      new URL(request.url).search ||
      !(
        (method === 'GET' && (getActions.has(path) || isImage)) ||
        (method === 'POST' && postActions.has(path))
      )
    )
      return Response.json(
        { error: 'INVALID_REQUEST' },
        { status: 400, headers },
      );
    if (
      (method === 'POST' &&
        request.headers.get('origin') !== PREORDER_ORIGIN) ||
      (request.headers.has('sec-fetch-site') &&
        request.headers.get('sec-fetch-site') !== 'same-origin')
    )
      return Response.json({ error: 'FORBIDDEN' }, { status: 403, headers });
    const session = await authorize(
      request.headers.get('cookie') ?? '',
      config,
    );
    if (session.expiresAt <= Date.now()) return expiredSession();
    let body: string | undefined;
    if (method === 'POST') {
      if (
        !/^application\/json(?:;|$)/i.test(
          request.headers.get('content-type') ?? '',
        )
      )
        return Response.json(
          { error: 'INVALID_REQUEST' },
          { status: 400, headers },
        );
      if (Number(request.headers.get('content-length') ?? 0) > 65536)
        return Response.json(
          { error: 'REQUEST_TOO_LARGE' },
          { status: 413, headers },
        );
      const reader = request.body?.getReader();
      let length = 0;
      const chunks: Uint8Array[] = [];
      if (!reader)
        return Response.json(
          { error: 'INVALID_REQUEST' },
          { status: 400, headers },
        );
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 65536) {
            await reader.cancel();
            return Response.json(
              { error: 'REQUEST_TOO_LARGE' },
              { status: 413, headers },
            );
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      body = Buffer.concat(chunks).toString('utf8');
      JSON.parse(body);
    }
    const upstream = await fetch(PREORDER_API + '/admin/preorder/' + path, {
      method,
      headers: {
        authorization: 'Bearer ' + session.token,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(28000),
    });
    if (upstream.status === 401 || session.expiresAt <= Date.now()) {
      await upstream.body?.cancel();
      return expiredSession();
    }
    const bytes = new Uint8Array(await upstream.arrayBuffer());
    if (
      bytes.length > 2097152 ||
      (isImage &&
        upstream.ok &&
        upstream.headers.get('content-type') !== 'image/webp')
    )
      throw Error('RESPONSE_INVALID');
    return new Response(bytes, {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type':
          isImage && upstream.ok ? 'image/webp' : 'application/json',
      },
    });
  } catch (e) {
    if (
      e instanceof AdminFailure &&
      ['UNAUTHENTICATED', 'EXPIRED'].includes(e.code)
    )
      return expiredSession();
    return Response.json(
      { error: e instanceof AdminFailure ? e.code : 'PREORDER_UNAVAILABLE' },
      {
        status: e instanceof AdminFailure ? 403 : 503,
        headers,
      },
    );
  }
}
