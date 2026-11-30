import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { SSMClient } from '@aws-sdk/client-ssm';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { z } from 'zod';
import { recoverPreorders } from './preorder-recovery';
import {
  hostedConfig,
  hostedEmailConfig,
  devPricing,
} from './preorder-hosted-config';
import { PreorderRepository } from './preorder-repository';
import { PreorderControl } from './preorder-control';
import { PreorderStripe } from './preorder-stripe';
import { PreorderPayments } from './preorder-payments';
import { PreorderEmail } from './preorder-email';
import { publicPreorder, orderAccess } from './preorder-hosted-service';
import { stripeClient } from './stripe-provider';
import { secretLoader, paymentIdentity } from './payment-runtime';
import { bagSchema, PreorderError } from './preorder-domain';
import { customerSchema } from './payment-domain';
import { idSchema } from './domain';
import { parsePreorderMenu } from './preorder-acceptance';
const ssm = new SSMClient({ region: 'us-east-2', maxAttempts: 1 });
const loadKey = secretLoader(
  ssm,
  '/batch-and-batter/dev/stripe/preorder-payment-worker-key',
);
const loadWebhook = secretLoader(
  ssm,
  '/batch-and-batter/dev/stripe/preorder-webhook-signing-secret',
);
const startSchema = z.strictObject({
  bag: bagSchema,
  pickupDate: z.iso.date(),
  quoteId: z.string().regex(/^[a-f0-9]{64}$/),
  customer: customerSchema,
  accessToken: z.string().regex(/^[a-f0-9]{64}$/),
});
export async function handler(
  input: unknown,
  context?: { getRemainingTimeInMillis(): number },
) {
  const invokedAt = Date.now();
  const remaining = () =>
    Math.min(
      context?.getRemainingTimeInMillis() ?? 60000,
      60000 - (Date.now() - invokedAt),
    );
  let databaseBudgetUntil = Infinity;
  const c = hostedConfig();
  const client = new DynamoDBClient({
    region: c.region,
    maxAttempts: 1,
    requestHandler: {
      connectionTimeout: 500,
      requestTimeout: 2000,
      throwOnRequestTimeout: true,
    },
  });
  client.middlewareStack.add(
    (next) => async (args) => {
      if (Date.now() + 2500 >= databaseBudgetUntil)
        throw Error('PREORDER_WORK_BUDGET_EXHAUSTED');
      return next(args);
    },
    { step: 'initialize', name: 'preorderWorkBudget' },
  );
  const db = DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true },
  });
  const control = new PreorderControl(db, c.operations, Date.now, c.acceptance);
  const orders = new PreorderRepository(
    db,
    c.catalog,
    c.commerce,
    devPricing,
    Date.now,
    {
      confirmationDelivery: 'PENDING',
      parseMenu: (raw) => parsePreorderMenu(raw, c.acceptance),
      admission: (menuId, email) => control.admission(menuId, email, c.owner),
    },
  );
  const email = new PreorderEmail(
    db,
    c.commerce,
    orders,
    new SESv2Client({
      region: c.region,
      maxAttempts: 1,
      requestHandler: {
        connectionTimeout: 500,
        requestTimeout: 3000,
        throwOnRequestTimeout: true,
      },
    }),
    hostedEmailConfig(),
  );
  const stripe = stripeClient(await loadKey()),
    identity = paymentIdentity();
  const runtime = (menuId: string, budgetUntil = invokedAt + 24000) => {
    idSchema.parse(menuId);
    const provider = new PreorderStripe(
      stripe,
      db,
      c.commerce,
      orders,
      menuId,
      identity,
      control,
      Date.now,
      budgetUntil,
    );
    return {
      provider,
      payments: new PreorderPayments(orders, db, c.commerce, provider),
    };
  };
  // API Gateway envelopes can only enter the signature-authenticated branch.
  if (input && typeof input === 'object' && 'requestContext' in input) {
    const event = input as {
      routeKey?: string;
      body?: string;
      isBase64Encoded?: boolean;
      headers?: Record<string, string>;
    };
    if (
      event.routeKey !== 'POST /preorder/stripe-webhook' ||
      typeof event.body !== 'string' ||
      event.body.length > 262144
    )
      return { statusCode: 400, body: '' };
    try {
      const raw = Buffer.from(
        event.body,
        event.isBase64Encoded ? 'base64' : 'utf8',
      );
      const signature =
        Object.entries(event.headers ?? {}).find(
          ([k]) => k.toLowerCase() === 'stripe-signature',
        )?.[1] ?? '';
      const verified = stripe.webhooks.constructEvent(
        raw,
        signature,
        await loadWebhook(),
        300,
      );
      if (verified.type !== 'payment_intent.succeeded')
        return { statusCode: 400, body: '' };
      const metadata = verified.data.object.metadata;
      const menuId = idSchema.parse(metadata.menuId),
        { provider, payments } = runtime(menuId);
      const orderId = await provider.acceptEvent(verified);
      const o = await orders.order(menuId, orderId);
      if (!o) throw Error('ORDER_UNAVAILABLE');
      if (!o.intentId) {
        const work = (
          await db.send(
            new GetCommand({
              TableName: c.commerce,
              Key: { PK: 'PREORDER#' + menuId, SK: 'WORK#' + orderId },
              ConsistentRead: true,
            }),
          )
        ).Item;
        if (
          !work?.firstDispatchAt ||
          work.providerKey !== 'preorder:create:' + orderId
        )
          throw Error('PAYMENT_WORK_INVALID');
        await orders.bindIntent(menuId, orderId, verified.data.object.id);
      }
      await payments.continue(menuId, orderId);
      await email.deliver(menuId, orderId);
      return { statusCode: 200, body: '' };
    } catch {
      return { statusCode: 503, body: '' };
    }
  }
  const envelope = z
    .discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('api'),
        subject: z.string(),
        action: z.enum(['begin', 'recover', 'payment-action']),
        body: z.unknown(),
      }),
      z.strictObject({ kind: z.literal('scheduled'), version: z.literal(1) }),
    ])
    .parse(input);
  if (envelope.kind === 'api') {
    if (envelope.subject !== c.owner) return { error: 'FORBIDDEN' };
    try {
      if (envelope.action === 'begin') {
        const b = startSchema.parse(envelope.body),
          { payments } = runtime(b.bag.menuId);
        const o = await payments.start(b);
        await email.deliver(o.quote.menuId, o.orderId);
        return { value: await publicPreorder(orders, o) };
      }
      const b = orderAccess.parse(envelope.body);
      const original = await orders.authorized(
          b.menuId,
          b.orderId,
          b.accessToken,
        ),
        { payments, provider } = runtime(b.menuId);
      if (envelope.action === 'payment-action')
        return {
          value:
            original.state === 'PENDING' && original.intentId
              ? await provider.customerAction(original.intentId)
              : {},
        };
      const o = await payments.continue(b.menuId, b.orderId);
      await email.deliver(b.menuId, b.orderId);
      return { value: await publicPreorder(orders, o) };
    } catch (e) {
      return {
        error:
          e instanceof PreorderError
            ? e.code
            : e instanceof z.ZodError
              ? 'INVALID_REQUEST'
              : 'PAYMENT_RECOVERY_REQUIRED',
      };
    }
  }
  return recoverPreorders({
    db,
    tables: c,
    remaining,
    runOrder: async (menuId, orderId, budgetUntil) => {
      databaseBudgetUntil = budgetUntil;
      try {
        const { payments } = runtime(menuId, budgetUntil);
        await payments.continue(menuId, orderId);
        await email.deliver(menuId, orderId);
      } finally {
        databaseBudgetUntil = Infinity;
      }
    },
  });
}
