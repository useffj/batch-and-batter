// Local candidate only. Existing payment entrypoints do not import this module.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { idSchema } from './domain';
import { customerSchema } from './payment-domain';
const positive = z.number().int().positive().max(1_000_000);
const cents = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export class PreorderError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
export const fail = (code: string): never => {
  throw new PreorderError(code);
};
export const digest = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const suggestedCapacity = (previous?: number) =>
  positive.parse(previous ?? 96);
const denver = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Denver',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export function localParts(instant: string) {
  const parts = denver.formatToParts(new Date(instant));
  const part = (key: string) => parts.find((p) => p.type === key)!.value;
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
}
export function denverInstant(date: string, time: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  )
    return fail('INVALID_LOCAL_TIME');
  const base = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(base)) return fail('INVALID_LOCAL_TIME');
  const matches = [6, 7]
    .map((h) => new Date(base + h * 3600000).toISOString())
    .filter((s) => {
      const p = localParts(s);
      return p.date === date && p.time === time;
    });
  if (matches.length !== 1) return fail('INVALID_LOCAL_TIME');
  return matches[0];
}
export const dayAfter = (date: string, days: number) =>
  new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000)
    .toISOString()
    .slice(0, 10);
export const menuSchema = z
  .strictObject({
    menuId: idSchema,
    revision: positive,
    status: z.enum(['DRAFT', 'PUBLISHED']),
    opensAt: z.iso.datetime(),
    closesAt: z.iso.datetime(),
    timezone: z.literal('America/Denver'),
    products: z
      .array(
        z.strictObject({
          productId: idSchema,
          name: z.string().min(1).max(200),
          description: z.string().max(4000),
          ingredients: z.array(z.string()),
          allergens: z.array(z.string()),
          priceCents: cents.refine((n) => n > 0),
          sizeOz: z.literal(6),
          active: z.literal(true),
          productRevision: z.iso.datetime().optional(),
          photos: z
            .array(
              z.strictObject({
                mediaId: idSchema,
                alt: z.string().min(1).max(160),
              }),
            )
            .max(6)
            .optional(),
        }),
      )
      .min(3)
      .max(5),
    pickups: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          location: z.string().min(1).max(2000),
          instructions: z.string().max(4000),
        }),
      )
      .length(2),
  })
  .superRefine((m, c) => {
    const open = localParts(m.opensAt),
      close = localParts(m.closesAt);
    if (
      new Date(open.date + 'T12:00:00Z').getUTCDay() !== 1 ||
      close.date !== dayAfter(open.date, 2) ||
      close.time !== '21:00' ||
      new Date(m.closesAt).getUTCSeconds() !== 0 ||
      new Date(m.closesAt).getUTCMilliseconds() !== 0 ||
      Date.parse(m.closesAt) <= Date.parse(m.opensAt) ||
      new Set(m.products.map((p) => p.productId)).size !== m.products.length
    )
      c.addIssue({
        code: 'custom',
        message: 'Invalid weekly menu schedule or Products',
      });
    const dates = [dayAfter(open.date, 4), dayAfter(open.date, 5)];
    if (
      new Set(m.pickups.map((p) => p.date)).size !== 2 ||
      m.pickups.some((p) => !dates.includes(p.date) || p.startTime >= p.endTime)
    )
      c.addIssue({
        code: 'custom',
        message: 'Configure Friday and Saturday pickup windows',
      });
  });
export type Menu = z.infer<typeof menuSchema> & {
  // Only the separately configured private acceptance parser accepts this marker.
  acceptance?: {
    kind: 'PRIVATE_ACCEPTANCE';
    runId: string;
    weeklyOpensAt: string;
    weeklyClosesAt: string;
  };
};
export const capacitySchema = z
  .strictObject({
    menuId: idSchema,
    revision: positive,
    limit: positive,
    paid: cents,
    pending: cents,
    retained: cents,
    paused: z.boolean(),
  })
  .refine(
    (c) => c.paid + c.pending + c.retained <= c.limit,
    'Capacity invariant',
  );
