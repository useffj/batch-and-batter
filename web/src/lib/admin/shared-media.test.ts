import { it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrivateImage } from '../../components/admin/private-image';
import { adminRelay, mediaRelay, mediaImageRelay } from './server';
import { sharedProductMediaEnabled } from './media-config';
import { mediaBrowserPath, type MediaTarget } from './media-contract';
import { GalleryModel, mediaClient, type Manifest } from './gallery-client';
import { transferImage, transferSharedImage } from './image-transfer';
import profile from './shared-profile.json';
vi.mock('server-only', () => ({}));
const p = '01K00000000000000000000001',
  m = '01K00000000000000000000002';
const cfg = {
  ...profile,
  STOREFRONT_API_BASE_URL: 'https://storefront.invalid/',
  ADMIN_SHARED_PRODUCT_WRITES_ENABLED: 'true',
  ADMIN_SHARED_PRODUCT_MEDIA_ENABLED: 'true',
  NODE_ENV: 'production',
  ADMIN_SESSION_KEY: '12'.repeat(32),
};
const product = {
  productId: p,
  name: 'Cookie',
  slug: 'cookie',
  description: '',
  ingredients: [],
  allergens: [],
  active: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
async function session() {
  let ownerStatus = 200,
    identityStatus = 200,
    conflict = false,
    ownerId = p;
  let manifest: Manifest = {
    version: 1,
    productId: p,
    revision: 4,
    images: [{ mediaId: m, alt: 'Cookie photograph' }],
  };
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const u = new URL(String(input));
    if (u.hostname.startsWith('cognito-idp.'))
      return Response.json({
        AuthenticationResult: {
          AccessToken: 'fixture.access.signature',
          ExpiresIn: 900,
        },
      });
    expect(init?.redirect).toBe('error');
    expect(init?.cache).toBe('no-store');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer fixture.access.signature',
    );
    if (u.pathname === '/admin/me')
      return Response.json(
        { authenticated: true, subject: 'fixture', username: 'fixture' },
        { status: identityStatus },
      );
    if (u.pathname === '/admin/products/' + p)
      return Response.json(
        { product: { ...product, productId: ownerId } },
        { status: ownerStatus },
      );
    if (u.search === '?view=image')
      return new Response(Uint8Array.of(1, 2, 3), {
        headers: { 'content-type': 'image/webp' },
      });
    if (u.pathname.endsWith('/media')) {
      if (init?.method === 'PUT') {
        const v = JSON.parse(String(init.body));
        expect(Object.keys(v).sort()).toEqual(['expectedRevision', 'images']);
        if (conflict || v.expectedRevision !== manifest.revision)
          return Response.json(
            { code: 'MEDIA_REVISION_CONFLICT' },
            { status: 409 },
          );
        manifest = {
          ...manifest,
          revision: manifest.revision + 1,
          images: v.images,
        };
      }
      return Response.json({ manifest });
    }
    return Response.json({ code: 'ASSET_NOT_FOUND' }, { status: 404 });
  });
  const login = await adminRelay(
    new Request(cfg.ADMIN_ORIGIN + '/api/admin/login', {
      method: 'POST',
      headers: { origin: cfg.ADMIN_ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'fixture', password: 'synthetic' }),
    }),
    'login',
    cfg,
    fetcher,
  );
  const cookie = login.headers
    .getSetCookie()
    .find((x) => x.startsWith('__Host-bb-admin='))!
    .split(';')[0];
  const request = (
    method = 'GET',
    body?: unknown,
    origin = cfg.ADMIN_ORIGIN,
    auth = cookie,
  ) =>
    new Request(
      cfg.ADMIN_ORIGIN + '/api/admin/shared-products/' + p + '/media',
      {
        method,
        headers: { cookie: auth, origin, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
  fetcher.mockClear();
  return {
    fetcher,
    request,
    owner: (status: number, id = p) => {
      ownerStatus = status;
      ownerId = id;
    },
    identity: (status: number) => {
      identityStatus = status;
    },
    conflict: () => {
      conflict = true;
    },
  };
}
it('requires explicit shared photography opt-in and the exact accepted restricted profile', async () => {
  expect(sharedProductMediaEnabled(cfg)).toBe(true);
  for (const name of [
    ...Object.keys(profile),
    'STOREFRONT_API_BASE_URL',
    'ADMIN_SHARED_PRODUCT_WRITES_ENABLED',
    'ADMIN_SHARED_PRODUCT_MEDIA_ENABLED',
  ]) {
    const c = { ...cfg, [name]: 'wrong' };
    expect(sharedProductMediaEnabled(c)).toBe(false);
    const fetcher = vi.fn<typeof fetch>();
    expect(
      (
        await mediaRelay(
          new Request(cfg.ADMIN_ORIGIN),
          { productId: p, kind: 'manifest' },
          c,
          fetcher,
          'shared',
        )
      ).status,
    ).toBe(405);
    expect(
      (
        await mediaImageRelay(
          new Request(cfg.ADMIN_ORIGIN),
          p,
          m,
          c,
          fetcher,
          'shared',
        )
      ).status,
    ).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
  }
});
it('keeps identical Product IDs in the two catalogs on independent APIs including image delivery', async () => {
  const s = await session();
  for (const scope of ['shared', 'isolated'] as const) {
    s.fetcher.mockClear();
    expect(
      (
        await mediaRelay(
          s.request(),
          { productId: p, kind: 'manifest' },
          cfg,
          s.fetcher,
          scope,
        )
      ).status,
    ).toBe(200);
    const image = await mediaImageRelay(
      s.request(),
      p,
      m,
      cfg,
      s.fetcher,
      scope,
    );
    expect(image.status).toBe(200);
    expect(image.headers.get('cache-control')).toBe('no-store, private');
    expect(image.headers.get('location')).toBeNull();
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(
      Uint8Array.of(1, 2, 3),
    );
    const base =
      scope === 'shared'
        ? cfg.ADMIN_API_BASE_URL
        : cfg.ADMIN_MEDIA_API_BASE_URL;
    expect(s.fetcher.mock.calls.map(([u]) => String(u))).toEqual([
      base + '/admin/me',
      base + '/admin/products/' + p,
      base + '/admin/products/' + p + '/media',
      base + '/admin/me',
      base + '/admin/products/' + p,
      base + '/admin/products/' + p + '/media/assets/' + m + '?view=image',
    ]);
  }
});
it.each([404, 503])(
  'does not fall back to isolated media when the shared Product lookup returns %s',
  async (status) => {
    const s = await session();
    s.owner(status);
    expect(
      (
        await mediaRelay(
          s.request(),
          { productId: p, kind: 'manifest' },
          cfg,
          s.fetcher,
          'shared',
        )
      ).status,
    ).toBe(status === 404 ? 404 : 502);
    expect(
      s.fetcher.mock.calls.every(([u]) =>
        String(u).startsWith(cfg.ADMIN_API_BASE_URL),
      ),
    ).toBe(true);
    expect(
      s.fetcher.mock.calls.some(([u]) => String(u).endsWith('/media')),
    ).toBe(false);
  },
);
it('rejects mismatched Product identity, missing login, nonadmin and cross-origin writes before media access', async () => {
  const s = await session();
  const target: MediaTarget = { productId: p, kind: 'manifest' };
  expect(
    (
      await mediaRelay(
        s.request('GET', undefined, undefined, ''),
        target,
        cfg,
        s.fetcher,
        'shared',
      )
    ).status,
  ).toBe(401);
  expect(s.fetcher).not.toHaveBeenCalled();
  expect(
    (
      await mediaRelay(
        s.request('PUT', {}, 'https://foreign.invalid'),
        target,
        cfg,
        s.fetcher,
        'shared',
      )
    ).status,
  ).toBe(403);
  expect(s.fetcher).not.toHaveBeenCalled();
  s.owner(200, m);
  expect(
    (await mediaRelay(s.request(), target, cfg, s.fetcher, 'shared')).status,
  ).toBe(502);
  s.identity(403);
  s.fetcher.mockClear();
  expect(
    (await mediaRelay(s.request(), target, cfg, s.fetcher, 'shared')).status,
  ).toBe(403);
  expect(s.fetcher).toHaveBeenCalledTimes(1);
});
it('loads, saves and reads back shared gallery revisions through the client and relay; stale edits remain blocked', async () => {
  const s = await session();
  const transport: typeof fetch = async (url, init) => {
    expect(String(url)).toBe('/api/admin/shared-products/' + p + '/media');
    return mediaRelay(
      s.request(
        init?.method,
        init?.body ? JSON.parse(String(init.body)) : undefined,
      ),
      { productId: p, kind: 'manifest' },
      cfg,
      s.fetcher,
      'shared',
    );
  };
  const model = new GalleryModel(p, mediaClient(transport, false, 'shared'));
  await model.load();
  expect(model.snapshot().manifest?.revision).toBe(4);
  model.edit([{ mediaId: m, alt: 'Chocolate chip cookie on parchment' }]);
  await model.save();
  expect(model.snapshot().manifest?.revision).toBe(5);
  expect(model.snapshot().message).toBe('Gallery saved.');
  expect(model.dirty).toBe(false);
  await model.load();
  expect(model.snapshot().draft[0].alt).toBe(
    'Chocolate chip cookie on parchment',
  );
  s.conflict();
  model.edit([{ mediaId: m, alt: 'Retained unsaved description' }]);
  await model.save();
  expect(model.snapshot().blocked).toBe(true);
  expect(model.snapshot().draft[0].alt).toBe('Retained unsaved description');
  const calls = s.fetcher.mock.calls.length;
  await model.save();
  expect(s.fetcher).toHaveBeenCalledTimes(calls);
});
it('uses the shared namespace for every upload, discovery and preview without changing existing URLs', () => {
  const targets: MediaTarget[] = [
    { productId: p, kind: 'manifest' },
    { productId: p, kind: 'ready', after: p + '.' + m },
    { productId: p, kind: 'uploads' },
    { productId: p, kind: 'status', itemId: 'a'.repeat(64) },
    { productId: p, kind: 'complete', itemId: 'a'.repeat(64) },
    { productId: p, kind: 'asset', itemId: m },
  ];
  for (const target of targets) {
    const method = ['uploads', 'complete'].includes(target.kind)
      ? 'POST'
      : 'GET';
    expect(mediaBrowserPath(target, method, 'shared')).toBe(
      mediaBrowserPath(target, method).replace(
        '/products/',
        '/shared-products/',
      ),
    );
  }
  const html = renderToStaticMarkup(
    createElement(PrivateImage, {
      productId: p,
      mediaId: m,
      alt: 'Cookie',
      scope: 'shared',
    }),
  );
  expect(html).toContain(
    '/api/admin/shared-products/' + p + '/media/assets/' + m + '/image',
  );
  expect(html).not.toContain('/_next/image');
});
it('shared image transfer accepts only its dedicated bucket and never sends credentials or retries', async () => {
  const file = new File(['synthetic'], 'cookie.png', { type: 'image/png' });
  const checksum = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest('SHA-256', await file.arrayBuffer()),
      ),
    ),
  );
  const bucket = 'batch-and-batter-dev-product-media-302154194958-us-east-2';
  const authorization = {
    url: `https://${bucket}.s3.us-east-2.amazonaws.com/`,
    expiresAt: Date.now() + 60000,
    fields: {
      bucket,
      key: `staging/products/${p}/${'a'.repeat(64)}/source`,
      'Content-Type': file.type,
      'x-amz-checksum-sha256': checksum,
    },
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetcher);
  try {
    await expect(transferImage(file, authorization)).rejects.toThrow();
    const isolated =
      'batch-and-batter-dev-isolated-media-302154194958-us-east-2';
    await expect(
      transferSharedImage(file, {
        ...authorization,
        url: `https://${isolated}.s3.us-east-2.amazonaws.com/`,
        fields: { ...authorization.fields, bucket: isolated },
      }),
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    await transferSharedImage(file, authorization);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
