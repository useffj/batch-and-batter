import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  acceptanceMenu,
  parsePreorderMenu,
  acceptanceScheduleSchema,
} from '../src/preorder-acceptance';
import {
  menuSchema,
  denverInstant,
  availability,
  quote,
} from '../src/preorder-domain';
import { hostedConfig, hostedNames } from '../src/preorder-hosted-config';
const schedule = {
  kind: 'PRIVATE_ACCEPTANCE' as const,
  runId: randomUUID(),
  menuId: '01K00000000000000000000010',
  monday: '2026-11-30',
  opensAt: denverInstant('2026-11-29', '22:15'),
  closesAt: denverInstant('2026-11-29', '23:00'),
};
const weekly = () =>
  menuSchema.parse({
    menuId: schedule.menuId,
    revision: 1,
    status: 'PUBLISHED',
    timezone: 'America/Denver',
    opensAt: denverInstant(schedule.monday, '09:00'),
    closesAt: denverInstant('2026-12-02', '21:00'),
    products: [1, 2, 3].map((n) => ({
      productId: '01K0000000000000000000000' + n,
      name: 'Test cookie',
      description: 'Illustrative',
      ingredients: ['Flour'],
      allergens: ['Wheat'],
      priceCents: 600,
      sizeOz: 6,
      active: true,
    })),
    pickups: ['2026-12-04', '2026-12-05'].map((date) => ({
      date,
      startTime: '13:00',
      endTime: '15:00',
      location: 'Test only',
      instructions: 'No pickup due',
    })),
  });
test('ordinary menu validation still requires Monday opening and Wednesday 9 PM Denver', () => {
  assert.deepEqual(acceptanceMenu(weekly()), weekly());
  assert.throws(() =>
    menuSchema.parse({
      ...weekly(),
      opensAt: schedule.opensAt,
      closesAt: schedule.closesAt,
    }),
  );
  const synthetic = acceptanceMenu(weekly(), schedule);
  assert.throws(() => menuSchema.parse(synthetic));
  assert.throws(
    () => parsePreorderMenu(synthetic),
    /PRIVATE_MENU_CONFIGURATION_REQUIRED/,
  );
});
test('private schedule requires exact menu, run and times and preserves normal weekly/product/pickup validation', () => {
  const m = acceptanceMenu(weekly(), schedule);
  assert.deepEqual(parsePreorderMenu(m, schedule), m);
  for (const patch of [
    { menuId: '01K00000000000000000000011' },
    { closesAt: weekly().closesAt },
    { opensAt: weekly().opensAt },
    { acceptance: { ...m.acceptance, runId: randomUUID() } },
  ])
    assert.throws(() => parsePreorderMenu({ ...m, ...patch }, schedule));
  assert.throws(() =>
    parsePreorderMenu(
      {
        ...m,
        acceptance: { ...m.acceptance, weeklyClosesAt: schedule.closesAt },
      },
      schedule,
    ),
  );
  assert.throws(() =>
    parsePreorderMenu({ ...m, products: m.products.slice(1) }, schedule),
  );
  assert.throws(() =>
    parsePreorderMenu(
      { ...m, pickups: m.pickups.map((p) => ({ ...p, date: '2026-11-30' })) },
      schedule,
    ),
  );
});
test('private configuration cannot exceed two hours, cross into a different week or accept an unknown override', () => {
  for (const patch of [
    { closesAt: schedule.opensAt },
    { closesAt: '2026-11-30T06:00:00.555Z' },
    { closesAt: denverInstant('2026-11-30', '01:00') },
    { monday: '2026-11-29' },
    { monday: '2026-12-07' },
    { clock: 'fake' },
  ])
    assert.equal(
      acceptanceScheduleSchema.safeParse({ ...schedule, ...patch }).success,
      false,
    );
});
test('synthetic quote and ordinary deadline enforcement use the exact configured cutoff', () => {
  const m = acceptanceMenu(weekly(), schedule),
    c = {
      menuId: m.menuId,
      revision: 1,
      limit: 96,
      paid: 0,
      pending: 0,
      retained: 0,
      paused: false,
    };
  assert.equal(availability(m, c, Date.parse(m.opensAt) - 1), 'NOT_OPEN');
  assert.equal(availability(m, c, Date.parse(m.closesAt) - 1), 'OPEN');
  assert.equal(availability(m, c, Date.parse(m.closesAt)), 'CLOSED');
  assert.equal(
    availability(m, { ...c, limit: 144 }, Date.parse(m.closesAt) + 1),
    'CLOSED',
  );
  const q = quote(
    m,
    {
      menuId: m.menuId,
      checkoutId: randomUUID(),
      items: [{ productId: m.products[0].productId, quantity: 1 }],
    },
    m.pickups[0].date,
    { policyId: 'TEST', calculate: () => ({ taxCents: 0, feeCents: 0 }) },
  );
  assert.equal(q.closesAt, schedule.closesAt);
});
test('private schedule is available only through the locked exact hosted DEV configuration', () => {
  const env = {
    AWS_REGION: hostedNames.region,
    CATALOG_TABLE_NAME: hostedNames.catalog,
    COMMERCE_TABLE_NAME: hostedNames.commerce,
    OPERATIONS_TABLE_NAME: hostedNames.operations,
    PREORDER_MODE: 'CONTROLLED_DEV',
    PAYMENT_START_ENABLED: 'false',
    PREORDER_OWNER_SUB: randomUUID(),
    PREORDER_EMAIL_RECIPIENT: 'test@example.invalid',
    PREORDER_ACCEPTANCE_SCHEDULE: JSON.stringify(schedule),
  };
  assert.deepEqual(hostedConfig(env).acceptance, schedule);
  for (const patch of [
    { PREORDER_MODE: 'production' },
    { PAYMENT_START_ENABLED: 'true' },
    { AWS_REGION: 'us-east-1' },
    { PREORDER_ACCEPTANCE_SCHEDULE: '{invalid' },
  ])
    assert.throws(() => hostedConfig({ ...env, ...patch }));
});
