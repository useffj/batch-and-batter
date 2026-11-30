// Local candidate, no AWS configuration, Lambda entrypoint, or provider calls.
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { sameCapability } from './cart-domain';
import { customerSchema } from './payment-domain';
import {
  menuSchema,
  capacitySchema,
  bagSchema,
  quote,
  availability,
  digest,
  fail,
  resolution,
  type Menu,
  type Capacity,
  type Preorder,
  type Pricing,
  type ProviderOutcome,
} from './preorder-domain';
const key = (menuId: string, SK: string) => ({ PK: 'PREORDER#' + menuId, SK });
const newRow = (TableName: string, Item: Record<string, unknown>) => ({
  Put: { TableName, Item, ConditionExpression: 'attribute_not_exists(PK)' },
});
const replace = (
  TableName: string,
  Item: Record<string, unknown>,
  revision: number,
) => ({
  Put: {
    TableName,
    Item,
    ConditionExpression: '#r = :r',
    ExpressionAttributeNames: { '#r': 'revision' },
    ExpressionAttributeValues: { ':r': revision },
  },
});
export class PreorderRepository {
  constructor(
    private client: DynamoDBDocumentClient,
    private catalog: string,
    private commerce: string,
    private pricing: Pricing,
    private now = Date.now,
    private options: {
      confirmationDelivery?: 'LOCAL_OUTBOX' | 'PENDING';
      parseMenu?: (input: unknown) => Menu;
      admission?: (
        menuId: string,
        email: string,
      ) => Promise<NonNullable<TransactWriteCommandInput['TransactItems']>>;
    } = {},
  ) {}
  private async get(table: string, Key: { PK: string; SK: string }) {
    return (
      await this.client.send(
        new GetCommand({ TableName: table, Key, ConsistentRead: true }),
      )
    ).Item;
  }
  async menu(id: string): Promise<Menu> {
    const r = await this.get(this.catalog, key(id, 'MENU'));
    if (!r) return fail('MENU_UNAVAILABLE');
    const { PK, SK, ...v } = r;
    return (this.options.parseMenu ?? menuSchema.parse)(v);
  }
  async capacity(id: string): Promise<Capacity> {
    const r = await this.get(this.commerce, key(id, 'CAPACITY'));
    if (!r) return fail('MENU_UNAVAILABLE');
    const { PK, SK, ...v } = r;
    return capacitySchema.parse(v);
  }
  async order(menuId: string, id: string): Promise<Preorder | undefined> {
    const r = await this.get(this.commerce, key(menuId, 'ORDER#' + id));
    if (!r) return;
    const { PK, SK, ...v } = r;
    return v as Preorder;
  }
  async create(menu: Menu, capacity: number) {
    menu = (this.options.parseMenu ?? menuSchema.parse)(menu);
    const c = capacitySchema.parse({
      menuId: menu.menuId,
      revision: 1,
      limit: capacity,
      paid: 0,
      pending: 0,
      retained: 0,
      paused: false,
    });
    await this.write([
      newRow(this.catalog, { ...key(menu.menuId, 'MENU'), ...menu }),
      newRow(this.commerce, { ...key(menu.menuId, 'CAPACITY'), ...c }),
    ]);
  }
  private async write(
    items: NonNullable<TransactWriteCommandInput['TransactItems']>,
  ) {
    await this.client.send(new TransactWriteCommand({ TransactItems: items }));
  }
  private async configure(
    menuId: string,
    revision: number,
    limit: number,
    paused: boolean,
  ) {
    const c = await this.capacity(menuId);
    if (c.revision !== revision) return fail('REVISION_CONFLICT');
    const next = capacitySchema.parse({
      ...c,
      revision: c.revision + 1,
      limit,
      paused,
    });
    await this.write([
      replace(
        this.commerce,
        { ...key(menuId, 'CAPACITY'), ...next },
        c.revision,
      ),
    ]);
    return next;
  }
  async setLimit(menuId: string, revision: number, limit: number) {
    const c = await this.capacity(menuId);
    return this.configure(menuId, revision, limit, c.paused);
  }
  async setPaused(menuId: string, revision: number, paused: boolean) {
    const c = await this.capacity(menuId);
    return this.configure(menuId, revision, c.limit, paused);
  }
  async begin(input: {
    bag: unknown;
    pickupDate: string;
    quoteId: string;
    customer: unknown;
    accessToken?: string;
  }) {
    const bag = bagSchema.parse(input.bag),
      customer = customerSchema.parse(input.customer);
    const orderId = digest([bag.menuId, bag.checkoutId]),
      fingerprint = digest([
        bag,
        input.pickupDate,
        input.quoteId,
        customer,
        input.accessToken
          ? digest(
              z
                .string()
                .regex(/^[a-f0-9]{64}$/)
                .parse(input.accessToken),
            )
          : null,
      ]);
    // A durable checkout identity is replayed before current admission or deadline checks.
    const prior = await this.order(bag.menuId, orderId);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        return fail('IDEMPOTENCY_CONFLICT');
      return prior;
    }
    const menu = await this.menu(bag.menuId),
      c = await this.capacity(bag.menuId),
      q = quote(menu, bag, input.pickupDate, this.pricing);
    if (q.quoteId !== input.quoteId) return fail('QUOTE_STALE');
    const now = this.now();
    if (availability(menu, c, now) !== 'OPEN')
      return fail(availability(menu, c, now));
    if (q.quantity > c.limit - c.paid - c.pending - c.retained)
      return fail('QUANTITY_UNAVAILABLE');
    const order: Preorder = {
      orderingModel: 'WEEKLY_PREORDER_V1',
      orderId,
      revision: 1,
      fingerprint,
      quote: q,
      customer,
      startedAt: new Date(now).toISOString(),
      state: 'PENDING',
      ...(input.accessToken ? { accessHash: digest(input.accessToken) } : {}),
    };
    const next = capacitySchema.parse({
      ...c,
      revision: c.revision + 1,
      pending: c.pending + q.quantity,
    });
    try {
      const admission = this.options.admission
        ? await this.options.admission(menu.menuId, customer.email)
        : [];
      // Admission may await a consistent control read. Recheck the real deadline
      // immediately before committing capacity rather than using the earlier time.
      const currentAvailability = availability(menu, c, this.now());
      if (currentAvailability !== 'OPEN') return fail(currentAvailability);
      await this.write([
        ...admission,
        {
          ConditionCheck: {
            TableName: this.catalog,
            Key: key(menu.menuId, 'MENU'),
            ConditionExpression: '#r = :r AND #s = :s',
            ExpressionAttributeNames: { '#r': 'revision', '#s': 'status' },
            ExpressionAttributeValues: {
              ':r': menu.revision,
              ':s': 'PUBLISHED',
            },
          },
        },
        replace(
          this.commerce,
          { ...key(menu.menuId, 'CAPACITY'), ...next },
          c.revision,
        ),
        newRow(this.commerce, {
          ...key(menu.menuId, 'ORDER#' + orderId),
          ...order,
        }),
        newRow(this.commerce, {
          ...key(menu.menuId, 'WORK#' + orderId),
          orderId,
          kind: 'CREATE_INTENT',
          providerKey: 'preorder:create:' + orderId,
          quoteId: q.quoteId,
        }),
      ]);
    } catch (e) {
      const saved = await this.order(menu.menuId, orderId);
      if (saved) {
        if (saved.fingerprint !== fingerprint)
          return fail('IDEMPOTENCY_CONFLICT');
        return saved;
      }
      throw e;
    }
    return order;
  }
  async expireUndispatched(menuId: string, orderId: string) {
    const o = await this.order(menuId, orderId);
    if (
      !o ||
      o.state !== 'PENDING' ||
      o.intentId ||
      this.now() < Date.parse(o.quote.closesAt)
    )
      return fail('PAYMENT_NOT_EXPIRABLE');
    const c = await this.capacity(menuId);
    const next: Preorder = {
      ...o,
      revision: o.revision + 1,
      state: 'RELEASED',
    };
    await this.write([
      replace(
        this.commerce,
        { ...key(menuId, 'ORDER#' + orderId), ...next },
        o.revision,
      ),
      replace(
        this.commerce,
        {
          ...key(menuId, 'CAPACITY'),
          ...c,
          revision: c.revision + 1,
          pending: c.pending - o.quote.quantity,
        },
        c.revision,
      ),
      {
        Put: {
          TableName: this.commerce,
          Item: {
            ...key(menuId, 'WORK#' + orderId),
            orderId,
            kind: 'RESOLVED',
            reason: 'NEVER_DISPATCHED_BEFORE_DEADLINE',
          },
          ConditionExpression:
            'kind = :kind AND attribute_not_exists(firstDispatchAt)',
          ExpressionAttributeValues: { ':kind': 'CREATE_INTENT' },
        },
      },
    ]);
    return next;
  }
  async bindIntent(menuId: string, orderId: string, intentId: string) {
    if (!/^pi_[a-zA-Z0-9_]+$/.test(intentId)) return fail('INVALID_INTENT');
    const o = await this.order(menuId, orderId);
    if (!o) return fail('ORDER_NOT_FOUND');
    if (o.intentId) {
      if (o.intentId !== intentId) return fail('INTENT_ALREADY_BOUND');
      return o;
    }
    if (o.state !== 'PENDING') return fail('PAYMENT_TERMINAL');
    const next = { ...o, intentId, revision: o.revision + 1 };
    await this.write([
      replace(
        this.commerce,
        { ...key(menuId, 'ORDER#' + orderId), ...next },
        o.revision,
      ),
      newRow(this.commerce, {
        PK: 'PREORDER_INTENT#' + intentId,
        SK: 'OWNER',
        orderId,
        menuId,
      }),
    ]);
    return next;
  }
  async reconcile(menuId: string, orderId: string, outcome: ProviderOutcome) {
    const o = await this.order(menuId, orderId);
    if (!o) return fail('ORDER_NOT_FOUND');
    const c = await this.capacity(menuId);
    const next = resolution(o, c, outcome);
    if (next.order === o) return o;
    await this.write([
      replace(
        this.commerce,
        { ...key(menuId, 'ORDER#' + orderId), ...next.order },
        o.revision,
      ),
      replace(
        this.commerce,
        { ...key(menuId, 'CAPACITY'), ...next.capacity },
        c.revision,
      ),
      {
        Put: {
          TableName: this.commerce,
          Item: {
            ...key(menuId, 'WORK#' + orderId),
            orderId,
            kind:
              next.order.state === 'REFUND_REQUIRED'
                ? 'REFUND_REQUIRED'
                : next.order.state === 'PAID'
                  ? 'CONFIRMATION_PENDING'
                  : 'RESOLVED',
            providerEventId: outcome.eventId,
          },
          ConditionExpression: 'orderId = :id',
          ExpressionAttributeValues: { ':id': orderId },
        },
      },
    ]);
    return next.order;
  }
  async authorized(menuId: string, orderId: string, token: string) {
    const o = await this.order(menuId, orderId);
    if (!o || !sameCapability(o.accessHash ?? '', digest(token)))
      return fail('ORDER_UNAVAILABLE');
    return o;
  }
  async confirmation(menuId: string, orderId: string) {
    const row = await this.get(
      this.commerce,
      key(menuId, 'CONFIRMATION#' + orderId),
    );
    if (!row) return;
    const { PK, SK, ...value } = row;
    return value;
  }
  async confirmPaid(menuId: string, orderId: string) {
    const o = await this.order(menuId, orderId);
    if (!o || o.state !== 'PAID') return fail('ORDER_NOT_PAID');
    const existing = await this.confirmation(menuId, orderId);
    if (existing) return existing;
    const message = {
      version: 1,
      orderId,
      menuId,
      createdAt: new Date(this.now()).toISOString(),
      recipient: o.customer.email,
      subject: 'Your Batch & Batter preorder is confirmed',
      reference: orderId.slice(0, 12).toUpperCase(),
      items: o.quote.items,
      pickup: o.quote.pickup,
      quantity: o.quote.quantity,
      totalCents: o.quote.totalCents,
      delivery: this.options.confirmationDelivery ?? 'LOCAL_OUTBOX',
      text: [
        `Thank you, ${o.customer.name}. Your Batch & Batter preorder is confirmed.`,
        `Order ${orderId.slice(0, 12).toUpperCase()}`,
        ...o.quote.items.map((i) => `${i.quantity} × ${i.name}`),
        `Total paid: $${(o.quote.totalCents / 100).toFixed(2)}`,
        `Pickup: ${o.quote.pickup.date}, ${o.quote.pickup.startTime}–${o.quote.pickup.endTime} (America/Denver)`,
        o.quote.pickup.location,
        o.quote.pickup.instructions,
      ].join('\n'),
    };
    try {
      await this.write([
        {
          ConditionCheck: {
            TableName: this.commerce,
            Key: key(menuId, 'ORDER#' + orderId),
            ConditionExpression: '#r = :r AND #s = :s',
            ExpressionAttributeNames: { '#r': 'revision', '#s': 'state' },
            ExpressionAttributeValues: { ':r': o.revision, ':s': 'PAID' },
          },
        },
        newRow(this.commerce, {
          ...key(menuId, 'CONFIRMATION#' + orderId),
          ...message,
        }),
      ]);
    } catch (e) {
      const saved = await this.confirmation(menuId, orderId);
      if (saved) return saved;
      throw e;
    }
    return message;
  }
  async fulfillment(menuId: string, orderId: string) {
    const row = await this.get(
      this.commerce,
      key(menuId, 'FULFILLMENT#' + orderId),
    );
    if (!row) return;
    const { PK, SK, ...value } = row;
    return value;
  }
  async collect(
    menuId: string,
    orderId: string,
    requestId: string,
    administrator: string,
  ) {
    z.uuid().parse(requestId);
    z.string().trim().min(1).max(256).parse(administrator);
    const o = await this.order(menuId, orderId);
    if (!o || o.state !== 'PAID') return fail('ORDER_NOT_PAID');
    const prior = await this.fulfillment(menuId, orderId);
    if (prior) return prior;
    const value = {
      orderId,
      menuId,
      status: 'PICKED_UP',
      requestId,
      administrator,
      at: new Date(this.now()).toISOString(),
    };
    try {
      await this.write([
        {
          ConditionCheck: {
            TableName: this.commerce,
            Key: key(menuId, 'ORDER#' + orderId),
            ConditionExpression: '#r = :r AND #s = :s',
            ExpressionAttributeNames: { '#r': 'revision', '#s': 'state' },
            ExpressionAttributeValues: { ':r': o.revision, ':s': 'PAID' },
          },
        },
        newRow(this.commerce, {
          ...key(menuId, 'FULFILLMENT#' + orderId),
          ...value,
        }),
      ]);
    } catch (e) {
      const saved = await this.fulfillment(menuId, orderId);
      if (saved) return saved;
      throw e;
    }
    return value;
  }
  async consistentOrders(menuId: string) {
    // Strong reads alone do not make pagination a snapshot. Compare the capacity
    // revision, which every order/payment transition changes, before/after paging.
    for (let attempt = 0; attempt < 4; attempt++) {
      const before = await this.capacity(menuId),
        orders = await this.orders(menuId),
        after = await this.capacity(menuId);
      if (before.revision === after.revision)
        return { orders, capacity: after };
    }
    return fail('REPORT_UPDATING');
  }
  async orders(menuId: string) {
    const rows: Preorder[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const page = await this.client.send(
        new QueryCommand({
          TableName: this.commerce,
          ConsistentRead: true,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
          ExpressionAttributeValues: {
            ':pk': 'PREORDER#' + menuId,
            ':sk': 'ORDER#',
          },
          ExclusiveStartKey: start,
        }),
      );
      for (const r of page.Items ?? []) {
        const { PK, SK, ...o } = r;
        rows.push(o as Preorder);
      }
      start = page.LastEvaluatedKey;
    } while (start);
    return rows;
  }
}
