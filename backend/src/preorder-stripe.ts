import type Stripe from 'stripe';
import {
  GetCommand,
  PutCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';
import {
  digest,
  fail,
  type Preorder,
  type ProviderOutcome,
} from './preorder-domain';
import type { PreorderRepository } from './preorder-repository';
import type { PreorderPaymentProvider } from './preorder-payments';
import type { PreorderControl } from './preorder-control';
import { STRIPE_API_VERSION } from './stripe-provider';
const MODEL = 'WEEKLY_PREORDER_V1';
const horizon = 23 * 3600000;
type Transport = Pick<
  Stripe,
  'accounts' | 'paymentIntents' | 'refunds' | 'events'
>;
const conditional = (e: unknown) =>
  e instanceof Error && e.name === 'ConditionalCheckFailedException';
/** Separate versioned identity contract. Never imports legacy Cart/Drop metadata. */
export class PreorderStripe implements PreorderPaymentProvider {
  private verified = false;
  constructor(
    private stripe: Transport,
    private db: DynamoDBDocumentClient,
    private table: string,
    private orders: PreorderRepository,
    private menuId: string,
    private identity: { accountId: string; scope: string },
    private control: PreorderControl,
    private now = Date.now,
    private budgetUntil = Infinity,
  ) {
    const methods = {
      accounts: ['retrieve'],
      paymentIntents: ['search', 'create', 'retrieve', 'capture', 'cancel'],
      refunds: ['list', 'create'],
      events: ['list'],
    } as const;
    this.stripe = Object.fromEntries(
      Object.entries(methods).map(([group, names]) => {
        const resource = stripe[group as keyof Transport];
        return [
          group,
          Object.fromEntries(
            names.map((name) => [
              name,
              (...args: unknown[]) => {
                if (this.now() + 3500 >= this.budgetUntil)
                  return fail('RECOVERY_BUDGET_EXHAUSTED');
                const fn = Reflect.get(resource, name) as (
                  ...args: unknown[]
                ) => unknown;
                return Reflect.apply(fn, resource, args);
              },
            ]),
          ),
        ];
      }),
    ) as unknown as Transport;
  }
  private key(sk: string) {
    return { PK: 'PREORDER#' + this.menuId, SK: sk };
  }
  private async row(sk: string) {
    return (
      await this.db.send(
        new GetCommand({
          TableName: this.table,
          Key: this.key(sk),
          ConsistentRead: true,
        }),
      )
    ).Item;
  }
  private async account() {
    if (!this.verified) {
      if (
        (await this.stripe.accounts.retrieve(null)).id !==
        this.identity.accountId
      )
        return fail('PROVIDER_IDENTITY_MISMATCH');
      this.verified = true;
    }
  }
  private async order(id: string) {
    const o = await this.orders.order(this.menuId, id);
    if (!o || o.quote.menuId !== this.menuId)
      return fail('PROVIDER_IDENTITY_MISMATCH');
    return o;
  }
  private metadata(o: Preorder) {
    return {
      environment: 'dev',
      model: MODEL,
      menuId: this.menuId,
      orderId: o.orderId,
      quoteId: o.quote.quoteId,
      scope: this.identity.scope,
    };
  }
  private async validate(p: Stripe.PaymentIntent) {
    const o = await this.order(p.metadata.orderId ?? '');
    const metadata = this.metadata(o);
    if (
      p.livemode !== false ||
      p.capture_method !== 'manual' ||
      p.confirmation_method !== 'automatic' ||
      p.payment_method_types.length !== 1 ||
      p.payment_method_types[0] !== 'card' ||
      p.currency !== 'usd' ||
      p.amount !== o.quote.totalCents ||
      (o.intentId && p.id !== o.intentId) ||
      Object.keys(p.metadata).length !== Object.keys(metadata).length ||
      Object.entries(metadata).some(([k, v]) => p.metadata[k] !== v)
    )
      return fail('PROVIDER_IDENTITY_MISMATCH');
    return o;
  }
  private async canonical(id: string) {
    await this.account();
    const p = await this.stripe.paymentIntents.retrieve(id);
    if (p.id !== id) return fail('PROVIDER_IDENTITY_MISMATCH');
    await this.validate(p);
    return p;
  }
  private async evidence(
    p: Stripe.PaymentIntent,
    at: number,
    source: 'event' | 'observation',
    eventId: string,
  ) {
    const o = await this.validate(p);
    const lower =
      source === 'event'
        ? Math.floor(Date.parse(o.startedAt) / 1000) * 1000
        : Date.parse(o.startedAt);
    if (
      p.status !== 'succeeded' ||
      p.amount_received !== p.amount ||
      at < lower ||
      at > this.now()
    )
      return fail('PROVIDER_TIME_INVALID');
    // First observation remains immutable. An earlier provider event can separately establish timing.
    const sk = 'SUCCESS#' + p.id + '#' + source;
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: {
            ...this.key(sk),
            at,
            source,
            eventId,
            intentId: p.id,
            orderId: o.orderId,
            amountCents: p.amount,
            currency: p.currency,
            scope: this.identity.scope,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
    } catch (e) {
      if (!conditional(e)) throw e;
    }
  }
  async acceptEvent(event: Stripe.Event) {
    await this.account();
    if (
      event.livemode ||
      event.api_version !== STRIPE_API_VERSION ||
      event.account ||
      event.type !== 'payment_intent.succeeded'
    )
      return fail('PROVIDER_EVENT_INVALID');
    const raw = event.data.object as Stripe.PaymentIntent;
    await this.validate(raw);
    if (
      !Number.isSafeInteger(event.created) ||
      event.created <= 0 ||
      raw.status !== 'succeeded' ||
      raw.amount_received !== raw.amount ||
      raw.amount_capturable !== 0
    )
      return fail('PROVIDER_EVENT_INVALID');
    const p = await this.canonical(raw.id);
    // Receipt is persisted before webhook acknowledgement; canonical state supplies financial truth.
    if (p.status !== 'succeeded') return fail('PROVIDER_EVENT_INVALID');
    await this.evidence(p, event.created * 1000, 'event', event.id);
    return p.metadata.orderId;
  }
  private async completion(p: Stripe.PaymentIntent) {
    let event = await this.row('SUCCESS#' + p.id + '#event');
    const observed = await this.row('SUCCESS#' + p.id + '#observation');
    const o = await this.validate(p);
    if (!event && (!observed || observed.at >= Date.parse(o.quote.closesAt))) {
      // Persist bounded search progress so old success evidence cannot starve behind
      // a busy shared test account. A complete pass resets to discover later events.
      const sk = 'EVENT_LOOKUP#' + p.id;
      let cursor = await this.row(sk);
      let revision = cursor?.revision ?? 0;
      let after: string | undefined = cursor?.after ?? undefined;
      const upper = cursor?.upper ?? Math.floor(this.now() / 1000);
      for (let page = 0; page < 3; page++) {
        const events = await this.stripe.events.list({
          type: 'payment_intent.succeeded',
          created: {
            gte: Math.floor(Date.parse(o.startedAt) / 1000),
            lte: upper,
          },
          limit: 100,
          ...(after ? { starting_after: after } : {}),
        });
        const match = events.data.find(
          (e) => (e.data.object as Stripe.PaymentIntent).id === p.id,
        );
        if (match) {
          await this.acceptEvent(match);
          event = await this.row('SUCCESS#' + p.id + '#event');
          break;
        }
        const more = events.has_more && events.data.length > 0;
        after = more ? events.data.at(-1)!.id : undefined;
        try {
          await this.db.send(
            new PutCommand({
              TableName: this.table,
              Item: {
                ...this.key(sk),
                revision: revision + 1,
                after: after ?? null,
                upper: more ? upper : null,
              },
              ConditionExpression: revision
                ? 'revision = :revision'
                : 'attribute_not_exists(PK)',
              ...(revision
                ? { ExpressionAttributeValues: { ':revision': revision } }
                : {}),
            }),
          );
          revision++;
        } catch (e) {
          if (conditional(e)) break;
          throw e;
        }
        if (!more) break;
      }
    }
    const valid = [event, observed].filter(
      (v) =>
        v &&
        (v.source === 'event' || v.at < Date.parse(o.quote.closesAt)) &&
        v.intentId === p.id &&
        v.orderId === o.orderId &&
        v.amountCents === p.amount &&
        v.currency === p.currency &&
        v.scope === this.identity.scope,
    );
    return valid.sort((a, b) => a!.at - b!.at)[0];
  }
  private async snapshot(p: Stripe.PaymentIntent): Promise<ProviderOutcome> {
    await this.validate(p);
    const base = {
      intentId: p.id,
      eventId: 'canonical:' + p.id,
      amountCents: p.amount,
      currency: p.currency,
      amountReceivedCents: p.amount_received,
    };
    if (
      p.status === 'canceled' &&
      p.amount_received === 0 &&
      p.amount_capturable === 0
    )
      return { ...base, state: 'CANCELED' };
    if (p.status !== 'succeeded') return { ...base, state: 'UNKNOWN' };
    let refunded = 0,
      after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const refunds = await this.stripe.refunds.list({
        payment_intent: p.id,
        limit: 100,
        ...(after ? { starting_after: after } : {}),
      });
      for (const r of refunds.data) {
        if (r.payment_intent !== p.id || r.currency !== p.currency)
          return fail('PROVIDER_IDENTITY_MISMATCH');
        if (r.status === 'succeeded') refunded += r.amount;
      }
      if (!refunds.has_more) {
        if (refunded === p.amount && p.amount_received === p.amount)
          return { ...base, state: 'REFUNDED', amountRefundedCents: refunded };
        if (refunded !== 0) return fail('FINANCIAL_EXCEPTION');
        const evidence = await this.completion(p);
        return evidence
          ? {
              ...base,
              state: 'SUCCEEDED',
              completedAt: new Date(evidence.at).toISOString(),
              completionPrecision:
                evidence.source === 'event' ? 'second' : 'millisecond',
              eventId: evidence.eventId,
            }
          : { ...base, state: 'UNKNOWN' };
      }
      after = refunds.data.at(-1)?.id;
      if (!after) break;
    }
    return { ...base, state: 'UNKNOWN' };
  }
  async find(commandKey: string) {
    if (!/^preorder:create:[a-f0-9]{64}$/.test(commandKey))
      return fail('PAYMENT_WORK_INVALID');
    const o = await this.order(commandKey.slice('preorder:create:'.length));
    const link = await this.row('PAYMENT#' + o.orderId);
    if (link) return this.retrieve(link.intentId);
    await this.account();
    const found = await this.stripe.paymentIntents.search({
      query: `metadata['model']:'${MODEL}' AND metadata['orderId']:'${o.orderId}'`,
      limit: 2,
    });
    if (found.has_more || found.data.length > 1)
      return fail('FINANCIAL_EXCEPTION');
    if (found.data.length)
      return this.snapshot(await this.canonical(found.data[0].id));
    return undefined; // Search is eventually consistent; coordinator preserves the hold and original key.
  }
  async create(input: Parameters<PreorderPaymentProvider['create']>[0]) {
    const o = await this.order(input.orderId);
    if (
      input.menuId !== this.menuId ||
      input.quoteId !== o.quote.quoteId ||
      input.amountCents !== o.quote.totalCents ||
      input.currency !== 'usd' ||
      input.deadline !== o.quote.closesAt ||
      input.commandKey !== 'preorder:create:' + o.orderId
    )
      return fail('PROVIDER_IDENTITY_MISMATCH');
    await this.account();
    if (
      !(await this.control.permits(this.menuId, o.customer.email)) ||
      this.now() >= Date.parse(o.quote.closesAt)
    )
      return fail('PAYMENT_ADMISSION_CLOSED');
    const p = await this.stripe.paymentIntents.create(
      {
        amount: o.quote.totalCents,
        currency: 'usd',
        capture_method: 'manual',
        confirmation_method: 'automatic',
        payment_method_types: ['card'],
        metadata: this.metadata(o),
      },
      { idempotencyKey: input.commandKey },
    );
    await this.validate(p);
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { ...this.key('PAYMENT#' + o.orderId), intentId: p.id },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
    } catch (e) {
      if (
        !conditional(e) ||
        (await this.row('PAYMENT#' + o.orderId))?.intentId !== p.id
      )
        throw e;
    }
    return this.snapshot(p);
  }
  async retrieve(id: string) {
    return this.snapshot(await this.canonical(id));
  }
  private async command(
    p: Stripe.PaymentIntent,
    kind: 'capture' | 'cancel' | 'refund',
    params: object,
    dispatch: (key: string) => Promise<unknown>,
    guard: () => Promise<boolean> = async () => true,
  ) {
    const o = await this.validate(p),
      sk = 'COMMAND#' + o.orderId + '#' + kind;
    const fingerprint = digest([p.id, kind, params, this.identity.scope]);
    const prior = await this.row(sk),
      now = this.now();
    if (
      prior &&
      (prior.fingerprint !== fingerprint ||
        now - prior.firstDispatchAt >= horizon)
    )
      return false;
    if (!(await guard())) return false;
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: this.key(sk),
          UpdateExpression:
            'SET fingerprint = if_not_exists(fingerprint, :fp), firstDispatchAt = if_not_exists(firstDispatchAt, :now), leaseUntil = :until, leaseToken = :token',
          ConditionExpression:
            '(attribute_not_exists(fingerprint) OR fingerprint = :fp) AND (attribute_not_exists(firstDispatchAt) OR firstDispatchAt > :oldest) AND (attribute_not_exists(leaseUntil) OR leaseUntil <= :now)',
          ExpressionAttributeValues: {
            ':fp': fingerprint,
            ':now': now,
            ':oldest': now - horizon,
            ':until': now + 30000,
            ':token': randomUUID(),
          },
        }),
      );
    } catch (e) {
      if (conditional(e)) return false;
      throw e;
    }
    if (
      !(await guard()) ||
      this.now() - (prior?.firstDispatchAt ?? now) >= horizon
    )
      return false;
    await dispatch('preorder:' + kind + ':' + o.orderId);
    return true;
  }
  async advance(id: string) {
    let p = await this.canonical(id);
    const o = await this.validate(p);
    let admissionUntil = 0;
    const allowed = async () => {
      const gate = await this.control.permits(this.menuId, o.customer.email);
      admissionUntil = gate ? Date.parse(gate.validUntil) : 0;
      return (
        !!gate &&
        this.now() < Date.parse(o.quote.closesAt) &&
        this.now() < admissionUntil
      );
    };
    try {
      if (
        p.status === 'requires_capture' &&
        p.amount_capturable === p.amount &&
        p.amount_received === 0 &&
        (await allowed())
      ) {
        // Single capture is Stripe's default; final_capture requires multicapture.
        const params = { amount_to_capture: p.amount };
        await this.command(
          p,
          'capture',
          params,
          async (key) => {
            if (
              this.now() >= Date.parse(o.quote.closesAt) ||
              this.now() >= admissionUntil
            )
              return fail('PAYMENT_ADMISSION_CLOSED');
            const result = await this.stripe.paymentIntents.capture(
              p.id,
              params,
              { idempotencyKey: key },
            );
            const observedAt = this.now();
            if (result.status === 'succeeded')
              await this.evidence(
                result,
                observedAt,
                'observation',
                'capture-observed:' + result.id,
              );
            else await this.validate(result);
          },
          allowed,
        );
      } else if (
        [
          'requires_payment_method',
          'requires_confirmation',
          'requires_action',
          'requires_capture',
        ].includes(p.status) &&
        (!(await allowed()) || !!p.last_payment_error)
      ) {
        const params = { cancellation_reason: 'abandoned' as const };
        await this.command(p, 'cancel', params, (key) =>
          this.stripe.paymentIntents.cancel(p.id, params, {
            idempotencyKey: key,
          }),
        );
      }
    } catch (e) {
      if (
        e instanceof Error &&
        ['PROVIDER_IDENTITY_MISMATCH', 'FINANCIAL_EXCEPTION'].includes(
          e.message,
        )
      )
        throw e;
      // Unknown dispatch retains its original command and capacity. Canonical recovery follows.
    }
    p = await this.canonical(id);
    return this.snapshot(p);
  }
  async refund(input: Parameters<PreorderPaymentProvider['refund']>[0]) {
    const p = await this.canonical(input.intentId),
      o = await this.validate(p);
    if (
      input.commandKey !== 'preorder:late-refund:' + o.orderId ||
      input.amountCents !== p.amount ||
      o.state !== 'REFUND_REQUIRED'
    )
      return fail('PROVIDER_IDENTITY_MISMATCH');
    const current = await this.snapshot(p);
    if (current.state === 'REFUNDED') return current;
    if (current.state !== 'SUCCEEDED') return current;
    const params = {
      payment_intent: p.id,
      amount: p.amount,
      metadata: {
        model: MODEL,
        orderId: o.orderId,
        reason: 'AFTER_ORDERING_DEADLINE',
      },
    };
    await this.command(p, 'refund', params, (key) =>
      this.stripe.refunds.create(params, { idempotencyKey: key }),
    );
    return this.retrieve(p.id);
  }
  async customerAction(id: string) {
    const p = await this.canonical(id),
      o = await this.validate(p);
    if (
      !(await this.control.permits(this.menuId, o.customer.email)) ||
      this.now() >= Date.parse(o.quote.closesAt) ||
      ![
        'requires_payment_method',
        'requires_confirmation',
        'requires_action',
      ].includes(p.status)
    )
      return {};
    if (!p.client_secret?.startsWith(p.id + '_secret_'))
      return fail('PROVIDER_IDENTITY_MISMATCH');
    return { clientSecret: p.client_secret };
  }
}
