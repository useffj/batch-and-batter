// Real repositories and image processor, disposable DynamoDB Local, simulated money only.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import {
  integratedStore,
  localAdminClaims,
} from './integrated-preorder-store.mjs';
import { PreorderPayments } from '../dist/src/preorder-payments.js';
import { LocalPreorderProvider } from './local-preorder-provider.mjs';
const s = await integratedStore();
let checks = 0;
const check = async (name, action) => {
  await action();
  checks++;
  console.log('PASS ' + name);
};
const retry = async (fn) => {
  for (let i = 0; i < 20; i++) {
    try {
      return await fn();
    } catch (e) {
      if (
        ![
          'TransactionCanceledException',
          'TransactionConflictException',
          'ConditionalCheckFailedException',
        ].includes(e.name)
      )
        throw e;
      await new Promise((r) => setTimeout(r, 20 + i * 10));
    }
  }
  throw Error('Concurrent retries exhausted');
};
try {
  let state = await s.request('admin/state');
  const products = state.products,
    first = products[0],
    second = products[1];
  await check(
    'shared Product editing uses stable identity and optimistic revision',
    async () => {
      const { product } = await s.productRequest(
        '/api/admin/products/' + first.productId,
        'PUT',
        {
          ...Object.fromEntries(
            [
              'name',
              'slug',
              'description',
              'ingredients',
              'allergens',
              'active',
            ].map((k) => [k, first[k]]),
          ),
          description: 'Local acceptance recipe with golden edges.',
          revision: first.updatedAt,
        },
      );
      assert.equal(product.productId, first.productId);
      assert.equal(
        product.description,
        'Local acceptance recipe with golden edges.',
      );
      await assert.rejects(() =>
        s.productRequest('/api/admin/products/' + first.productId, 'PUT', {
          name: first.name,
          slug: first.slug,
          description: 'Stale edit',
          ingredients: first.ingredients,
          allergens: first.allergens,
          active: true,
          revision: first.updatedAt,
        }),
      );
    },
  );
  await check(
    'upload, replace, arrange and primary photos belong to actual Product',
    async () => {
      const bytes = await readFile(
        new URL('../../web/preview/preorder/cookies.png', import.meta.url),
      );
      const before = await s.media.manifest(first.productId);
      const replacement = await s.attach(
        first.productId,
        bytes,
        'Illustrative replacement photograph; not actual bakery photography.',
      );
      const added = await s.media.manifest(first.productId);
      assert.equal(added.images.length, 2);
      await s.mediaRequest(
        { productId: first.productId, kind: 'manifest' },
        'PUT',
        {
          expectedRevision: added.revision,
          images: [added.images[1], added.images[0]],
        },
      );
      const ordered = await s.media.manifest(first.productId);
      assert.equal(ordered.images[0].mediaId, replacement);
      await assert.rejects(() =>
        s.mediaRequest(
          { productId: second.productId, kind: 'manifest' },
          'PUT',
          {
            expectedRevision: state.products[1].photos.length ? 1 : 0,
            images: [ordered.images[0]],
          },
        ),
      );
      await assert.rejects(() =>
        s.mediaRequest(
          { productId: first.productId, kind: 'manifest' },
          'PUT',
          { expectedRevision: before.revision, images: before.images },
        ),
      );
      await s.mediaRequest(
        { productId: first.productId, kind: 'manifest' },
        'PUT',
        { expectedRevision: ordered.revision, images: [ordered.images[0]] },
      );
      assert.equal((await s.media.manifest(first.productId)).images.length, 1);
    },
  );
  await check(
    'admin authorization denies missing and non-administrator identities',
    async () => {
      await assert.rejects(
        () => s.request('admin/state', {}, null),
        (e) => e.status === 401,
      );
      await assert.rejects(
        () =>
          s.request(
            'admin/draft/publish',
            {},
            { ...localAdminClaims, 'cognito:groups': [] },
          ),
        (e) => e.status === 403,
      );
    },
  );
  let d = state.draft,
    menu;
  await check(
    'menu requires 3–5 flavors; preview does not publish; default is 96 aggregate cookies',
    async () => {
      assert.equal(d.capacity, 96);
      await assert.rejects(() => s.menus.preview(d.menuId), /SELECT_THREE/);
      d = await s.menus.save(
        {
          ...d,
          revision: d.revision + 1,
          lines: products.map((p, i) => ({
            productId: p.productId,
            priceCents: 600 + i * 50,
          })),
        },
        d.revision,
      );
      const preview = await s.menus.preview(d.menuId);
      assert.equal(preview.products.length, 3);
      assert.equal(await s.menus.current(), undefined);
      assert.equal(preview.closesAt, '2026-12-03T04:00:00.000Z');
      assert.equal(preview.pickups[0].date, '2026-12-04');
      assert.equal(preview.pickups[1].date, '2026-12-05');
      await assert.rejects(
        () => s.menus.publish(d.menuId, d.revision - 1),
        /REVISION_CONFLICT/,
      );
      menu = await s.menus.publish(d.menuId, d.revision);
      assert.equal(menu.products[0].productId, first.productId);
      assert.equal(
        menu.products[0].description,
        'Local acceptance recipe with golden edges.',
      );
      assert.deepEqual(await s.menus.publish(d.menuId, d.revision), menu);
      await assert.rejects(
        () => s.menus.save({ ...d, revision: d.revision + 1 }, d.revision),
        /MENU_ALREADY_PUBLISHED/,
      );
    },
  );
  const input = async (quantity = 3, day = 0, product = 0) => {
    const bag = {
      menuId: menu.menuId,
      checkoutId: randomUUID(),
      items: [{ productId: products[product].productId, quantity }],
    };
    const pickupDate = menu.pickups[day].date;
    const q = await s.request('quote', { bag, pickupDate });
    return {
      bag,
      pickupDate,
      quoteId: q.quoteId,
      customer: {
        name: 'Local Test Baker',
        email: 'local@example.test',
        phone: '+13035550100',
        smsTransactionalConsent: false,
      },
      accessToken: randomBytes(32).toString('hex'),
    };
  };
  const pay = async (o, outcome = 'SUCCEEDED') => {
    const raw = await s.orders.order(menu.menuId, o.orderId);
    await s.provider.transition(raw.intentId, outcome);
    return retry(() => s.payments.reconcile(menu.menuId, o.orderId));
  };
  let paid, paidInput;
  await check(
    'bags/quotes hold no capacity; authoritative pricing rejects stale totals',
    async () => {
      const before = await s.orders.capacity(menu.menuId);
      paidInput = await input(24);
      assert.deepEqual(await s.orders.capacity(menu.menuId), before);
      await assert.rejects(
        () => s.request('begin', { ...paidInput, quoteId: '0'.repeat(64) }),
        /QUOTE_STALE/,
      );
    },
  );
  await check(
    'concurrent replay creates one order and one payment intent; 24-cookie order is supported',
    async () => {
      const results = await Promise.all(
        Array.from({ length: 12 }, () => s.request('begin', paidInput)),
      );
      assert.equal(new Set(results.map((r) => r.orderId)).size, 1);
      paid = results[0];
      assert.equal((await s.orders.capacity(menu.menuId)).pending, 24);
      const raw = await s.orders.order(menu.menuId, paid.orderId);
      assert.equal((await s.provider.row(raw.intentId)).createCount, 1);
      await assert.rejects(
        () =>
          s.request('begin', {
            ...paidInput,
            customer: { ...paidInput.customer, name: 'Changed' },
          }),
        /IDEMPOTENCY_CONFLICT/,
      );
    },
  );
  await check(
    'unresolved payments are excluded from production and order capabilities isolate contact details',
    async () => {
      assert.equal((await s.request('admin/state')).report.cookies, 0);
      await assert.rejects(
        () =>
          s.request('order', {
            menuId: menu.menuId,
            orderId: paid.orderId,
            accessToken: 'f'.repeat(64),
          }),
        /ORDER_UNAVAILABLE/,
      );
      const shop = await s.request('shop');
      assert(!('capacity' in shop));
      assert(!JSON.stringify(shop).includes('local@example.test'));
      await assert.rejects(
        () =>
          s.orders.collect(
            menu.menuId,
            paid.orderId,
            randomUUID(),
            'local-owner',
          ),
        /ORDER_NOT_PAID/,
      );
    },
  );
  await check(
    'paid order confirms once, captures once and produces exact totals/pickup instructions',
    async () => {
      paid = await pay(paid);
      assert.equal(paid.state, 'PAID');
      await Promise.all(
        Array.from({ length: 8 }, () =>
          retry(() => s.payments.reconcile(menu.menuId, paid.orderId)),
        ),
      );
      const confirmation = await s.orders.confirmation(
        menu.menuId,
        paid.orderId,
      );
      assert.match(confirmation.text, /2026-12-04/);
      assert.match(confirmation.text, /Illustrative Denver pickup point/);
      const r = (await s.request('admin/state')).report;
      assert.equal(r.cookies, 24);
      assert.equal(r.paidOrders, 1);
      assert.equal(r.salesCents, 14400);
      assert.equal(r.pickups[0].cookies, 24);
      assert.equal((await s.provider.row(paid.intentId)).captureCount, 1);
      assert.equal((await s.orders.capacity(menu.menuId)).paid, 24);
      assert.match(
        await s.request('admin/csv'),
        /"Chocolate chunk","2026-12-04","24"/,
      );
    },
  );
  await check(
    'pickup completion is paid-only and idempotent without changing production',
    async () => {
      const a = await s.orders.collect(
        menu.menuId,
        paid.orderId,
        randomUUID(),
        'local-owner',
      );
      const b = await s.orders.collect(
        menu.menuId,
        paid.orderId,
        randomUUID(),
        'local-owner',
      );
      assert.deepEqual(a, b);
      assert.equal(b.status, 'PICKED_UP');
      assert.equal((await s.request('admin/state')).report.cookies, 24);
    },
  );
  await check(
    'lost provider response recovers durably without another payment across coordinator restart',
    async () => {
      const i = await input(3, 1, 1);
      s.provider.loseCreateOnce = true;
      const o = await s.request('begin', i);
      assert.equal(o.state, 'PENDING');
      assert.equal(
        (await s.orders.order(menu.menuId, o.orderId)).intentId,
        undefined,
      );
      const provider = new LocalPreorderProvider(s.db, s.commerce, () => s.now);
      const payments = new PreorderPayments(
        s.orders,
        s.db,
        s.commerce,
        provider,
        () => s.now,
      );
      const recovered = await payments.continue(menu.menuId, o.orderId);
      assert(recovered.intentId);
      await provider.transition(recovered.intentId, 'SUCCEEDED');
      await payments.reconcile(menu.menuId, o.orderId);
      assert.equal((await provider.row(recovered.intentId)).createCount, 1);
      assert.equal((await provider.row(recovered.intentId)).captureCount, 1);
      const report = (await s.request('admin/state')).report;
      assert.equal(report.cookies, 27);
      assert.equal(report.pickups[1].cookies, 3);
    },
  );
  await check(
    'failed payment releases capacity; retry with new checkout succeeds',
    async () => {
      const i = await input(2),
        o = await s.request('begin', i);
      assert.equal((await pay(o, 'CANCELED')).state, 'RELEASED');
      const replay = await s.request('begin', i);
      assert.equal(replay.state, 'RELEASED');
      assert.equal((await s.request('admin/state')).report.cookies, 27);
      const retryOrder = await s.request('begin', await input(2));
      assert.notEqual(retryOrder.orderId, o.orderId);
      await pay(retryOrder, 'CANCELED');
    },
  );
  await check(
    'manual pause persists through capacity changes; resume restores admission',
    async () => {
      let c = await s.orders.capacity(menu.menuId);
      c = await s.orders.setPaused(menu.menuId, c.revision, true);
      await assert.rejects(
        async () => s.request('begin', await input(1)),
        /PAUSED/,
      );
      c = await s.orders.setLimit(menu.menuId, c.revision, 100);
      assert.equal(c.paused, true);
      c = await s.orders.setPaused(menu.menuId, c.revision, false);
      assert.equal(c.paused, false);
      await assert.rejects(() =>
        s.orders.setLimit(menu.menuId, c.revision, 26),
      );
      await s.orders.setLimit(menu.menuId, c.revision, 96);
    },
  );
  await check(
    'concurrent last-capacity checkouts cannot oversell; fully booked is derived from aggregate paid total',
    async () => {
      const inputs = await Promise.all(
        Array.from({ length: 16 }, () => input(3, 1, 2)),
      );
      let c = await s.orders.capacity(menu.menuId);
      await s.orders.setLimit(menu.menuId, c.revision, 39);
      const attempts = await Promise.allSettled(
        inputs.map((i) => s.request('begin', i)),
      );
      const accepted = attempts
        .filter((r) => r.status === 'fulfilled')
        .map((r) => r.value);
      assert.equal(accepted.length, 4);
      c = await s.orders.capacity(menu.menuId);
      assert.equal(c.paid + c.pending + c.retained, 39);
      assert.equal((await s.request('shop')).status, 'PAYMENTS_PENDING');
      for (const o of accepted) await pay(o);
      assert.equal((await s.request('shop')).status, 'FULLY_BOOKED');
      assert.equal((await s.request('admin/state')).report.cookies, 39);
      c = await s.orders.capacity(menu.menuId);
      await s.orders.setLimit(menu.menuId, c.revision, 96);
    },
  );
  let delayed, late, never;
  await check(
    'deadline rejects new orders and capacity increases never reopen a closed week',
    async () => {
      delayed = await s.request('begin', await input(2));
      late = await s.request('begin', await input(2));
      never = await s.orders.begin(await input(2));
      const delayedRaw = await s.orders.order(menu.menuId, delayed.orderId);
      s.setNow(Date.parse(menu.closesAt) - 1);
      await s.provider.transition(delayedRaw.intentId, 'SUCCEEDED');
      s.setNow(Date.parse(menu.closesAt));
      await assert.rejects(
        async () => s.request('begin', await input(1)),
        /CLOSED/,
      );
      let c = await s.orders.capacity(menu.menuId);
      c = await s.orders.setLimit(menu.menuId, c.revision, 120);
      await s.orders.setPaused(menu.menuId, c.revision, false);
      assert.equal((await s.request('shop')).status, 'CLOSED');
    },
  );
  await check(
    'delayed webhook uses completion timestamp; never-dispatched checkout expires safely',
    async () => {
      assert.equal(
        (await s.payments.reconcile(menu.menuId, delayed.orderId)).state,
        'PAID',
      );
      assert.equal(
        (await s.payments.continue(menu.menuId, never.orderId)).state,
        'RELEASED',
      );
      assert.equal((await s.request('admin/state')).report.cookies, 41);
    },
  );
  await check(
    'late payment stays out of production; uncertain refund holds capacity until confirmed exactly once',
    async () => {
      s.provider.refundUnavailable = true;
      const result = await pay(late);
      assert.equal(result.state, 'REFUND_REQUIRED');
      assert.equal((await s.request('admin/state')).report.cookies, 41);
      assert.equal((await s.orders.capacity(menu.menuId)).pending, 2);
      s.provider.refundUnavailable = false;
      assert.equal(
        (await s.payments.reconcile(menu.menuId, late.orderId)).state,
        'REFUNDED',
      );
      await s.payments.reconcile(menu.menuId, late.orderId);
      const raw = await s.orders.order(menu.menuId, late.orderId);
      assert.equal((await s.provider.row(raw.intentId)).refundCount, 1);
      assert.equal((await s.orders.capacity(menu.menuId)).pending, 0);
    },
  );
  await check(
    'published photo snapshot survives replacement and next week carries adjustable capacity',
    async () => {
      const p = menu.products[0];
      const bytes = await readFile(
        new URL('../../web/preview/preorder/cookies.png', import.meta.url),
      );
      const newPhoto = await s.attach(
        p.productId,
        bytes,
        'Illustrative photo for a future menu.',
      );
      const manifest = await s.media.manifest(p.productId);
      await s.mediaRequest(
        { productId: p.productId, kind: 'manifest' },
        'PUT',
        {
          expectedRevision: manifest.revision,
          images: manifest.images.filter((i) => i.mediaId === newPhoto),
        },
      );
      assert.equal(
        (await s.media.asset(p.productId, p.photos[0].mediaId)).state,
        'RETIRED',
      );
      assert.deepEqual(
        (await s.orders.menu(menu.menuId)).products[0].photos,
        p.photos,
      );
      assert(
        (await s.image(p.productId, p.photos[0].mediaId, menu.menuId)).bytes
          .length > 0,
      );
      const d2 = await s.makeDraft();
      assert.equal(d2.capacity, 120);
      assert.equal(d2.monday, '2026-12-07');
    },
  );
  await check(
    'one confirmation per paid order and no confirmation for failures or late payments',
    async () => {
      const rows = (
        await s.db.send(
          new ScanCommand({ TableName: s.commerce, ConsistentRead: true }),
        )
      ).Items;
      const all = await s.orders.orders(menu.menuId);
      const paidOrders = all.filter((o) => o.state === 'PAID');
      assert.equal(
        rows.filter((r) => r.SK.startsWith('CONFIRMATION#')).length,
        paidOrders.length,
      );
      for (const o of all.filter((o) => o.state !== 'PAID'))
        assert.equal(
          await s.orders.confirmation(menu.menuId, o.orderId),
          undefined,
        );
      assert.equal((await s.request('admin/state')).report.paidOrders, 7);
    },
  );
  await check(
    'expired ambiguous provider commands never create a replacement charge or release capacity',
    async () => {
      s.setNow(Date.parse('2026-12-01T18:00:00Z'));
      let creates = 0;
      const ambiguous = {
        find: async () => undefined,
        create: async () => {
          creates++;
          throw Error('Network outcome unknown');
        },
        retrieve: async () => {
          throw Error('Provider unavailable');
        },
        refund: async () => {
          throw Error('Provider unavailable');
        },
      };
      const coordinator = new PreorderPayments(
        s.orders,
        s.db,
        s.commerce,
        ambiguous,
        () => s.now,
      );
      const order = await coordinator.start(await input(1));
      assert.equal(order.state, 'PENDING');
      s.setNow(s.now + 23.5 * 3600000);
      assert.equal(
        (await coordinator.continue(menu.menuId, order.orderId)).state,
        'PENDING',
      );
      s.setNow(Date.parse(menu.closesAt) + 1);
      assert.equal(
        (await coordinator.continue(menu.menuId, order.orderId)).state,
        'PENDING',
      );
      assert.equal(creates, 1);
      assert.equal((await s.orders.capacity(menu.menuId)).pending, 1);
      assert.equal((await s.request('admin/state')).report.cookies, 41);
    },
  );
  console.log(
    JSON.stringify(
      { checks, finalReport: (await s.request('admin/state')).report },
      null,
      2,
    ),
  );
} finally {
  await s.close();
  console.log('CLEANUP disposable local tables removed');
}
