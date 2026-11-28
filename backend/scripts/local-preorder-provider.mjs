// SIMULATION ONLY. Provider records live in the same disposable LOCAL table.
import {
  GetCommand,
  PutCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { createHash } from 'node:crypto';
const hash = (v) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
export class LocalPreorderProvider {
  constructor(db, table, now) {
    this.db = db;
    this.table = table;
    this.now = now;
    this.loseCreateOnce = false;
    this.refundUnavailable = false;
  }
  async row(intentId) {
    return (
      await this.db.send(
        new GetCommand({
          TableName: this.table,
          Key: { PK: 'SIMULATED_PROVIDER#' + intentId, SK: 'STATE' },
          ConsistentRead: true,
        }),
      )
    ).Item;
  }
  async find(key) {
    const r = await this.row('pi_sim_' + hash(key));
    return r?.evidence;
  }
  async create(input) {
    const intentId = 'pi_sim_' + hash(input.commandKey),
      prior = await this.row(intentId),
      fingerprint = hash(input);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw Error('PROVIDER_IDEMPOTENCY_CONFLICT');
      return prior.evidence;
    }
    if (this.now() >= Date.parse(input.deadline))
      throw Error('DEADLINE_PASSED');
    const evidence = {
      intentId,
      eventId: 'evt_sim_created_' + intentId,
      amountCents: input.amountCents,
      currency: input.currency,
      state: 'UNKNOWN',
      amountReceivedCents: 0,
    };
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: {
            PK: 'SIMULATED_PROVIDER#' + intentId,
            SK: 'STATE',
            fingerprint,
            input,
            revision: 1,
            createCount: 1,
            captureCount: 0,
            refundCount: 0,
            evidence,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
    } catch (e) {
      const saved = await this.row(intentId);
      if (saved?.fingerprint === fingerprint) return saved.evidence;
      throw e;
    }
    if (this.loseCreateOnce) {
      this.loseCreateOnce = false;
      throw Error('SIMULATED_RESPONSE_LOST');
    }
    return evidence;
  }
  async retrieve(intentId) {
    const r = await this.row(intentId);
    if (!r) throw Error('PROVIDER_UNAVAILABLE');
    return r.evidence;
  }
  async transition(intentId, state) {
    if (!['SUCCEEDED', 'CANCELED', 'UNKNOWN'].includes(state))
      throw Error('INVALID_SIMULATION');
    const r = await this.row(intentId);
    if (!r) throw Error('PROVIDER_UNAVAILABLE');
    if (r.evidence.state === state) return r.evidence;
    if (r.evidence.state !== 'UNKNOWN') throw Error('PROVIDER_TERMINAL');
    const e = {
      ...r.evidence,
      state,
      eventId: 'evt_sim_' + state + '_' + intentId,
      amountReceivedCents: state === 'SUCCEEDED' ? r.evidence.amountCents : 0,
      ...(state === 'SUCCEEDED'
        ? { completedAt: new Date(this.now()).toISOString() }
        : {}),
    };
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          ...r,
          revision: r.revision + 1,
          captureCount: state === 'SUCCEEDED' ? 1 : 0,
          evidence: e,
        },
        ConditionExpression: 'revision = :r',
        ExpressionAttributeValues: { ':r': r.revision },
      }),
    );
    return e;
  }
  async refund(input) {
    if (this.refundUnavailable) throw Error('SIMULATED_REFUND_UNCERTAIN');
    const r = await this.row(input.intentId);
    if (!r) throw Error('PROVIDER_UNAVAILABLE');
    if (r.evidence.amountReceivedCents !== input.amountCents)
      throw Error('REFUND_AMOUNT_MISMATCH');
    if (r.evidence.state === 'REFUNDED') return r.evidence;
    if (r.evidence.state !== 'SUCCEEDED') throw Error('REFUND_UNAVAILABLE');
    const e = {
      ...r.evidence,
      state: 'REFUNDED',
      amountRefundedCents: input.amountCents,
      eventId: 'evt_sim_refund_' + input.intentId,
    };
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.table,
              Item: {
                ...r,
                revision: r.revision + 1,
                refundCount: 1,
                evidence: e,
              },
              ConditionExpression: 'revision = :r',
              ExpressionAttributeValues: { ':r': r.revision },
            },
          },
          {
            Put: {
              TableName: this.table,
              Item: {
                PK: 'SIMULATED_REFUND#' + hash(input.commandKey),
                SK: 'RECEIPT',
                ...input,
              },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
        ],
      }),
    );
    return e;
  }
}
