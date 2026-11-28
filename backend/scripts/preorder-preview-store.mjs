// Synthetic local preview store. No credentials, endpoints or table names from the environment.
import { randomUUID } from 'node:crypto';
import {
  DynamoDBClient,
  CreateTableCommand,
  DeleteTableCommand,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { PreorderRepository } from '../dist/src/preorder-repository.js';
import {
  menuSchema,
  quote,
  availability,
  capacitySummary,
  bagSchema,
} from '../dist/src/preorder-domain.js';
import {
  productionReport,
  productionCsv,
} from '../dist/src/preorder-production.js';
export async function previewStore() {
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
  const suffix = randomUUID(),
    catalog = 'bb-preorder-preview-catalog-' + suffix,
    commerce = 'bb-preorder-preview-commerce-' + suffix,
    created = [];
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
  let now = Date.parse('2026-12-01T18:00:00Z');
  const pricing = {
    policyId: 'SYNTHETIC_ZERO_TAX_FEES',
    calculate: () => ({ taxCents: 0, feeCents: 0 }),
  };
  const repo = new PreorderRepository(
    DynamoDBDocumentClient.from(client),
    catalog,
    commerce,
    pricing,
    () => now,
  );
  let menu;
  async function seed(status = 'OPEN') {
    menu = menuSchema.parse({
      menuId: Date.now().toString().padStart(26, '0'),
      revision: 1,
      status: status === 'UNPUBLISHED' ? 'DRAFT' : 'PUBLISHED',
      opensAt: '2026-11-30T16:00:00Z',
      closesAt: '2026-12-03T04:00:00Z',
      timezone: 'America/Denver',
      products: [
        {
          productId: '01K00000000000000000000001',
          name: 'Chocolate chunk',
          description:
            'Golden edges, a soft brown-butter center, and generous pools of dark chocolate.',
        },
        {
          productId: '01K00000000000000000000002',
          name: 'Cookies & cream',
          description:
            'A soft vanilla cookie with chocolate cookie crumbles and white chocolate.',
        },
        {
          productId: '01K00000000000000000000003',
          name: 'Lemon sugar',
          description:
            'Bright lemon zest, a tender center, and a delicate sparkling sugar finish.',
        },
      ].map((p, i) => ({
        ...p,
        ingredients: [
          'Wheat flour',
          'Butter',
          'Sugar',
          'Eggs',
          ...(i === 2 ? ['Lemon zest'] : ['Chocolate']),
        ],
        allergens: ['Wheat', 'Milk', 'Eggs', ...(i === 1 ? ['Soy'] : [])],
        priceCents: 600 + i * 50,
        sizeOz: 6,
        active: true,
      })),
      pickups: [4, 5].map((d) => ({
        date: '2026-12-0' + d,
        startTime: '16:00',
        endTime: '18:00',
        location: 'Sample Denver pickup point',
        instructions:
          'Sample only. Your final pickup instructions will appear here.',
      })),
    });
    now = Date.parse('2026-12-01T18:00:00Z');
    // Seed with a published copy so every example payment crosses the same admission boundary.
    const draft = menu.status === 'DRAFT';
    await repo.create({ ...menu, status: 'PUBLISHED' }, 96);
    const make = async (n, index, paid = true) => {
      const bag = {
          menuId: menu.menuId,
          checkoutId: randomUUID(),
          items: [
            { productId: menu.products[index % 3].productId, quantity: n },
          ],
        },
        pickupDate = menu.pickups[index % 2].date,
        q = quote(menu, bag, pickupDate, pricing);
      const o = await repo.begin({
        bag,
        pickupDate,
        quoteId: q.quoteId,
        customer: {
          name: 'Sample customer ' + (index + 1),
          email: 'sample' + index + '@example.invalid',
          phone: '+13035550100',
          smsTransactionalConsent: false,
        },
      });
      const bound = await repo.bindIntent(
        menu.menuId,
        o.orderId,
        'pi_preview_' + randomUUID().replaceAll('-', ''),
      );
      if (paid) await resolve(bound.orderId, 'SUCCEEDED');
    };
    if (status === 'FULLY_BOOKED') {
      await make(48, 0);
      await make(24, 1);
      await make(24, 2);
    } else if (status === 'PAYMENTS_PENDING') {
      await make(48, 0);
      await make(48, 1, false);
    } else {
      await make(24, 0);
      await make(12, 1);
      await make(12, 2);
      await make(6, 3, false);
    }
    let c = await repo.capacity(menu.menuId);
    if (status === 'PAUSED')
      await repo.setPaused(menu.menuId, c.revision, true);
    now =
      status === 'CLOSED'
        ? Date.parse(menu.closesAt)
        : status === 'NOT_OPEN'
          ? Date.parse(menu.opensAt) - 1
          : Date.parse('2026-12-01T18:00:00Z');
    // Draft is a visual scenario; no local write routes exposed for it.
    if (draft) menu = { ...menu, status: 'DRAFT' };
  }
  async function resolve(orderId, state) {
    const o = await repo.order(menu.menuId, orderId);
    if (!o) throw Error('ORDER_NOT_FOUND');
    return repo.reconcile(menu.menuId, orderId, {
      intentId: o.intentId,
      eventId: 'evt_preview_' + randomUUID(),
      amountCents: o.quote.totalCents,
      currency: 'usd',
      state,
      amountReceivedCents: state === 'CANCELED' ? 0 : o.quote.totalCents,
      completedAt: new Date(now).toISOString(),
    });
  }
  await seed();
  let closing;
  return {
    async request(path, b) {
      if (path === 'state') {
        const c = await repo.capacity(menu.menuId),
          orders = await repo.orders(menu.menuId);
        return {
          menu,
          now,
          capacity: capacitySummary(c),
          status: availability(menu, c, now),
          orders,
          report: productionReport(orders),
        };
      }
      if (path === 'scenario') {
        if (
          ![
            'OPEN',
            'FULLY_BOOKED',
            'PAYMENTS_PENDING',
            'PAUSED',
            'CLOSED',
            'NOT_OPEN',
            'UNPUBLISHED',
          ].includes(b.status)
        )
          throw Error('INVALID_SCENARIO');
        await seed(b.status);
        return { ok: true };
      }
      if (path === 'quote')
        return quote(menu, bagSchema.parse(b.bag), b.pickupDate, pricing);
      if (path === 'begin') {
        if (menu.status !== 'PUBLISHED') throw Error('UNPUBLISHED');
        const o = await repo.begin(b);
        return repo.bindIntent(
          menu.menuId,
          o.orderId,
          'pi_preview_' + o.orderId,
        );
      }
      if (path === 'resolve') {
        if (!['SUCCEEDED', 'CANCELED', 'UNKNOWN'].includes(b.state))
          throw Error('INVALID_OUTCOME');
        return resolve(b.orderId, b.state);
      }
      if (path === 'limit')
        return repo.setLimit(menu.menuId, b.revision, b.limit);
      if (path === 'pause')
        return repo.setPaused(menu.menuId, b.revision, b.paused);
      if (path === 'csv')
        return productionCsv(productionReport(await repo.orders(menu.menuId)));
      throw Error('NOT_FOUND');
    },
    close() {
      return (closing ??= (async () => {
        for (const TableName of created)
          await client.send(new DeleteTableCommand({ TableName }));
        client.destroy();
      })());
    },
  };
}
