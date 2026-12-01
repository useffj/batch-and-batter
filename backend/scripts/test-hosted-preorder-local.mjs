// Local DynamoDB and an in-memory Stripe/SES transport only. Never loads a secret or calls a provider.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import {
  PutCommand,
  GetCommand,
  ScanCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { integratedStore } from './integrated-preorder-store.mjs';
import { PreorderRepository } from '../dist/src/preorder-repository.js';
import { PreorderMenus } from '../dist/src/preorder-menu.js';
import { parsePreorderMenu } from '../dist/src/preorder-acceptance.js';
import { PreorderPayments } from '../dist/src/preorder-payments.js';
import { PreorderStripe } from '../dist/src/preorder-stripe.js';
import { PreorderControl, controlKey } from '../dist/src/preorder-control.js';
import { PreorderEmail } from '../dist/src/preorder-email.js';
import { quote, resolution } from '../dist/src/preorder-domain.js';
import { productionReport } from '../dist/src/preorder-production.js';
import { STRIPE_API_VERSION } from '../dist/src/stripe-provider.js';
const s = await integratedStore();
let now = s.now + 555,
  checked = 0;
const check = async (name, fn) => {
  await fn();
  checked++;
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
      await new Promise((r) => setTimeout(r, 15 + i * 10));
    }
  }
  throw Error('Retry exhausted');
};
try {
  const state = await s.request('admin/state');
  const d = await s.menus.save(
    {
      ...state.draft,
      revision: 2,
      lines: state.products.map((p) => ({
        productId: p.productId,
        priceCents: 600,
      })),
    },
    1,
  );
  const privateSchedule = process.argv.includes('--private-menu')
    ? {
        kind: 'PRIVATE_ACCEPTANCE',
        runId: randomUUID(),
        menuId: d.menuId,
        monday: d.monday,
        opensAt: new Date(now - 1000).toISOString(),
        closesAt: new Date(
          Math.floor((now + 3600000) / 1000) * 1000,
        ).toISOString(),
      }
    : undefined;
  const menus = privateSchedule
    ? new PreorderMenus(
        s.db,
        s.catalog,
        s.commerce,
        () => now,
        false,
        privateSchedule,
      )
    : s.menus;
  const menu = await menus.publish(d.menuId, d.revision);
  const pricing = {
    policyId: 'CONTROLLED_DEV_ZERO_TAX_FEES',
    calculate: () => ({ taxCents: 0, feeCents: 0 }),
  };
  const subject = randomUUID(),
    recipient = 'test@example.invalid';
  let controlRevision = 0;
  const gate = async (enabled = true) =>
    s.db.send(
      new PutCommand({
        TableName: s.commerce,
        Item: {
          ...controlKey,
          version: 1,
          revision: ++controlRevision,
          enabled,
          runId: privateSchedule?.runId ?? randomUUID(),
          menuId: menu.menuId,
          subject,
          recipient,
          opensAt: new Date(now - 1000).toISOString(),
          validUntil: new Date(now + 3600000).toISOString(),
          pricingPolicy: pricing.policyId,
        },
      }),
    );
  const control = new PreorderControl(
    s.db,
    s.commerce,
    () => now,
    privateSchedule,
  );
  const orders = new PreorderRepository(
    s.db,
    s.catalog,
    s.commerce,
    pricing,
    () => now,
    {
      confirmationDelivery: 'PENDING',
      parseMenu: (raw) => parsePreorderMenu(raw, privateSchedule),
      admission: (m, e) => control.admission(m, e, subject),
    },
  );
  const intents = new Map(),
    commands = new Map(),
    events = [],
    refunds = [];
  let next = 0,
    creates = 0,
    captures = 0,
    cancels = 0,
    refundCalls = 0,
    searchHidden = false,
    loseCreate = false,
    loseCapture = false,
    loseRefund = false;
  const clone = (v) => structuredClone(v);
  const successful = (p) => {
    p.status = 'succeeded';
    p.amount_received = p.amount;
    p.amount_capturable = 0;
  };
  const successEvent = (p) => ({
    id: 'evt_local' + events.length,
    object: 'event',
    type: 'payment_intent.succeeded',
    livemode: false,
    api_version: STRIPE_API_VERSION,
    created: Math.floor(now / 1000),
    data: { object: clone(p) },
  });
  const stripe = {
    accounts: { retrieve: async () => ({ id: 'acct_test' }) },
    paymentIntents: {
      search: async ({ query }) => ({
        has_more: false,
        data: searchHidden
          ? []
          : [...intents.values()]
              .filter((p) => query.includes(p.metadata.orderId))
              .map(clone),
      }),
      create: async (params, options) => {
        if (commands.has(options.idempotencyKey))
          return clone(intents.get(commands.get(options.idempotencyKey)));
        creates++;
        const id = 'pi_local' + ++next;
        const p = {
          id,
          ...clone(params),
          object: 'payment_intent',
          status: 'requires_payment_method',
          livemode: false,
          amount_received: 0,
          amount_capturable: 0,
          client_secret: id + '_secret_local',
        };
        intents.set(id, p);
        commands.set(options.idempotencyKey, id);
        if (loseCreate) {
          loseCreate = false;
          throw Error('Lost create response');
        }
        return clone(p);
      },
      retrieve: async (id) => {
        if (!intents.has(id)) throw Error('Missing intent');
        return clone(intents.get(id));
      },
      capture: async (id, params, options) => {
        const p = intents.get(id);
        assert.equal(params.amount_to_capture, p.amount);
        // Ordinary single-capture intents reject the multicapture-only option,
        // including final_capture=true (observed in controlled TEST acceptance).
        if (Object.hasOwn(params, 'final_capture'))
          throw Error("The PaymentIntent doesn't support multi-capture.");
        if (!commands.has(options.idempotencyKey)) {
          captures++;
          commands.set(options.idempotencyKey, id);
          successful(p);
        }
        if (loseCapture) {
          loseCapture = false;
          throw Error('Lost capture response');
        }
        return clone(p);
      },
      cancel: async (id, params, options) => {
        const p = intents.get(id);
        if (!commands.has(options.idempotencyKey)) {
          cancels++;
          commands.set(options.idempotencyKey, id);
          p.status = 'canceled';
          p.amount_capturable = 0;
        }
        return clone(p);
      },
    },
    refunds: {
      list: async ({ payment_intent }) => ({
        has_more: false,
        data: refunds
          .filter((r) => r.payment_intent === payment_intent)
          .map(clone),
      }),
      create: async (params, options) => {
        if (!commands.has(options.idempotencyKey)) {
          refundCalls++;
          commands.set(options.idempotencyKey, params.payment_intent);
          refunds.push({
            id: 're_local' + refundCalls,
            ...params,
            currency: 'usd',
            status: 'succeeded',
          });
        }
        if (loseRefund) {
          loseRefund = false;
          throw Error('Lost refund response');
        }
        return clone(refunds.at(-1));
      },
    },
    events: {
      list: async ({ starting_after, limit = 100 }) => {
        const start = starting_after
          ? events.findIndex((e) => e.id === starting_after) + 1
          : 0;
        return {
          has_more: start + limit < events.length,
          data: clone(events.slice(start, start + limit)),
        };
      },
    },
  };
  const provider = new PreorderStripe(
    stripe,
    s.db,
    s.commerce,
    orders,
    menu.menuId,
    { accountId: 'acct_test', scope: 'dev:acct_test' },
    control,
    () => now,
  );
  const payments = new PreorderPayments(
    orders,
    s.db,
    s.commerce,
    provider,
    () => now,
  );
  const input = (quantity = 2, email = recipient) => {
    const bag = {
      menuId: menu.menuId,
      checkoutId: randomUUID(),
      items: [{ productId: menu.products[0].productId, quantity }],
    };
    return {
      bag,
      pickupDate: menu.pickups[0].date,
      quoteId: quote(menu, bag, menu.pickups[0].date, pricing).quoteId,
      customer: {
        name: 'Controlled local acceptance',
        email,
        phone: '+13035550100',
        smsTransactionalConsent: false,
      },
      accessToken: randomBytes(32).toString('hex'),
    };
  };
  const authorize = (o) => {
    const p = intents.get(o.intentId);
    p.status = 'requires_capture';
    p.amount_capturable = p.amount;
    return p;
  };
  await check(
    'disabled admission and recipient/subject mismatch reject without capacity writes',
    async () => {
      await assert.rejects(
        () => payments.start(input()),
        /PAYMENT_ADMISSION_CLOSED/,
      );
      await gate();
      await assert.rejects(
        () => payments.start(input(2, 'wrong@example.invalid')),
        /PAYMENT_ADMISSION_CLOSED/,
      );
      assert.equal(
        await control.permits(menu.menuId, recipient, 'someone-else'),
        undefined,
      );
      assert.equal((await orders.capacity(menu.menuId)).pending, 0);
    },
  );
  let paid, original;
  await check(
    'actual provider contract uses authoritative quote, manual capture, test identity and capability',
    async () => {
      original = input();
      const o = await payments.start(original);
      assert.equal(o.state, 'PENDING');
      assert.equal((await orders.capacity(menu.menuId)).pending, 2);
      assert.equal(productionReport([o]).cookies, 0);
      const p = intents.get(o.intentId);
      assert.equal(p.metadata.model, 'WEEKLY_PREORDER_V1');
      assert.equal(p.metadata.quoteId, o.quote.quoteId);
      assert.equal(p.capture_method, 'manual');
      assert.deepEqual(p.payment_method_types, ['card']);
      await assert.rejects(
        () => orders.authorized(menu.menuId, o.orderId, 'wrong'),
        /ORDER_UNAVAILABLE/,
      );
      assert.equal(
        (await provider.customerAction(o.intentId)).clientSecret,
        p.client_secret,
      );
      authorize(o);
      paid = await payments.continue(menu.menuId, o.orderId);
      assert.equal(paid.state, 'PAID');
      assert.equal(captures, 1);
      assert.equal((await orders.capacity(menu.menuId)).paid, 2);
    },
  );
  await check(
    'duplicate checkout and concurrent recovery cannot create a second charge',
    async () => {
      const before = creates;
      const results = await Promise.all(
        Array.from({ length: 6 }, () => retry(() => payments.start(original))),
      );
      assert(
        results.every((o) => o.orderId === paid.orderId && o.state === 'PAID'),
      );
      assert.equal(creates, before);
      assert.equal(captures, 1);
    },
  );
  await check(
    'confirmation email has recipient fence and at-most-one ambiguous dispatch',
    async () => {
      let sent = 0;
      const config = {
        senderName: 'Batch & Batter Cookie Co.',
        sender: 'sender@example.invalid',
        recipient,
        replyTo: 'support@example.invalid',
        subject: "You're on the baking list! 🍪",
      };
      const mail = new PreorderEmail(
        s.db,
        s.commerce,
        orders,
        {
          send: async (command) => {
            sent++;
            assert.deepEqual(command.input.Destination.ToAddresses, [
              recipient,
            ]);
            assert.equal(
              command.input.Content.Simple.Subject.Data,
              config.subject,
            );
            return { MessageId: 'ses-local' };
          },
        },
        config,
        () => now,
      );
      await Promise.all(
        Array.from({ length: 4 }, () =>
          mail.deliver(menu.menuId, paid.orderId),
        ),
      );
      assert.equal(sent, 1);
      assert.equal(
        (await orders.confirmation(menu.menuId, paid.orderId)).delivery,
        'SENT',
      );
      assert.equal(
        await orders.fulfillment(menu.menuId, paid.orderId),
        undefined,
      );
      await orders.collect(menu.menuId, paid.orderId, randomUUID(), subject);
      assert.equal(
        (await orders.fulfillment(menu.menuId, paid.orderId)).status,
        'PICKED_UP',
      );
    },
  );
  await check(
    'lost create response and search miss keep the same intent identity',
    async () => {
      const b = input();
      loseCreate = true;
      searchHidden = true;
      let o = await payments.start(b);
      assert.equal(o.intentId, undefined);
      assert.equal(o.state, 'PENDING');
      const before = creates;
      now += 31000;
      await gate();
      o = await payments.start(b);
      assert(o.intentId);
      assert.equal(creates, before);
      searchHidden = false;
      authorize(o);
      await payments.continue(menu.menuId, o.orderId);
    },
  );
  await check(
    'lost capture remains pending without trustworthy time and recovers delayed second-precision evidence',
    async () => {
      now = Math.floor(now / 1000) * 1000 + 555;
      await gate();
      const o = await payments.start(input());
      const p = authorize(o);
      loseCapture = true;
      const unresolved = await payments.continue(menu.menuId, o.orderId);
      assert.equal(unresolved.state, 'PENDING');
      assert.equal(productionReport([unresolved]).cookies, 0);
      const event = successEvent(p);
      events.push(event);
      now += 60000;
      await provider.acceptEvent(event);
      const recovered = await payments.continue(menu.menuId, o.orderId);
      assert.equal(recovered.state, 'PAID');
    },
  );
  await check(
    'unknown email send is visible and never automatically resent',
    async () => {
      const o = await payments.start(input());
      authorize(o);
      await payments.continue(menu.menuId, o.orderId);
      let sends = 0;
      const mail = new PreorderEmail(
        s.db,
        s.commerce,
        orders,
        {
          send: async () => {
            sends++;
            throw Error('Lost SES response');
          },
        },
        {
          senderName: 'Bakery',
          sender: 'sender@example.invalid',
          recipient,
          replyTo: 'support@example.invalid',
          subject: 'Confirmation',
        },
        () => now,
      );
      await mail.deliver(menu.menuId, o.orderId);
      await mail.deliver(menu.menuId, o.orderId);
      assert.equal(sends, 1);
      assert.equal(
        (await orders.confirmation(menu.menuId, o.orderId)).delivery,
        'UNKNOWN',
      );
    },
  );
  await check(
    'declined authorization is released only after canonical zero-funds cancellation',
    async () => {
      const o = await payments.start(input());
      intents.get(o.intentId).last_payment_error = { code: 'card_declined' };
      const result = await payments.continue(menu.menuId, o.orderId);
      assert.equal(result.state, 'RELEASED');
      assert.equal(intents.get(o.intentId).status, 'canceled');
    },
  );
  await check(
    'provider account, amount, metadata and live-mode mismatches fail closed',
    async () => {
      const o = await payments.start(input());
      const p = intents.get(o.intentId);
      for (const [field, value] of [
        ['livemode', true],
        ['amount', 1],
        ['capture_method', 'automatic'],
      ]) {
        const old = p[field];
        p[field] = value;
        await assert.rejects(
          () => provider.retrieve(p.id),
          /PROVIDER_IDENTITY_MISMATCH/,
        );
        p[field] = old;
      }
      p.metadata.cartId = 'legacy';
      await assert.rejects(
        () => provider.retrieve(p.id),
        /PROVIDER_IDENTITY_MISMATCH/,
      );
      delete p.metadata.cartId;
      const wrong = new PreorderStripe(
        stripe,
        s.db,
        s.commerce,
        orders,
        menu.menuId,
        { accountId: 'acct_wrong', scope: 'dev:acct_test' },
        control,
        () => now,
      );
      await assert.rejects(
        () => wrong.retrieve(p.id),
        /PROVIDER_IDENTITY_MISMATCH/,
      );
      p.last_payment_error = {};
      await payments.continue(menu.menuId, o.orderId);
    },
  );
  await check(
    'manual pause blocks new orders without blocking paid recovery',
    async () => {
      let c = await orders.capacity(menu.menuId);
      await orders.setPaused(menu.menuId, c.revision, true);
      await assert.rejects(() => payments.start(input()), /PAUSED/);
      assert.equal((await payments.start(original)).state, 'PAID');
      c = await orders.capacity(menu.menuId);
      await orders.setPaused(menu.menuId, c.revision, false);
    },
  );
  await check(
    'atomic concurrent capacity protects the shared limit across flavors',
    async () => {
      let c = await orders.capacity(menu.menuId);
      await orders.setLimit(
        menu.menuId,
        c.revision,
        c.paid + c.pending + c.retained + 3,
      );
      const results = await Promise.allSettled([
        retry(() => payments.start(input(2))),
        retry(() => payments.start(input(2))),
      ]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      c = await orders.capacity(menu.menuId);
      assert(c.paid + c.pending + c.retained <= c.limit);
      for (const r of results)
        if (r.status === 'fulfilled') {
          intents.get(r.value.intentId).last_payment_error = {};
          await payments.continue(menu.menuId, r.value.orderId);
        }
      c = await orders.capacity(menu.menuId);
      await orders.setLimit(menu.menuId, c.revision, 96);
    },
  );
  await check(
    'admission closure between read and transaction cannot reserve cookies',
    async () => {
      const before = await orders.capacity(menu.menuId);
      const raced = new PreorderRepository(
        s.db,
        s.catalog,
        s.commerce,
        pricing,
        () => now,
        {
          parseMenu: (raw) => parsePreorderMenu(raw, privateSchedule),
          admission: async (m, e) => {
            const checks = await control.admission(m, e, subject);
            await gate(false);
            return checks;
          },
        },
      );
      await assert.rejects(() => raced.begin(input()), /Transaction/);
      assert.deepEqual(await orders.capacity(menu.menuId), before);
      await gate();
    },
  );
  await check(
    'creation uncertainty beyond the safe retry horizon never reissues a create',
    async () => {
      const b = input();
      searchHidden = true;
      loseCreate = true;
      let o = await payments.start(b);
      const before = creates;
      await s.db.send(
        new UpdateCommand({
          TableName: s.commerce,
          Key: { PK: 'PREORDER#' + menu.menuId, SK: 'WORK#' + o.orderId },
          UpdateExpression: 'SET firstDispatchAt = :old, leaseUntil = :zero',
          ExpressionAttributeValues: { ':old': now - 24 * 3600000, ':zero': 0 },
        }),
      );
      o = await payments.continue(menu.menuId, o.orderId);
      assert.equal(o.state, 'PENDING');
      assert.equal(o.intentId, undefined);
      assert.equal(creates, before);
      searchHidden = false;
      o = await payments.continue(menu.menuId, o.orderId);
      assert(o.intentId);
      intents.get(o.intentId).last_payment_error = {};
      await payments.continue(menu.menuId, o.orderId);
    },
  );
  await check(
    'same checkout cannot change amount, customer or access capability',
    async () => {
      const before = creates;
      await assert.rejects(
        () =>
          payments.start({
            ...original,
            customer: { ...original.customer, name: 'Changed' },
          }),
        /IDEMPOTENCY_CONFLICT/,
      );
      await assert.rejects(
        () => payments.start({ ...original, accessToken: '0'.repeat(64) }),
        /IDEMPOTENCY_CONFLICT/,
      );
      assert.equal(creates, before);
    },
  );
  await check(
    'event lookup progresses beyond three pages without losing confirmed payment',
    async () => {
      const o = await payments.start(input());
      const p = authorize(o);
      successful(p);
      const priorEvents = [...events];
      const target = { ...successEvent(p), id: 'evt_target_deep' };
      events.splice(
        0,
        events.length,
        ...Array.from({ length: 301 }, (_, i) => ({
          ...target,
          id: 'evt_noise' + i,
          data: { object: { ...target.data.object, id: 'pi_noise' + i } },
        })),
        target,
      );
      assert.equal((await provider.retrieve(p.id)).state, 'UNKNOWN');
      const cursor = (
        await s.db.send(
          new GetCommand({
            TableName: s.commerce,
            Key: { PK: 'PREORDER#' + menu.menuId, SK: 'EVENT_LOOKUP#' + p.id },
            ConsistentRead: true,
          }),
        )
      ).Item;
      assert.equal(cursor.after, 'evt_noise299');
      assert.equal((await provider.retrieve(p.id)).state, 'SUCCEEDED');
      assert.equal(
        (await payments.continue(menu.menuId, o.orderId)).state,
        'PAID',
      );
      events.splice(0, events.length, ...priorEvents);
    },
  );
  await check(
    'exhausted recovery budget cannot dispatch a provider call',
    async () => {
      const short = new PreorderStripe(
        stripe,
        s.db,
        s.commerce,
        orders,
        menu.menuId,
        { accountId: 'acct_test', scope: 'dev:acct_test' },
        control,
        () => now,
        now + 1000,
      );
      await assert.rejects(
        () => short.retrieve(paid.intentId),
        /RECOVERY_BUDGET_EXHAUSTED/,
      );
    },
  );
  let deadlineOrder, lateOrder, delayedOrder, crossingOrder, observationOrder;
  await check(
    'prepare independent deadline, delayed-success and late-refund cases',
    async () => {
      observationOrder = await payments.start(input());
      authorize(observationOrder);
      crossingOrder = await payments.start(input());
      authorize(crossingOrder);
      deadlineOrder = await payments.start(input());
      authorize(deadlineOrder);
      lateOrder = await payments.start(input());
      authorize(lateOrder);
      delayedOrder = await payments.start(input());
      const p = authorize(delayedOrder);
      now = Date.parse(menu.closesAt) - 500;
      successful(p);
      events.push(successEvent(p));
    },
  );
  await check(
    'predeadline successful response stays on-time when validation crosses cutoff',
    async () => {
      now = Date.parse(menu.closesAt) - 1;
      await gate();
      const originalCapture = stripe.paymentIntents.capture,
        originalOrder = orders.order.bind(orders);
      let afterResponse = false;
      stripe.paymentIntents.capture = async (...args) => {
        const p = await originalCapture(...args);
        afterResponse = true;
        return p;
      };
      orders.order = async (...args) => {
        const o = await originalOrder(...args);
        if (afterResponse) {
          now = Date.parse(menu.closesAt) + 1;
          afterResponse = false;
        }
        return o;
      };
      try {
        const o = await payments.continue(
          menu.menuId,
          observationOrder.orderId,
        );
        assert.equal(o.state, 'PAID');
        assert(Date.parse(o.completedAt) < Date.parse(menu.closesAt));
      } finally {
        stripe.paymentIntents.capture = originalCapture;
        orders.order = originalOrder;
      }
    },
  );
  await check(
    'deadline crossing during final admission read dispatches no capture',
    async () => {
      now = Date.parse(menu.closesAt) - 1;
      await gate();
      let reads = 0;
      const crossingControl = {
        permits: async (...args) => {
          const value = await control.permits(...args);
          if (++reads === 3) now = Date.parse(menu.closesAt);
          return value;
        },
      };
      const crossing = new PreorderStripe(
        stripe,
        s.db,
        s.commerce,
        orders,
        menu.menuId,
        { accountId: 'acct_test', scope: 'dev:acct_test' },
        crossingControl,
        () => now,
      );
      const before = captures;
      const evidence = await crossing.advance(crossingOrder.intentId);
      assert.equal(captures, before);
      assert.equal(evidence.state, 'UNKNOWN');
      assert.equal(reads, 3);
      assert.equal(
        (await payments.continue(menu.menuId, crossingOrder.orderId)).state,
        'RELEASED',
      );
    },
  );
  await check(
    'deadline cancels uncaptured authorization without a capture dispatch',
    async () => {
      now = Date.parse(menu.closesAt);
      const before = captures;
      const o = await payments.continue(menu.menuId, deadlineOrder.orderId);
      assert.equal(o.state, 'RELEASED');
      assert.equal(captures, before);
      await assert.rejects(() => payments.start(input()), /CLOSED/);
    },
  );
  await check(
    'webhook delayed across deadline preserves on-time paid production',
    async () => {
      const o = await payments.continue(menu.menuId, delayedOrder.orderId);
      assert.equal(o.state, 'PAID');
    },
  );
  await check(
    'late success refunds once; lost refund response retains hold until canonical refund',
    async () => {
      const p = intents.get(lateOrder.intentId);
      successful(p);
      events.push(successEvent(p));
      loseRefund = true;
      let o = await payments.continue(menu.menuId, lateOrder.orderId);
      assert.equal(o.state, 'REFUND_REQUIRED');
      const before = refundCalls;
      o = await payments.continue(menu.menuId, lateOrder.orderId);
      assert.equal(o.state, 'REFUNDED');
      assert.equal(refundCalls, before);
      assert.equal(productionReport([o]).cookies, 0);
    },
  );
  await check(
    'closed timed gate cannot expose a new payment form',
    async () => {
      await gate(false);
      assert.deepEqual(
        await provider.customerAction(deadlineOrder.intentId),
        {},
      );
      assert.equal(
        await control.permits(menu.menuId, recipient, subject),
        undefined,
      );
    },
  );
  console.log(
    JSON.stringify({
      passed: checked,
      privateMenu: !!privateSchedule,
      creates,
      captures,
      cancels,
      refundCalls,
      capacity: await orders.capacity(menu.menuId),
    }),
  );
} finally {
  await s.close();
}
