// Provider-neutral candidate. No Stripe client, AWS configuration or live entrypoint.
import { randomUUID } from 'node:crypto';
import {
  GetCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { PreorderRepository } from './preorder-repository';
import { fail, type Preorder, type ProviderOutcome } from './preorder-domain';
export interface PreorderPaymentProvider {
  find(commandKey: string): Promise<ProviderOutcome | undefined>;
  create(input: {
    commandKey: string;
    orderId: string;
    menuId: string;
    quoteId: string;
    amountCents: number;
    currency: string;
    deadline: string;
  }): Promise<ProviderOutcome>;
  retrieve(intentId: string): Promise<ProviderOutcome>;
  // Explicit financial progression; canonical retrieval itself stays read-only.
  advance?(intentId: string): Promise<ProviderOutcome>;
  refund(input: {
    commandKey: string;
    intentId: string;
    amountCents: number;
  }): Promise<ProviderOutcome>;
}
const conditional = (e: unknown) =>
  e instanceof Error && e.name === 'ConditionalCheckFailedException';
export class PreorderPayments {
  constructor(
    private orders: PreorderRepository,
    private db: DynamoDBDocumentClient,
    private commerce: string,
    private provider: PreorderPaymentProvider,
    private now = Date.now,
  ) {}
  async start(input: Parameters<PreorderRepository['begin']>[0]) {
    if (!input.accessToken || !/^[a-f0-9]{64}$/.test(input.accessToken))
      return fail('ORDER_ACCESS_REQUIRED');
    const o = await this.orders.begin(input);
    return this.continue(o.quote.menuId, o.orderId);
  }
  async continue(menuId: string, orderId: string): Promise<Preorder> {
    let o = await this.orders.order(menuId, orderId);
    if (!o) return fail('ORDER_NOT_FOUND');
    if (o.state === 'PAID') {
      await this.orders.confirmPaid(menuId, orderId);
      return o;
    }
    if (['RELEASED', 'REFUNDED'].includes(o.state)) return o;
    if (o.intentId) return this.reconcile(menuId, orderId);
    const Key = { PK: 'PREORDER#' + menuId, SK: 'WORK#' + orderId };
    const row = (
      await this.db.send(
        new GetCommand({ TableName: this.commerce, Key, ConsistentRead: true }),
      )
    ).Item;
    if (
      !row ||
      row.kind !== 'CREATE_INTENT' ||
      row.providerKey !== 'preorder:create:' + orderId ||
      row.quoteId !== o.quote.quoteId
    )
      return fail('PAYMENT_WORK_INVALID');
    const known = await this.provider.find(row.providerKey);
    if (known) {
      await this.orders.bindIntent(menuId, orderId, known.intentId);
      return this.reconcile(menuId, orderId);
    }
    if (this.now() >= Date.parse(o.quote.closesAt) && !row.firstDispatchAt)
      return this.orders.expireUndispatched(menuId, orderId);
    // Once dispatch may have occurred, lack of an answer is not evidence of no charge.
    if (
      this.now() >= Date.parse(o.quote.closesAt) ||
      (row.firstDispatchAt && this.now() - row.firstDispatchAt >= 23 * 3600000)
    )
      return o;
    const token = randomUUID(),
      now = this.now();
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.commerce,
          Key,
          UpdateExpression:
            'SET leaseToken = :token, leaseUntil = :until, firstDispatchAt = if_not_exists(firstDispatchAt, :now)',
          ConditionExpression:
            'kind = :kind AND (attribute_not_exists(leaseUntil) OR leaseUntil <= :now)',
          ExpressionAttributeValues: {
            ':token': token,
            ':until': now + 30000,
            ':now': now,
            ':kind': 'CREATE_INTENT',
          },
        }),
      );
    } catch (e) {
      if (conditional(e)) return (await this.orders.order(menuId, orderId))!;
      throw e;
    }
    try {
      // Check again after durable dispatch ownership. A crossing deadline leaves a visible hold.
      if (this.now() >= Date.parse(o.quote.closesAt)) return o;
      const intent = await this.provider.create({
        commandKey: row.providerKey,
        orderId,
        menuId,
        quoteId: o.quote.quoteId,
        amountCents: o.quote.totalCents,
        currency: o.quote.currency,
        deadline: o.quote.closesAt,
      });
      if (
        intent.amountCents !== o.quote.totalCents ||
        intent.currency !== o.quote.currency
      )
        return fail('PROVIDER_IDENTITY_MISMATCH');
      o = await this.orders.bindIntent(menuId, orderId, intent.intentId);
      return this.reconcile(menuId, orderId);
    } catch (e) {
      if (e instanceof Error && e.message === 'PROVIDER_IDENTITY_MISMATCH')
        throw e;
      // The caller recovers this same checkout. Never cancel or create a replacement identity.
      return (await this.orders.order(menuId, orderId))!;
    }
  }
  async reconcile(menuId: string, orderId: string) {
    let o = await this.orders.order(menuId, orderId);
    if (!o?.intentId) return fail('PAYMENT_NOT_BOUND');
    const evidence = this.provider.advance
      ? await this.provider.advance(o.intentId)
      : await this.provider.retrieve(o.intentId);
    if (evidence.completedAt && Date.parse(evidence.completedAt) > this.now())
      return fail('PROVIDER_TIME_INVALID');
    // A canonical terminal observation prevents stale webhooks from reversing a refund.
    o = await this.orders.reconcile(menuId, orderId, evidence);
    if (o.state === 'REFUND_REQUIRED') {
      try {
        const refund = await this.provider.refund({
          commandKey: 'preorder:late-refund:' + orderId,
          intentId: o.intentId!,
          amountCents: o.quote.totalCents,
        });
        o = await this.orders.reconcile(menuId, orderId, refund);
      } catch {
        return o;
      }
    }
    if (o.state === 'PAID') await this.orders.confirmPaid(menuId, orderId);
    return o;
  }
}
