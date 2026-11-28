import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withAdminRoutes } from '../src/compatible-admin-handler';
import { fakeRepository, product, drop, dropId, productId } from './fixtures';
import type { ApiEvent } from '../src/api';
const routes = [
  'GET /admin/products',
  'GET /admin/products/{productId}',
  'GET /admin/drops',
  'PUT /admin/drops/{dropId}/draft',
];
function event(routeKey: string): ApiEvent {
  return {
    routeKey,
    pathParameters: { productId, dropId },
    requestContext: {
      requestId: 'synthetic',
      http: { method: routeKey.split(' ')[0] },
      authorizer: {
        jwt: {
          claims: {
            token_use: 'access',
            sub: 'synthetic',
            username: 'synthetic',
            'cognito:groups': ['batch-and-batter-admins'],
          },
        },
      },
    },
  };
}
test('every existing route and internal event delegates unchanged, including fenced legacy Product writes', () => {
  const sentinel = { unchanged: true };
  const context = {};
  let received: unknown;
  const handler = withAdminRoutes(
    (e, c) => {
      received = e;
      assert.equal(c, context);
      return sentinel;
    },
    () => {
      throw Error('unexpected catalog');
    },
  );
  for (const e of [
    null,
    {},
    { source: 'internal' },
    ...[
      'GET /health',
      'GET /drops/current',
      'POST /carts',
      'POST /carts/{cartId}/payment/start',
      'POST /admin/products',
      'PUT /admin/products/{productId}',
      'GET /admin/products/extra',
    ].map(event),
  ]) {
    assert.equal(handler(e, context), sentinel);
    assert.equal(received, e);
  }
});
for (const route of routes)
  test(
    route +
      ' rejects missing, wrong-token and non-admin claims before Catalog access',
    async () => {
      const h = withAdminRoutes(
        () => {
          throw Error('unexpected delegation');
        },
        () => {
          throw Error('unauthorized repository access');
        },
      );
      const e = event(route);
      delete e.requestContext.authorizer;
      assert.equal(((await h(e)) as any).statusCode, 401);
      const wrong = event(route);
      wrong.requestContext.authorizer!.jwt!.claims!.token_use = 'id';
      assert.equal(((await h(wrong)) as any).statusCode, 403);
      const denied = event(route);
      denied.requestContext.authorizer!.jwt!.claims!['cognito:groups'] = [
        'customer',
      ];
      assert.equal(((await h(denied)) as any).statusCode, 403);
    },
  );
test('four added routes reuse Catalog contracts with private no-store responses', async () => {
  let saved = false;
  const h = withAdminRoutes(
    () => {
      throw Error('unexpected delegation');
    },
    () =>
      fakeRepository({
        listProducts: async () => ({ products: [product] }),
        getProduct: async () => product,
        listDrops: async () => ({ drops: [drop] }),
        saveWeeklyDraft: async (v) => {
          saved = true;
          return { ...v.drop, status: 'DRAFT' };
        },
      }),
  );
  for (const route of routes) {
    const e = event(route);
    if (route.startsWith('PUT'))
      e.body = JSON.stringify({
        revision: drop.updatedAt,
        drop: { ...drop, status: 'DRAFT', opensAt: '2026-10-18T18:00:00.000Z' },
        products: [{ productId, priceCents: 400, inventoryTotal: 6 }],
        pickups: ['22', '23', '24'].map((day) => ({
          dropId,
          date: '2026-10-' + day,
          startTime: '12:00',
          endTime: '14:00',
          timezone: 'America/Denver',
          active: true,
        })),
      });
    const r = (await h(e)) as any;
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['cache-control'], 'no-store, private');
  }
  assert.equal(saved, true);
});

test('migrated ownership and READY records stay out of Product listing and detail', async () => {
  const { DynamoCatalogRepository } = await import('../src/repository');
  const { GetCommand, ScanCommand } = await import('@aws-sdk/lib-dynamodb');
  const { catalogKeys } = await import('../src/keys');
  const { slugKey, integrityReadyKey } =
    await import('../src/product-integrity');
  const rows = [
    { ...product, ...catalogKeys.product(productId) },
    { ...slugKey(product.slug), canonicalSlug: product.slug, productId },
    { ...integrityReadyKey, version: 1, state: 'READY' },
  ];
  const client = {
    send: async (command: unknown) => {
      if (command instanceof GetCommand)
        return {
          Item: rows.find(
            (r) =>
              r.PK === command.input.Key!.PK && r.SK === command.input.Key!.SK,
          ),
        };
      assert.ok(command instanceof ScanCommand);
      assert.equal(command.input.ConsistentRead, true);
      assert.match(command.input.FilterExpression!, /begins_with/);
      return {
        Items: rows.filter(
          (r) => r.PK.startsWith('PRODUCT#') && r.SK === 'META',
        ),
      };
    },
  };
  const repository = new DynamoCatalogRepository(client as any, 'catalog');
  const h = withAdminRoutes(
    () => {
      throw Error('unexpected');
    },
    () => repository,
  );
  const listing = JSON.parse(((await h(event(routes[0]))) as any).body);
  assert.equal(listing.products.length, 1);
  assert.equal(listing.products[0].productId, productId);
  const detail = JSON.parse(((await h(event(routes[1]))) as any).body);
  assert.equal(detail.product.slug, product.slug);
  assert.equal(rows.length, 3);
});
