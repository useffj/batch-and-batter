import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import {
  CreateScheduleCommand,
  type CreateScheduleCommandInput,
} from '@aws-sdk/client-scheduler';
import { DynamoCatalogRepository } from '../src/repository';
import { SchedulerOpeningSchedules } from '../src/opening-schedules';
import type { Drop } from '../src/domain';
import { weeklyDraftSchema } from '../src/weekly-draft';
import { drop, product, relation, inventory, pickup } from './fixtures';
const authoritative = '2026-01-01T00:00:00.000Z';
const forged = '2035-01-01T00:00:00.000Z';
function fixture(openingRevision?: string) {
  let stored: Drop = {
    ...drop,
    status: 'DRAFT',
    closesAt: '2026-10-19T18:00:00.000Z',
    ...(openingRevision ? { openingRevision } : {}),
  };
  const transactions: NonNullable<
    TransactWriteCommandInput['TransactItems']
  >[] = [];
  const repo = new DynamoCatalogRepository(
    {
      send: async (command: TransactWriteCommand) => {
        assert.ok(command instanceof TransactWriteCommand);
        transactions.push(command.input.TransactItems!);
        return {};
      },
    },
    'local',
  );
  const request = weeklyDraftSchema.parse({
    revision: stored.updatedAt,
    drop: {
      ...stored,
      name: 'Updated cookie drop',
      description: 'Updated description',
      opensAt: '2026-10-18T18:00:00.000Z',
      closesAt: '2026-10-20T18:00:00.000Z',
      quantityLimit: 8,
      pickupLocation: 'New location',
      pickupInstructions: 'New instructions',
      createdAt: forged,
      updatedAt: forged,
    },
    products: [
      { productId: product.productId, priceCents: 429, inventoryTotal: 20 },
    ],
    pickups: [
      { ...pickup, date: '2026-10-22', startTime: '12:00', endTime: '14:00' },
    ],
  });
  repo.getDrop = async () => stored;
  repo.getProduct = async () => product;
  repo.getDropProducts = async () => [relation];
  repo.getDropInventory = async () => [{ ...inventory, reserved: 0, sold: 0 }];
  repo.getPickupDates = async () => request.pickups;
  return {
    repo,
    request,
    transactions,
    store: (value: Drop) => {
      stored = value;
    },
  };
}
for (const hasStored of [true, false])
  for (const supplies of [true, false])
    test(
      'draft transaction preserves revision ownership: stored=' +
        hasStored +
        ', supplied=' +
        supplies,
      async (t) => {
        t.mock.timers.enable({
          apis: ['Date'],
          now: Date.parse(drop.updatedAt),
        });
        const f = fixture(hasStored ? authoritative : undefined);
        if (supplies) f.request.drop.openingRevision = forged;
        else delete f.request.drop.openingRevision;
        if (!supplies) delete f.request.drop.closesAt;
        const saved = await f.repo.saveWeeklyDraft(f.request);
        const put = f.transactions[0][0].Put!;
        assert.deepEqual(put.Item, {
          ...saved,
          PK: 'DROP#' + drop.dropId,
          SK: 'META',
        });
        assert.deepEqual(put.ExpressionAttributeValues, {
          ':draft': 'DRAFT',
          ':expected': drop.updatedAt,
        });
        assert.equal(
          saved.openingRevision,
          hasStored ? authoritative : undefined,
        );
        assert.equal(Object.hasOwn(put.Item!, 'openingRevision'), hasStored);
        assert.equal(saved.createdAt, drop.createdAt);
        assert.equal(
          saved.updatedAt,
          new Date(Date.parse(drop.updatedAt) + 1).toISOString(),
        );
        assert.equal(saved.dropId, drop.dropId);
        assert.equal(saved.status, 'DRAFT');
        for (const k of [
          'name',
          'description',
          'opensAt',
          'closesAt',
          'quantityLimit',
          'timezone',
          'pickupLocation',
          'pickupInstructions',
        ] as const)
          assert.equal(saved[k], f.request.drop[k]);
        assert.equal(Object.hasOwn(put.Item!, 'closesAt'), supplies);
        f.store(saved);
        await assert.rejects(f.repo.saveWeeklyDraft(f.request), {
          code: 'COMPOSITION_CONFLICT',
        });
        const published = await f.repo.publishDraft(drop.dropId);
        assert.equal(
          f.transactions[1][0].Put!.Item!.openingRevision,
          saved.openingRevision,
        );
        let schedule: CreateScheduleCommandInput | undefined;
        const scheduler = new SchedulerOpeningSchedules(
          {
            send: async (command: CreateScheduleCommand) => {
              if (command instanceof CreateScheduleCommand)
                schedule = command.input;
              return schedule!;
            },
          },
          'fixture',
          'target',
          'role',
        );
        await scheduler.ensure(published.drop);
        const suffix = hasStored
          ? '-' +
            createHash('sha256')
              .update(authoritative)
              .digest('hex')
              .slice(0, 20)
          : '';
        assert.equal(schedule!.Name, 'open-' + drop.dropId + suffix);
        assert.equal(
          JSON.parse(schedule!.Target!.Input!).openingRevision,
          saved.openingRevision,
        );
      },
    );
test('stored lifecycle and reserved inventory block draft replacement before transaction', async () => {
  const f = fixture();
  f.store({ ...drop, status: 'SCHEDULED' });
  await assert.rejects(f.repo.saveWeeklyDraft(f.request), {
    code: 'DROP_NOT_EDITABLE',
  });
  f.store({ ...drop, status: 'DRAFT' });
  f.repo.getDropInventory = async () => [inventory];
  await assert.rejects(f.repo.saveWeeklyDraft(f.request), {
    code: 'INVENTORY_NOT_EDITABLE',
  });
  assert.equal(f.transactions.length, 0);
});
