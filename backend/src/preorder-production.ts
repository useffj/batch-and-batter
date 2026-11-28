import { fail, type Preorder } from './preorder-domain';
export type FulfillmentAdjustment = {
  orderId: string;
  cancelledItems: { productId: string; quantity: number }[];
  confirmedRefundCents: number;
};
// Read-only projection. Money refunded does not imply which cookies were canceled.
export function productionReport(
  orders: Preorder[],
  adjustments: FulfillmentAdjustment[] = [],
) {
  const seen = new Set<string>(),
    flavor = new Map<
      string,
      {
        productId: string;
        name: string;
        quantity: number;
        byPickup: Record<string, number>;
      }
    >(),
    pickup = new Map<
      string,
      { date: string; orders: number; cookies: number }
    >();
  const exceptions: { orderId: string; reason: string }[] = [];
  const adjustmentMap = new Map(adjustments.map((a) => [a.orderId, a]));
  if (adjustmentMap.size !== adjustments.length)
    return fail('DUPLICATE_ADJUSTMENT');
  let paidOrders = 0,
    cookies = 0,
    salesCents = 0,
    taxCents = 0,
    feeCents = 0,
    refundCents = 0;
  for (const o of orders) {
    if (seen.has(o.orderId)) return fail('DUPLICATE_ORDER');
    seen.add(o.orderId);
    const a = adjustmentMap.get(o.orderId);
    if (
      a &&
      (!Number.isSafeInteger(a.confirmedRefundCents) ||
        a.confirmedRefundCents < 0 ||
        a.confirmedRefundCents > o.quote.totalCents ||
        new Set(a.cancelledItems.map((i) => i.productId)).size !==
          a.cancelledItems.length)
    )
      return fail('INVALID_ADJUSTMENT');
    if (
      a?.cancelledItems.some(
        (i) =>
          !Number.isSafeInteger(i.quantity) ||
          i.quantity < 0 ||
          i.quantity >
            (o.quote.items.find((l) => l.productId === i.productId)?.quantity ??
              -1),
      )
    )
      return fail('INVALID_ADJUSTMENT');
    if (['PENDING', 'REFUND_REQUIRED'].includes(o.state))
      exceptions.push({
        orderId: o.orderId,
        reason:
          o.state === 'PENDING'
            ? 'Payment unresolved; capacity retained'
            : 'Late payment requires confirmed refund',
      });
    if (['PAID', 'REFUND_REQUIRED', 'REFUNDED'].includes(o.state)) {
      salesCents += o.quote.subtotalCents;
      taxCents += o.quote.taxCents;
      feeCents += o.quote.feeCents;
    }
    if (o.state === 'REFUNDED') {
      refundCents += o.quote.totalCents;
      continue;
    }
    if (o.state !== 'PAID') continue;
    if (
      !o.completedAt ||
      Date.parse(o.completedAt) >= Date.parse(o.quote.closesAt)
    )
      return fail('INVALID_PAID_ORDER');
    refundCents += a?.confirmedRefundCents ?? 0;
    if (a?.confirmedRefundCents === o.quote.totalCents) {
      exceptions.push({
        orderId: o.orderId,
        reason: 'Full refund awaits terminal order reconciliation',
      });
      continue;
    }
    const lines = o.quote.items.map((i) => ({
      ...i,
      required:
        i.quantity -
        (a?.cancelledItems.find((x) => x.productId === i.productId)?.quantity ??
          0),
    }));
    const total = lines.reduce((n, i) => n + i.required, 0);
    if (!total) continue;
    paidOrders++;
    cookies += total;
    const date = o.quote.pickup.date,
      day = pickup.get(date) ?? { date, orders: 0, cookies: 0 };
    day.orders++;
    day.cookies += total;
    pickup.set(date, day);
    for (const i of lines) {
      if (!i.required) continue;
      const f = flavor.get(i.productId) ?? {
        productId: i.productId,
        name: i.name,
        quantity: 0,
        byPickup: {},
      };
      f.quantity += i.required;
      f.byPickup[date] = (f.byPickup[date] ?? 0) + i.required;
      flavor.set(i.productId, f);
    }
  }
  if (adjustments.some((a) => !seen.has(a.orderId)))
    return fail('UNKNOWN_ADJUSTMENT_ORDER');
  return {
    paidOrders,
    cookies,
    flavors: [...flavor.values()].sort((a, b) => a.name.localeCompare(b.name)),
    pickups: [...pickup.values()].sort((a, b) => a.date.localeCompare(b.date)),
    salesCents,
    taxCents,
    feeCents,
    refundCents,
    netCollectedCents: salesCents + taxCents + feeCents - refundCents,
    exceptions,
  };
}
export function productionCsv(report: ReturnType<typeof productionReport>) {
  const cell = (v: string | number) =>
    '"' +
    String(v)
      .replace(/^[=+\-@\t\r]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const rows: (string | number)[][] = [['Flavor', 'Pickup date', 'Cookies']];
  for (const f of report.flavors)
    for (const [date, quantity] of Object.entries(f.byPickup).sort())
      rows.push([f.name, date, quantity]);
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
