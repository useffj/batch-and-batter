// Public transport types only. Backend compilation checks these against authoritative
// domain types. The frontend build needs no backend packages or financial runtime.
export type Menu = {
  menuId: string;
  revision: number;
  status: 'DRAFT' | 'PUBLISHED';
  opensAt: string;
  closesAt: string;
  timezone: 'America/Denver';
  acceptance?: {
    kind: 'PRIVATE_ACCEPTANCE';
    runId: string;
    weeklyOpensAt: string;
    weeklyClosesAt: string;
  };
  products: {
    productId: string;
    name: string;
    description: string;
    ingredients: string[];
    allergens: string[];
    priceCents: number;
    sizeOz: 6;
    active: true;
    productRevision?: string;
    photos?: { mediaId: string; alt: string }[];
  }[];
  pickups: {
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    instructions: string;
  }[];
};
export type Quote = {
  menuId: string;
  menuRevision: number;
  checkoutId: string;
  closesAt: string;
  quoteId: string;
  quantity: number;
  items: {
    productId: string;
    name: string;
    quantity: number;
    unitPriceCents: number;
    cookieUnits: number;
  }[];
  pickup: Menu['pickups'][number] & { timezone: string };
  subtotalCents: number;
  taxCents: number;
  feeCents: number;
  totalCents: number;
  currency: string;
  policyId: string;
};
export type Preorder = {
  orderingModel: 'WEEKLY_PREORDER_V1';
  orderId: string;
  revision: number;
  fingerprint: string;
  quote: Quote;
  customer: {
    name: string;
    email: string;
    phone: string;
    smsTransactionalConsent: boolean;
  };
  startedAt: string;
  state: 'PENDING' | 'PAID' | 'RELEASED' | 'REFUND_REQUIRED' | 'REFUNDED';
  intentId?: string;
  completedAt?: string;
  completionPrecision?: 'second' | 'millisecond';
  providerEventId?: string;
  accessHash?: string;
};
export type PreorderDraft = {
  menuId: string;
  revision: number;
  state: 'DRAFT' | 'PUBLISHED';
  monday: string;
  openingTime: string;
  lines: { productId: string; priceCents: number }[];
  friday: { startTime: string; endTime: string };
  saturday: { startTime: string; endTime: string };
  location: string;
  instructions: string;
  capacity: number;
};
export type ProductionReport = {
  paidOrders: number;
  cookies: number;
  flavors: {
    productId: string;
    name: string;
    quantity: number;
    byPickup: Record<string, number>;
  }[];
  pickups: { date: string; orders: number; cookies: number }[];
  salesCents: number;
  taxCents: number;
  feeCents: number;
  refundCents: number;
  netCollectedCents: number;
  exceptions: { orderId: string; reason: string }[];
};
