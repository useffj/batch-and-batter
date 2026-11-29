import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { recoverPreorders } from '../src/preorder-recovery';
function fixture() {
  let now = 0;
  let checkpoint: Record<string, unknown> = {};
  const snapshots: Record<string, unknown>[] = [];
  const db = {
    send: async (command: {
      constructor: { name: string };
      input: Record<string, any>;
    }) => {
      if (now >= 60000) throw Error('Simulated Lambda termination');
      const i = command.input,
        v = i.ExpressionAttributeValues ?? {};
      if (command.constructor.name === 'UpdateCommand') {
        if (':until' in v) {
          checkpoint = {
            ...checkpoint,
            leaseToken: v[':token'],
            leaseUntil: v[':until'],
          };
          return { Attributes: { ...checkpoint } };
        }
        assert.equal(v[':token'], checkpoint.leaseToken);
        checkpoint = {
          ...checkpoint,
          menuCursor: v[':menu'],
          orderCursor: v[':order'],
          ...(':zero' in v ? { leaseUntil: 0 } : {}),
        };
        snapshots.push(structuredClone(checkpoint));
        return {};
      }
      if (i.TableName === 'catalog')
        return {
          Items: [{ menuId: 'menu' }],
          LastEvaluatedKey: { PK: 'registry', SK: 'menu' },
        };
      return {
        Items: [
          { PK: 'PREORDER#menu', SK: 'ORDER#1', orderId: '1' },
          { PK: 'PREORDER#menu', SK: 'ORDER#2', orderId: '2' },
        ],
      };
    },
  } as unknown as DynamoDBDocumentClient;
  return {
    db,
    tables: {
      catalog: 'catalog',
      commerce: 'commerce',
      operations: 'operations',
    },
    nowMs: () => now,
    remaining: () => 60000 - now,
    advance: (n: number) => (now += n),
    setCheckpoint: (v: Record<string, unknown>) => (checkpoint = v),
    get checkpoint() {
      return checkpoint;
    },
    snapshots,
  };
}
test('recovery durably checkpoints each order before starting another and supplies bounded budgets', async () => {
  const f = fixture(),
    seen: string[] = [];
  await recoverPreorders({
    ...f,
    runOrder: async (_m, id, budget) => {
      assert(budget - f.nowMs() <= 18000);
      if (id === '2')
        assert.deepEqual(f.checkpoint.orderCursor, {
          PK: 'PREORDER#menu',
          SK: 'ORDER#1',
        });
      seen.push(id);
      f.advance(1000);
    },
  });
  assert.deepEqual(seen, ['1', '2']);
  assert.equal(f.snapshots.length, 3);
  assert.equal(f.checkpoint.orderCursor, null);
  assert.deepEqual(f.checkpoint.menuCursor, { PK: 'registry', SK: 'menu' });
  assert.equal(f.checkpoint.leaseUntil, 0);
});
test('termination in a slow second order preserves the already processed first cursor', async () => {
  const f = fixture();
  await assert.rejects(
    () =>
      recoverPreorders({
        ...f,
        runOrder: async (_m, id) => {
          f.advance(id === '1' ? 39000 : 22000);
        },
      }),
    /PREORDER_RECOVERY_UNAVAILABLE/,
  );
  assert.deepEqual(f.checkpoint.orderCursor, {
    PK: 'PREORDER#menu',
    SK: 'ORDER#1',
  });
});
test('no remaining work budget preserves the original cursor without attempting an order', async () => {
  const f = fixture(),
    cursor = { PK: 'PREORDER#menu', SK: 'ORDER#old' };
  f.setCheckpoint({ orderCursor: cursor });
  f.advance(50000);
  await recoverPreorders({
    ...f,
    runOrder: async () => {
      throw Error('Must not run');
    },
  });
  assert.deepEqual(f.checkpoint.orderCursor, cursor);
});
