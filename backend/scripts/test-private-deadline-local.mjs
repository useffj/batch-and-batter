// Disposable loopback database, real Date.now and a short real wait. No AWS,
// Stripe, SES, system-clock mutation or deployed clock override.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { integratedStore } from './integrated-preorder-store.mjs';
import { HostedPreorderService } from '../dist/src/preorder-hosted-service.js';
import { hostedNames, devPricing } from '../dist/src/preorder-hosted-config.js';
import { PreorderRepository } from '../dist/src/preorder-repository.js';
import { PreorderPayments } from '../dist/src/preorder-payments.js';
import { PreorderControl, controlKey } from '../dist/src/preorder-control.js';
import { parsePreorderMenu } from '../dist/src/preorder-acceptance.js';
import {
  quote,
  localParts,
  dayAfter,
  menuSchema,
} from '../dist/src/preorder-domain.js';
import { generateUlid } from '../dist/src/ulid.js';
const store = await integratedStore();
let checks = 0;
try {
  const today = localParts(new Date().toISOString()).date;
  const weekday = new Date(today + 'T12:00:00Z').getUTCDay();
  assert(
    [0, 1, 2, 3].includes(weekday),
    'Run this short real-clock acceptance Sunday–Wednesday',
  );
  const started = Date.now();
  const schedule = {
    kind: 'PRIVATE_ACCEPTANCE',
    runId: randomUUID(),
    menuId: generateUlid(),
    monday: dayAfter(today, weekday === 0 ? 1 : 1 - weekday),
    opensAt: new Date(started - 1000).toISOString(),
    closesAt: new Date(
      Math.floor((started + 10000) / 1000) * 1000,
    ).toISOString(),
  };
  const subject = randomUUID(),
    recipient = 'local@example.invalid';
  const map = (v) =>
    Array.isArray(v)
      ? v.map(map)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v).map(([k, x]) => [
              k,
              k === 'TableName'
                ? ({
                    [hostedNames.catalog]: store.catalog,
                    [hostedNames.commerce]: store.commerce,
                  }[x] ?? x)
                : map(x),
            ]),
          )
        : v;
  const localDb = {
    send: (command) =>
      store.db.send(new command.constructor(map(command.input))),
  };
  const service = new HostedPreorderService(
    localDb,
    subject,
    async () => {
      throw Error('Unexpected provider dispatch');
    },
    Date.now,
    schedule,
  );
  const state = await service.request('admin/state');
  let d = await service.request('admin/draft/new');
  assert.equal(d.menuId, schedule.menuId);
  await assert.rejects(
    () =>
      service.request('admin/draft/save', {
        draft: { ...d, monday: dayAfter(d.monday, 7), revision: 2 },
        expectedRevision: 1,
      }),
    /PRIVATE_MENU_SCOPE_MISMATCH/,
  );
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
  const preview = await service.request('admin/draft/preview', {
    menuId: d.menuId,
  });
  const menu = await service.request('admin/draft/publish', {
    menuId: d.menuId,
    revision: d.revision,
  });
  assert.deepEqual(menu, preview);
  assert.equal(menu.closesAt, schedule.closesAt);
  assert.throws(() => menuSchema.parse(menu));
  checks++;
  await assert.rejects(
    () => service.request('admin/draft/new'),
    /PRIVATE_MENU_ALREADY_PUBLISHED/,
  );
  checks++;
  const gate = {
    ...controlKey,
    version: 1,
    revision: 1,
    enabled: true,
    runId: schedule.runId,
    menuId: schedule.menuId,
    subject,
    recipient,
    opensAt: schedule.opensAt,
    validUntil: new Date(started + 60000).toISOString(),
    pricingPolicy: devPricing.policyId,
  };
  await store.db.send(
    new PutCommand({ TableName: store.commerce, Item: gate }),
  );
  const control = new PreorderControl(
    store.db,
    store.commerce,
    Date.now,
    schedule,
  );
  const options = {
    parseMenu: (v) => parsePreorderMenu(v, schedule),
    admission: (m, e) => control.admission(m, e, subject),
  };
  const orders = new PreorderRepository(
    store.db,
    store.catalog,
    store.commerce,
    devPricing,
    Date.now,
    options,
  );
  const input = () => {
    const bag = {
      menuId: menu.menuId,
      checkoutId: randomUUID(),
      items: [{ productId: menu.products[0].productId, quantity: 1 }],
    };
    const q = quote(menu, bag, menu.pickups[0].date, devPricing);
    assert.equal(q.closesAt, schedule.closesAt);
    return {
      bag,
      pickupDate: menu.pickups[0].date,
      quoteId: q.quoteId,
      customer: {
        name: 'Local owner',
        email: recipient,
        phone: '+13035550100',
        smsTransactionalConsent: false,
      },
      accessToken: randomBytes(32).toString('hex'),
    };
  };
  const first = input();
  const pending = await orders.begin(first);
  assert.equal((await orders.capacity(menu.menuId)).pending, 1);
  checks++;
  const racing = new PreorderRepository(
    store.db,
    store.catalog,
    store.commerce,
    devPricing,
    Date.now,
    {
      ...options,
      admission: async (m, e) => {
        const checks = await options.admission(m, e);
        await new Promise((r) =>
          setTimeout(
            r,
            Math.max(0, Date.parse(schedule.closesAt) - Date.now() + 50),
          ),
        );
        return checks;
      },
    },
  );
  await assert.rejects(() => racing.begin(input()), /CLOSED/);
  assert.equal((await orders.capacity(menu.menuId)).pending, 1);
  checks++;
  assert(
    await control.permits(menu.menuId, recipient, subject),
    'Admission gate remains open to distinguish the menu deadline',
  );
  assert.equal((await service.request('shop')).status, 'CLOSED');
  const before = await orders.capacity(menu.menuId);
  await assert.rejects(() => orders.begin(input()), /CLOSED/);
  assert.deepEqual(await orders.capacity(menu.menuId), before);
  checks++;
  let providerCreates = 0;
  const payments = new PreorderPayments(orders, store.db, store.commerce, {
    find: async () => undefined,
    create: async () => {
      providerCreates++;
      throw Error('must not dispatch');
    },
    retrieve: async () => {
      throw Error('no intent');
    },
    refund: async () => {
      throw Error('no charge');
    },
  });
  await assert.rejects(() => payments.start(input()), /CLOSED/);
  assert.equal(
    (await payments.continue(menu.menuId, pending.orderId)).state,
    'RELEASED',
  );
  assert.equal(providerCreates, 0);
  assert.equal((await orders.capacity(menu.menuId)).pending, 0);
  checks++;
  assert.equal((await payments.start(first)).state, 'RELEASED');
  assert.equal(providerCreates, 0);
  checks++;
  let capacity = await orders.capacity(menu.menuId);
  capacity = await orders.setPaused(menu.menuId, capacity.revision, true);
  capacity = await orders.setLimit(menu.menuId, capacity.revision, 144);
  await orders.setPaused(menu.menuId, capacity.revision, false);
  assert.equal((await service.request('shop')).status, 'CLOSED');
  checks++;
  await store.db.send(
    new PutCommand({
      TableName: store.commerce,
      Item: { ...gate, revision: 2, runId: randomUUID() },
    }),
  );
  assert.equal(
    await control.permits(menu.menuId, recipient, subject),
    undefined,
  );
  checks++;
  console.log(
    JSON.stringify({
      passed: checks,
      realClock: true,
      opensAt: schedule.opensAt,
      closesAt: schedule.closesAt,
      observedAfter: new Date().toISOString(),
      admissionGateRemainedOpenAtDeadline: true,
      providerCreates,
      description:
        'Private menu publication, real-clock cutoff, delayed control-read crossing, stale/new checkout rejection, replay and pause/capacity cannot reopen.',
    }),
  );
} finally {
  await store.close();
}
