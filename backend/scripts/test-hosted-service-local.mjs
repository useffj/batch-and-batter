import assert from 'node:assert/strict';
import { integratedStore } from './integrated-preorder-store.mjs';
import { HostedPreorderService } from '../dist/src/preorder-hosted-service.js';
import { hostedNames } from '../dist/src/preorder-hosted-config.js';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
const store = await integratedStore();
let checks = 0;
try {
  const map = (value) => {
    if (Array.isArray(value)) return value.map(map);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          k === 'TableName'
            ? ({
                [hostedNames.catalog]: store.catalog,
                [hostedNames.commerce]: store.commerce,
              }[v] ?? v)
            : map(v),
        ]),
      );
    return value;
  };
  const localDb = {
    send: (command) =>
      store.db.send(new command.constructor(map(command.input))),
  };
  const calls = [];
  const service = new HostedPreorderService(
    localDb,
    'local-owner',
    async (action, body) => {
      calls.push({ action, body });
      return { delegated: true };
    },
    () => store.now,
  );
  let state = await service.request('admin/state');
  assert.equal(state.draft, null);
  assert.equal(state.menu, null);
  assert.equal(state.products.length, 3);
  assert(state.products.every((p) => p.photos.length === 1));
  checks++;
  let d = await service.request('admin/draft/new', {});
  assert.equal(d.capacity, 96);
  assert.equal(d.monday, '2026-11-30');
  assert.deepEqual(await service.request('admin/draft/new', {}), d);
  checks++;
  d = await service.request('admin/draft/save', {
    draft: {
      ...d,
      revision: 2,
      lines: state.products.map((p) => ({
        productId: p.productId,
        priceCents: 600,
      })),
    },
    expectedRevision: 1,
  });
  const menu = await service.request('admin/draft/preview', {
    menuId: d.menuId,
  });
  assert.equal(menu.products.length, 3);
  assert(menu.products.every((p) => p.photos.length === 1));
  checks++;
  await service.request('admin/draft/publish', {
    menuId: d.menuId,
    revision: d.revision,
  });
  const registry = (
    await store.db.send(
      new GetCommand({
        TableName: store.catalog,
        Key: { PK: 'PREORDER_REGISTRY#V1', SK: d.menuId },
        ConsistentRead: true,
      }),
    )
  ).Item;
  assert.equal(registry.menuId, d.menuId);
  checks++;
  state = await service.request('admin/state');
  assert.equal(state.capacity.remaining, 96);
  assert.equal(state.status, 'OPEN');
  assert.equal(state.draft.state, 'PUBLISHED');
  assert.equal(state.report.paidOrders, 0);
  assert.equal(state.report.cookies, 0);
  checks++;
  await service.request('admin/pause', {
    menuId: d.menuId,
    revision: state.capacity.revision,
    paused: true,
  });
  assert.equal((await service.request('shop')).status, 'PAUSED');
  checks++;
  const restarted = new HostedPreorderService(
    localDb,
    'local-owner',
    async () => {},
    () => store.now,
  );
  assert.equal((await restarted.request('admin/state')).draft.menuId, d.menuId);
  checks++;
  const next = await service.request('admin/draft/new', {});
  assert.notEqual(next.menuId, d.menuId);
  assert.equal(next.monday, '2026-12-07');
  assert.equal(
    (await restarted.request('admin/state')).draft.menuId,
    next.menuId,
  );
  checks++;
  const before = await store.menus.draft(d.menuId);
  await assert.rejects(
    () =>
      service.request('admin/draft/save', {
        draft: { ...next, menuId: d.menuId, revision: 2 },
        expectedRevision: 1,
      }),
    /DRAFT_NOT_CURRENT/,
  );
  assert.deepEqual(await store.menus.draft(d.menuId), before);
  checks++;
  await service.request('payment-action', { example: 'original-capability' });
  assert.equal(calls[0].action, 'payment-action');
  assert.deepEqual(calls[0].body, { example: 'original-capability' });
  checks++;
  assert.match(await service.request('admin/csv'), /Flavor/);
  checks++;
  console.log(
    JSON.stringify({
      passed: checks,
      description:
        'Hosted service routes with real local Product/Media/Menu repositories; no AWS or provider calls',
    }),
  );
} finally {
  await store.close();
}