export type Capacity = z.infer<typeof capacitySchema>;
export function availability(menu: Menu, c: Capacity, now: number) {
  if (menu.status !== 'PUBLISHED') return 'UNPUBLISHED';
  if (now < Date.parse(menu.opensAt)) return 'NOT_OPEN';
  if (now >= Date.parse(menu.closesAt)) return 'CLOSED';
  if (c.paused) return 'PAUSED';
  if (c.paid + c.pending + c.retained >= c.limit)
    return c.pending > 0 ? 'PAYMENTS_PENDING' : 'FULLY_BOOKED';
  return 'OPEN';
}
export function capacitySummary(c: Capacity) {
  const committed = c.paid + c.pending + c.retained;
  return {
    ...c,
    committed,
    remaining: c.limit - committed,
    percent: (committed / c.limit) * 100,
    warning: committed * 100 >= c.limit * 80,
  };
}
export const bagSchema = z
  .strictObject({
    menuId: idSchema,
    checkoutId: z.uuid(),
    items: z
      .array(z.strictObject({ productId: idSchema, quantity: positive }))
      .min(1)
      .max(5),
  })
  .refine(
    (b) => new Set(b.items.map((i) => i.productId)).size === b.items.length,
  );
export type Bag = z.infer<typeof bagSchema>;
export interface Pricing {
  readonly policyId: string;
  calculate(subtotalCents: number): { taxCents: number; feeCents: number };
}
export function quote(
  menu: Menu,
  bag: Bag,
  pickupDate: string,
  pricing: Pricing,
) {
  if (bag.menuId !== menu.menuId) return fail('BAG_MENU_EXPIRED');
  const pickup = menu.pickups.find((p) => p.date === pickupDate);
  if (!pickup) return fail('PICKUP_UNAVAILABLE');
  const items = [...bag.items]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((line) => {
      const p = menu.products.find((p) => p.productId === line.productId);
      if (!p) return fail('PRODUCT_UNAVAILABLE');
      return {
        productId: p.productId,
        name: p.name,
        quantity: line.quantity,
        unitPriceCents: p.priceCents,
        cookieUnits: 1,
      };
    });
  const subtotalCents = cents.parse(
    items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0),
  );
  if (!pricing.policyId) return fail('PRICING_UNAVAILABLE');
  const fees = pricing.calculate(subtotalCents),
    taxCents = cents.parse(fees.taxCents),
    feeCents = cents.parse(fees.feeCents),
    totalCents = cents.parse(subtotalCents + taxCents + feeCents);
  const snapshot = {
    menuId: menu.menuId,
    menuRevision: menu.revision,
    checkoutId: bag.checkoutId,
    closesAt: menu.closesAt,
    items,
    pickup: { ...pickup, timezone: 'America/Denver' },
    subtotalCents,
    taxCents,
    feeCents,
    totalCents,
    currency: 'usd',
    policyId: pricing.policyId,
  };
  return {
    ...snapshot,
    quoteId: digest(snapshot),
    quantity: items.reduce((sum, i) => sum + i.quantity, 0),
  };
}
export type Quote = ReturnType<typeof quote>;
export type Preorder = {
  orderingModel: 'WEEKLY_PREORDER_V1';
  orderId: string;
  revision: number;
  fingerprint: string;
  quote: Quote;
  customer: z.infer<typeof customerSchema>;
  startedAt: string;
  state: 'PENDING' | 'PAID' | 'RELEASED' | 'REFUND_REQUIRED' | 'REFUNDED';
  intentId?: string;
  completedAt?: string;
  completionPrecision?: 'second' | 'millisecond';
  providerEventId?: string;
  accessHash?: string;
};
export type ProviderOutcome = {
  intentId: string;
  eventId: string;
  amountCents: number;
  currency: string;
  state: 'SUCCEEDED' | 'CANCELED' | 'UNKNOWN' | 'REFUNDED';
  completedAt?: string;
  completionPrecision?: 'second' | 'millisecond';
  amountReceivedCents: number;
  amountRefundedCents?: number;
};
// Only a trusted provider adapter may construct this evidence. Never accept it from HTTP input.
export function resolution(
  order: Preorder,
  c: Capacity,
  outcome: ProviderOutcome,
) {
  if (
    !order.intentId ||
    outcome.intentId !== order.intentId ||
    outcome.amountCents !== order.quote.totalCents ||
    outcome.currency !== order.quote.currency ||
    !outcome.eventId
  )
    return fail('PROVIDER_IDENTITY_MISMATCH');
  if (outcome.state === 'UNKNOWN') return { order, capacity: c };
  if (order.state === 'RELEASED' || order.state === 'REFUNDED') {
    if (
      (order.state === 'RELEASED' && outcome.state === 'CANCELED') ||
      (order.state === 'REFUNDED' && outcome.state === 'REFUNDED')
    )
      return { order, capacity: c };
    return fail('FINANCIAL_EXCEPTION');
  }
  if (outcome.state === 'SUCCEEDED') {
    if (outcome.amountReceivedCents !== order.quote.totalCents)
      return fail('AMOUNT_MISMATCH');
    if (order.state === 'PAID' || order.state === 'REFUND_REQUIRED')
      return { order, capacity: c };
    const completed = outcome.completedAt
      ? Date.parse(outcome.completedAt)
      : NaN;
    const started = Date.parse(order.startedAt);
    const lowerBound =
      outcome.completionPrecision === 'second'
        ? Math.floor(started / 1000) * 1000
        : started;
    if (!Number.isFinite(completed) || completed < lowerBound)
      return fail('COMPLETION_EVIDENCE_REQUIRED');
    const qualifies = completed < Date.parse(order.quote.closesAt);
    return {
      order: {
        ...order,
        revision: order.revision + 1,
        state: qualifies ? ('PAID' as const) : ('REFUND_REQUIRED' as const),
        completedAt: outcome.completedAt,
        providerEventId: outcome.eventId,
      },
      capacity: capacitySchema.parse({
        ...c,
        revision: c.revision + 1,
        ...(qualifies
          ? {
              paid: c.paid + order.quote.quantity,
              pending: c.pending - order.quote.quantity,
            }
          : {}),
      }),
    };
  }
  if (outcome.state === 'CANCELED') {
    if (order.state !== 'PENDING' || outcome.amountReceivedCents !== 0)
      return fail('FINANCIAL_EXCEPTION');
    return {
      order: {
        ...order,
        revision: order.revision + 1,
        state: 'RELEASED' as const,
        providerEventId: outcome.eventId,
      },
      capacity: capacitySchema.parse({
        ...c,
        revision: c.revision + 1,
        pending: c.pending - order.quote.quantity,
      }),
    };
  }
  if (outcome.state === 'REFUNDED') {
    if (
      !['PAID', 'REFUND_REQUIRED'].includes(order.state) ||
      outcome.amountReceivedCents !== order.quote.totalCents ||
      outcome.amountRefundedCents !== order.quote.totalCents
    )
      return fail('FINANCIAL_EXCEPTION');
    const paid = order.state === 'PAID';
    return {
      order: {
        ...order,
        revision: order.revision + 1,
        state: 'REFUNDED' as const,
        providerEventId: outcome.eventId,
      },
      capacity: capacitySchema.parse({
        ...c,
        revision: c.revision + 1,
        paid: c.paid - (paid ? order.quote.quantity : 0),
        pending: c.pending - (paid ? 0 : order.quote.quantity),
        retained: c.retained + (paid ? order.quote.quantity : 0),
      }),
    };
  }
  return fail('FINANCIAL_EXCEPTION');
}
