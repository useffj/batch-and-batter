// Real DynamoDB Local transactions; deliberately cannot use an AWS endpoint or credentials.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  DynamoDBClient,
  CreateTableCommand,
  DeleteTableCommand,
} from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  ScanCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { PreorderRepository } from '../dist/src/preorder-repository.js';
import {
  quote,
  availability,
  capacitySummary,
  menuSchema,
} from '../dist/src/preorder-domain.js';
import { productionReport } from '../dist/src/preorder-production.js';
const client = new DynamoDBClient({
  region: 'local',
  endpoint: 'http://127.0.0.1:18765',
  credentials: { accessKeyId: 'LOCALONLY', secretAccessKey: 'LOCALONLY' },
  maxAttempts: 1,
});
client.middlewareStack.add(
  (next) => async (args) => {
    if (args.request.hostname !== '127.0.0.1' || args.request.port !== 18765)
      throw Error('Non-local endpoint blocked');
    return next(args);
  },
  { step: 'finalizeRequest', name: 'localOnly' },
);
const doc = DynamoDBDocumentClient.from(client),
  suffix = randomUUID(),
  catalog = 'bb-preorder-local-catalog-' + suffix,
  commerce = 'bb-preorder-local-commerce-' + suffix;
const created = [];
let checks = 0;
const verify = (name, fn) => {
  fn();
  checks++;
  console.log('PASS ' + name);
};
const prices = {
  policyId: 'LOCAL_TEST_NO_TAX',
  calculate: () => ({ taxCents: 0, feeCents: 0 }),
};
let now = Date.parse('2026-12-01T18:00:00Z');
const menu = menuSchema.parse({
  menuId: '01K00000000000000000000010',
  revision: 1,
  status: 'PUBLISHED',
  opensAt: '2026-11-30T16:00:00Z',
  closesAt: '2026-12-03T04:00:00Z',
  timezone: 'America/Denver',
  products: [1, 2, 3].map((i) => ({
    productId: '01K0000000000000000000000' + i,
    name: ['Chocolate chip', 'Cookies & cream', 'Lemon sugar'][i - 1],
    description: 'Synthetic',
    ingredients: ['Flour'],
    allergens: ['Wheat'],
    priceCents: 600,
    sizeOz: 6,
    active: true,
  })),
  pickups: [4, 5].map((d) => ({
    date: '2026-12-0' + d,
    startTime: '16:00',
    endTime: '18:00',
    location: 'Synthetic',
    instructions: 'Local only',
  })),
});
const repo = new PreorderRepository(doc, catalog, commerce, prices, () => now);
const input = (quantity) => {
  const bag = {
    menuId: menu.menuId,
    checkoutId: randomUUID(),
    items: [{ productId: menu.products[0].productId, quantity }],
  };
  return {
    bag,
    pickupDate: menu.pickups[0].date,
    quoteId: quote(menu, bag, menu.pickups[0].date, prices).quoteId,
    customer: {
      name: 'Synthetic',
      email: 'local@example.invalid',
      phone: '+13035550100',
      smsTransactionalConsent: false,
    },
  };
};
const retry = async (fn) => {
  for (let n = 0; n < 100; n++) {
    try {
      return await fn();
    } catch (e) {
      if (
        ![
          'TransactionCanceledException',
          'TransactionConflictException',
        ].includes(e.name)
      )
        throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 40));
    }
  }
  throw Error('Contention did not settle');
};
const outcome = (o, state, extra = {}) => ({
  intentId: o.intentId,
  eventId: 'evt_' + randomUUID().replaceAll('-', ''),
  amountCents: o.quote.totalCents,
  currency: 'usd',
  state,
  amountReceivedCents: state === 'CANCELED' ? 0 : o.quote.totalCents,
  completedAt: '2026-12-01T18:01:00Z',
  ...extra,
});
try {
  for (const TableName of [catalog, commerce]) {
    await client.send(
      new CreateTableCommand({
        TableName,
        KeySchema: [
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: [
          { AttributeName: 'PK', AttributeType: 'S' },
          { AttributeName: 'SK', AttributeType: 'S' },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    created.push(TableName);
  }
  await repo.create(menu, 96);
  const first = input(24);
  const replays = await Promise.all(
    Array.from({ length: 16 }, () => retry(() => repo.begin(first))),
  );
  verify(
    '16 simultaneous identical checkouts create one order and one 24-cookie commitment',
    () => {
      assert.equal(new Set(replays.map((o) => o.orderId)).size, 1);
    },
  );
  assert.equal((await repo.capacity(menu.menuId)).pending, 24);
  await assert.rejects(
    repo.begin({ ...first, customer: { ...first.customer, name: 'Changed' } }),
    /IDEMPOTENCY_CONFLICT/,
  );
  checks++;
  const raced = await Promise.allSettled(
    Array.from({ length: 12 }, () => {
      const i = input(12);
      return retry(() => repo.begin(i));
    }),
  );
  const accepted = raced
      .filter((r) => r.status === 'fulfilled')
      .map((r) => r.value),
    rejected = raced.filter((r) => r.status === 'rejected');
  verify(
    'Concurrent distinct purchases stop at exactly 96, without a per-customer limit',
    () => {
      assert.equal(accepted.length, 6);
      assert.equal(rejected.length, 6);
      rejected.forEach((r) =>
        assert.match(r.reason.message, /PAYMENTS_PENDING|QUANTITY_UNAVAILABLE/),
      );
    },
  );
  let c = await repo.capacity(menu.menuId);
  assert.equal(c.pending, 96);
  const rows = (await doc.send(new ScanCommand({ TableName: commerce }))).Items;
  verify(
    'Rejected checkouts create no orders or work; exactly one durable work item per admitted order',
    () => {
      assert.equal(rows.filter((r) => r.SK.startsWith('ORDER#')).length, 7);
      assert.equal(rows.filter((r) => r.SK.startsWith('WORK#')).length, 7);
    },
  );
  let o = await repo.bindIntent(
    menu.menuId,
    replays[0].orderId,
    'pi_local_first',
  );
  await repo.reconcile(menu.menuId, o.orderId, outcome(o, 'UNKNOWN'));
  assert.equal((await repo.capacity(menu.menuId)).pending, 96);
  checks++;
  await repo.reconcile(menu.menuId, o.orderId, outcome(o, 'CANCELED'));
  c = await repo.capacity(menu.menuId);
  assert.equal(c.pending, 72);
  assert.equal(availability(menu, c, now), 'OPEN');
  checks++;
  c = await repo.setPaused(menu.menuId, c.revision, true);
  c = await repo.setLimit(menu.menuId, c.revision, 144);
  verify('Increasing capacity preserves a manual pause', () =>
    assert.equal(c.paused, true),
  );
  await assert.rejects(repo.begin(input(1)), /PAUSED/);
  await assert.rejects(repo.setLimit(menu.menuId, c.revision, 71));
  await assert.rejects(
    repo.setPaused(menu.menuId, c.revision - 1, false),
    /REVISION_CONFLICT/,
  );
  checks += 3;
  c = await repo.setPaused(menu.menuId, c.revision, false);
  const stale = input(1);
  await assert.rejects(
    repo.begin({ ...stale, quoteId: 'stale' }),
    /QUOTE_STALE/,
  );
  checks++;
  o = await repo.bindIntent(menu.menuId, accepted[0].orderId, 'pi_local_paid');
  now = Date.parse(menu.closesAt) + 60000;
  await repo.reconcile(
    menu.menuId,
    o.orderId,
    outcome(o, 'SUCCEEDED', { completedAt: '2026-12-03T03:59:59Z' }),
  );
  await repo.reconcile(
    menu.menuId,
    o.orderId,
    outcome(o, 'SUCCEEDED', { completedAt: '2026-12-03T03:59:59Z' }),
  );
  c = await repo.capacity(menu.menuId);
  verify(
    'Delayed and duplicated on-time payment counts once after the deadline',
    () => {
      assert.equal(c.paid, 12);
      assert.equal(c.pending, 60);
    },
  );
  await assert.rejects(repo.begin(input(1)), /CLOSED/);
  checks++;
  assert.equal((await repo.begin(first)).state, 'RELEASED');
  checks++;
  const late = await repo.bindIntent(
    menu.menuId,
    accepted[1].orderId,
    'pi_local_late',
  );
  await repo.reconcile(
    menu.menuId,
    late.orderId,
    outcome(late, 'SUCCEEDED', { completedAt: menu.closesAt }),
  );
  c = await repo.capacity(menu.menuId);
  assert.equal(c.pending, 60);
  checks++;
  let report = productionReport(await repo.orders(menu.menuId));
  verify(
    'Production agrees with authoritative paid orders and exposes unresolved/late payments',
    () => {
      assert.equal(report.cookies, 12);
      assert.equal(report.paidOrders, 1);
      assert.equal(report.exceptions.length, 5);
    },
  );
  await assert.rejects(
    repo.reconcile(menu.menuId, late.orderId, outcome(late, 'REFUNDED')),
    /FINANCIAL_EXCEPTION/,
  );
  checks++;
  await repo.reconcile(
    menu.menuId,
    late.orderId,
    outcome(late, 'REFUNDED', { amountRefundedCents: late.quote.totalCents }),
  );
  await repo.reconcile(
    menu.menuId,
    o.orderId,
    outcome(o, 'REFUNDED', { amountRefundedCents: o.quote.totalCents }),
  );
  c = await repo.capacity(menu.menuId);
  report = productionReport(await repo.orders(menu.menuId));
  verify(
    'Verified refunds exclude production; paid cancellations retain production capacity',
    () => {
      assert.equal(c.retained, 12);
      assert.equal(c.pending, 48);
      assert.equal(c.paid, 0);
      assert.equal(report.cookies, 0);
      assert.equal(report.netCollectedCents, 0);
      assert.equal(capacitySummary(c).remaining, 84);
    },
  );
  const recoveryMenu = { ...menu, menuId: '01K00000000000000000000011' };
  now = Date.parse('2026-12-01T18:00:00Z');
  await repo.create(recoveryMenu, 96);
  let loseResponse = true;
  const lossyClient = {
    send: async (command) => {
      const result = await doc.send(command);
      if (
        loseResponse &&
        command instanceof TransactWriteCommand &&
        command.input.TransactItems.length === 4
      ) {
        loseResponse = false;
        throw Error('Synthetic response lost after commit');
      }
      return result;
    },
  };
  const recovering = new PreorderRepository(
    lossyClient,
    catalog,
    commerce,
    prices,
    () => now,
  );
  const lost = input(24);
  lost.bag.menuId = recoveryMenu.menuId;
  lost.quoteId = quote(recoveryMenu, lost.bag, lost.pickupDate, prices).quoteId;
  const recovered = await recovering.begin(lost);
  const replayed = await recovering.begin(lost);
  const recoveredCapacity = await recovering.capacity(recoveryMenu.menuId);
  verify(
    'Lost transaction response recovers the durable order without counting twice',
    () => {
      assert.equal(recovered.orderId, replayed.orderId);
      assert.equal(recoveredCapacity.pending, 24);
    },
  );
  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        checks,
        backend: 'DynamoDB Local',
        remoteRequests: 0,
        finalCapacity: c,
        production: report,
      },
      null,
      2,
    ),
  );
} finally {
  for (const TableName of created)
    await client.send(new DeleteTableCommand({ TableName }));
  client.destroy();
  console.log('Local test tables deleted.');
}
