import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  menuSchema,
  denverInstant,
  dayAfter,
  suggestedCapacity,
  quote,
  availability,
  capacitySummary,
  resolution,
  type Menu,
  type Capacity,
  type Preorder,
} from '../src/preorder-domain';
import { productionReport, productionCsv } from '../src/preorder-production';
export const productIds = [
  '01K00000000000000000000001',
  '01K00000000000000000000002',
  '01K00000000000000000000003',
];
export const pricing = {
  policyId: 'TEST_ONLY_ZERO_TAX_FEE_V1',
  calculate: () => ({ taxCents: 0, feeCents: 0 }),
};
export function fixture(date = '2026-11-30'): Menu {
  return menuSchema.parse({
    menuId: '01K00000000000000000000010',
    revision: 1,
    status: 'PUBLISHED',
    opensAt: denverInstant(date, '09:00'),
    closesAt: denverInstant(dayAfter(date, 2), '21:00'),
    timezone: 'America/Denver',
    products: productIds.map((productId, i) => ({
      productId,
      name: ['Chocolate chip', 'Cookies & cream', 'Lemon sugar'][i],
      description: 'Synthetic local fixture',
      ingredients: ['Flour', 'Butter'],
      allergens: ['Wheat', 'Milk'],
      priceCents: 600 + i * 50,
      sizeOz: 6,
      active: true,
    })),
    pickups: [4, 5].map((d) => ({
      date: dayAfter(date, d),
      startTime: '16:00',
      endTime: '18:00',
      location: 'Synthetic pickup location',
      instructions: 'Local testing only',
    })),
  });
}
const capacity = (menu = fixture()): Capacity => ({
  menuId: menu.menuId,
  revision: 1,
  limit: 96,
  paid: 0,
  pending: 0,
  retained: 0,
  paused: false,
});
function pending(): Preorder {
  const m = fixture(),
    bag = {
      menuId: m.menuId,
      checkoutId: randomUUID(),
      items: [{ productId: productIds[0], quantity: 24 }],
    };
  return {
    orderingModel: 'WEEKLY_PREORDER_V1',
    orderId: 'synthetic',
    revision: 1,
    fingerprint: 'synthetic',
    quote: quote(m, bag, m.pickups[0].date, pricing),
    customer: {
      name: 'Local',
      email: 'local@example.invalid',
      phone: '+13035550100',
      smsTransactionalConsent: false,
    },
    startedAt: m.opensAt,
    state: 'PENDING',
    intentId: 'pi_local',
  };
}
test('Monday opening and Wednesday 9 PM use Denver DST; ambiguous and nonexistent wall times fail closed', () => {
  assert.equal(fixture('2026-06-01').closesAt, '2026-06-04T03:00:00.000Z');
  assert.equal(fixture().closesAt, '2026-12-03T04:00:00.000Z');
  assert.throws(() => denverInstant('2026-03-08', '02:30'));
  assert.throws(() => denverInstant('2026-11-01', '01:30'));
  assert.throws(() =>
    menuSchema.parse({ ...fixture(), closesAt: '2026-12-03T04:00:00.001Z' }),
  );
});
test('initial capacity is a suggested setting, not a financial constant; no 12-cookie limit', () => {
  assert.equal(suggestedCapacity(), 96);
  assert.equal(suggestedCapacity(144), 144);
  const m = fixture();
  assert.equal(
    quote(
      m,
      {
        menuId: m.menuId,
        checkoutId: randomUUID(),
        items: [{ productId: productIds[0], quantity: 72 }],
      },
      m.pickups[1].date,
      pricing,
    ).quantity,
    72,
  );
});
test('manual pause survives increased capacity; deadline always wins and pending availability differs from fully booked', () => {
  const m = fixture(),
    c = capacity(),
    now = Date.parse(m.opensAt);
  assert.equal(
    availability(m, { ...c, paused: true, limit: 144 }, now),
    'PAUSED',
  );
  assert.equal(
    availability(
      m,
      { ...c, paused: false, limit: 144 },
      Date.parse(m.closesAt),
    ),
    'CLOSED',
  );
  assert.equal(availability(m, { ...c, paid: 96 }, now), 'FULLY_BOOKED');
  assert.equal(
    availability(m, { ...c, paid: 72, pending: 24 }, now),
    'PAYMENTS_PENDING',
  );
  assert.equal(capacitySummary({ ...c, pending: 77 }).warning, true);
  assert.equal(capacitySummary({ ...c, pending: 76 }).warning, false);
});
test('quote rejects another week and stale pickup and freezes prices with explicit server tax policy', () => {
  const m = fixture(),
    b = {
      menuId: m.menuId,
      checkoutId: randomUUID(),
      items: [{ productId: productIds[0], quantity: 2 }],
    };
  assert.throws(() =>
    quote(m, { ...b, menuId: productIds[1] }, m.pickups[0].date, pricing),
  );
  assert.throws(() => quote(m, b, '2026-12-03', pricing));
  assert.equal(
    quote(m, b, m.pickups[0].date, {
      policyId: 'SYNTHETIC_NONZERO',
      calculate: () => ({ taxCents: 96, feeCents: 0 }),
    }).totalCents,
    1296,
  );
});
test('delayed delivery of a verified on-time success qualifies once; unknown outcomes retain commitments', () => {
  const o = pending(),
    c = { ...capacity(), pending: 24 };
  const event = {
    intentId: 'pi_local',
    eventId: 'evt_local',
    amountCents: o.quote.totalCents,
    currency: 'usd',
    state: 'SUCCEEDED' as const,
    amountReceivedCents: o.quote.totalCents,
    completedAt: '2026-12-03T03:59:59.000Z',
  };
  const paid = resolution(o, c, event);
  assert.equal(paid.order.state, 'PAID');
  assert.equal(paid.capacity.paid, 24);
  assert.equal(paid.capacity.pending, 0);
  assert.deepEqual(resolution(paid.order, paid.capacity, event), paid);
  assert.equal(resolution(o, c, { ...event, state: 'UNKNOWN' }).capacity, c);
  assert.throws(() => resolution(o, c, { ...event, completedAt: undefined }));
});
test('success at or after deadline becomes refund-required; no production and no release until refund is verified', () => {
  const o = pending(),
    c = { ...capacity(), pending: 24 };
  const event = {
    intentId: 'pi_local',
    eventId: 'evt_late',
    amountCents: o.quote.totalCents,
    currency: 'usd',
    state: 'SUCCEEDED' as const,
    amountReceivedCents: o.quote.totalCents,
    completedAt: o.quote.closesAt,
  };
  const late = resolution(o, c, event);
  assert.equal(late.order.state, 'REFUND_REQUIRED');
  assert.equal(late.capacity.pending, 24);
  assert.equal(productionReport([late.order]).cookies, 0);
  assert.throws(() =>
    resolution(late.order, late.capacity, { ...event, state: 'REFUNDED' }),
  );
  const refunded = resolution(late.order, late.capacity, {
    ...event,
    state: 'REFUNDED',
    amountRefundedCents: o.quote.totalCents,
  });
  assert.equal(refunded.capacity.pending, 0);
});
test('paid refund never automatically reopens production capacity; cancellation requires zero captured funds', () => {
  const o = pending(),
    c = { ...capacity(), pending: 24 };
  const e = {
    intentId: 'pi_local',
    eventId: 'evt_paid',
    amountCents: o.quote.totalCents,
    currency: 'usd',
    state: 'SUCCEEDED' as const,
    amountReceivedCents: o.quote.totalCents,
    completedAt: '2026-12-01T18:00:00.000Z',
  };
  const p = resolution(o, c, e),
    r = resolution(p.order, p.capacity, {
      ...e,
      state: 'REFUNDED',
      amountRefundedCents: o.quote.totalCents,
    });
  assert.equal(r.capacity.retained, 24);
  assert.equal(r.capacity.paid, 0);
  assert.equal(capacitySummary(r.capacity).remaining, 72);
  assert.throws(() => resolution(o, c, { ...e, state: 'CANCELED' }));
  assert.equal(
    resolution(o, c, { ...e, state: 'CANCELED', amountReceivedCents: 0 })
      .capacity.pending,
    0,
  );
});
test('production uses paid frozen lines, explicit canceled quantities and pickup days; refunds alone do not invent quantity changes', () => {
  const o = pending();
  o.state = 'PAID';
  o.completedAt = '2026-12-01T18:00:00.000Z';
  const other = {
    ...o,
    orderId: 'other',
    quote: { ...o.quote, pickup: { ...o.quote.pickup, date: '2026-12-05' } },
  };
  const r = productionReport(
    [o, other],
    [
      {
        orderId: o.orderId,
        cancelledItems: [{ productId: productIds[0], quantity: 4 }],
        confirmedRefundCents: 2400,
      },
    ],
  );
  assert.equal(r.cookies, 44);
  assert.deepEqual(
    r.pickups.map((p) => p.cookies),
    [20, 24],
  );
  assert.equal(r.refundCents, 2400);
  assert.throws(() => productionReport([o, o]));
  assert.equal(productionReport([{ ...o, state: 'REFUNDED' }]).cookies, 0);
  assert.equal(
    productionReport([{ ...o, state: 'PENDING' }]).exceptions.length,
    1,
  );
  const csv = productionCsv({
    ...r,
    flavors: [{ ...r.flavors[0], name: '=DANGEROUS' }],
  });
  assert.ok(csv.includes("'=DANGEROUS"));
});
