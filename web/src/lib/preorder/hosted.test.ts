import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('server-only', () => ({}));
vi.mock('../admin/runtime', () => ({
  authorize: vi.fn(),
  AdminFailure: class AdminFailure extends Error {
    constructor(public code: string) {
      super(code);
    }
  },
}));
import { authorize, AdminFailure } from '../admin/runtime';
import {
  preorderEnabled,
  preorderRelay,
  PREORDER_ORIGIN,
  PREORDER_API,
} from './server';
import {
  OrderConfirmation,
  confirmationEmailMessage,
  orderingDeadlineLabel,
  type Order,
} from '../../components/preorder/integrated-bakery';
import type { Menu } from './contracts';
it('labels the private Sunday deadline while preserving the regular Wednesday message', () => {
  const m = {
    closesAt: '2026-11-30T06:00:00.000Z',
    acceptance: { kind: 'PRIVATE_ACCEPTANCE' },
  } as Menu;
  expect(orderingDeadlineLabel(m, false)).toContain('Sunday, Nov 29');
  expect(orderingDeadlineLabel(m, false)).toContain('11:00 PM MST');
  expect(orderingDeadlineLabel(m, true)).toContain('orders closed');
  expect(orderingDeadlineLabel(null, false)).toBe('Order by Wednesday at 9 PM');
});
const config = {
  PREORDER_MODE: 'CONTROLLED_DEV',
  ADMIN_ORIGIN: PREORDER_ORIGIN,
  ADMIN_API_BASE_URL: PREORDER_API,
  CHECKOUT_SUBMISSION_MODE: 'locked',
};
const upstream = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', upstream);
  vi.mocked(authorize).mockResolvedValue({
    token: 'private-access-token',
    expiresAt: Date.now() + 3600000,
    catalogScope: 'shared',
  });
  upstream.mockResolvedValue(Response.json({ state: 'PENDING' }));
});
afterEach(() => vi.unstubAllGlobals());
const request = (
  path: string,
  method = 'GET',
  origin = PREORDER_ORIGIN,
  body?: string,
) =>
  new Request(PREORDER_ORIGIN + '/api/preorder/' + path, {
    method,
    headers: {
      cookie: 'private-cookie',
      origin,
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body }),
  });
it('only the locked restricted DEV profile enables preorder routes', () => {
  expect(preorderEnabled(config)).toBe(true);
  for (const patch of [
    { PREORDER_MODE: undefined },
    { PREORDER_MODE: 'production' },
    { ADMIN_ORIGIN: 'https://example.com' },
    { CHECKOUT_SUBMISSION_MODE: 'enabled' },
  ])
    expect(preorderEnabled({ ...config, ...patch })).toBe(false);
});
it('rejects disabled, foreign-origin, simulation and malformed requests before upstream calls', async () => {
  expect((await preorderRelay(request('shop'), ['shop'], {})).status).toBe(404);
  expect(
    (
      await preorderRelay(
        request('begin', 'POST', 'https://foreign.invalid', '{}'),
        ['begin'],
        config,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await preorderRelay(
        request('simulate', 'POST', PREORDER_ORIGIN, '{}'),
        ['simulate'],
        config,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await preorderRelay(
        request('admin/clock', 'POST', PREORDER_ORIGIN, '{}'),
        ['admin', 'clock'],
        config,
      )
    ).status,
  ).toBe(400);
  expect(
    (await preorderRelay(request('shop?token=leak'), ['shop'], config)).status,
  ).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});
it('relays capability-bearing body only to fixed API after private session authorization', async () => {
  const body = JSON.stringify({
    menuId: 'menu',
    orderId: 'order',
    accessToken: 'private-capability',
  });
  const r = await preorderRelay(
    request('recover', 'POST', PREORDER_ORIGIN, body),
    ['recover'],
    config,
  );
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toBe('no-store, private');
  expect(vi.mocked(authorize)).toHaveBeenCalledWith('private-cookie', config);
  expect(upstream).toHaveBeenCalledWith(
    PREORDER_API + '/admin/preorder/recover',
    expect.objectContaining({
      body,
      redirect: 'error',
      headers: {
        authorization: 'Bearer private-access-token',
        'content-type': 'application/json',
      },
    }),
  );
  expect(await r.text()).not.toContain('private-access-token');
});
it.each(['EXPIRED', 'UNAUTHENTICATED'])(
  'denies %s without a native Basic Auth challenge or upstream request',
  async (code) => {
    vi.mocked(authorize).mockRejectedValue(new AdminFailure(code));
    const r = await preorderRelay(request('shop'), ['shop'], config);
    expect(r.status).toBe(403);
    expect(r.headers.has('www-authenticate')).toBe(false);
    expect(await r.json()).toEqual({ error: 'SESSION_EXPIRED' });
    expect(upstream).not.toHaveBeenCalled();
  },
);
it('rejects a forbidden identity without treating it as an expired administrator', async () => {
  vi.mocked(authorize).mockRejectedValue(new AdminFailure('FORBIDDEN'));
  const r = await preorderRelay(request('shop'), ['shop'], config);
  expect(r.status).toBe(403);
  expect(await r.json()).toEqual({ error: 'FORBIDDEN' });
  expect(upstream).not.toHaveBeenCalled();
});
it('suppresses upstream token challenges and never retries an uncertain mutation', async () => {
  upstream.mockResolvedValue(
    new Response('sensitive upstream response', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer' },
    }),
  );
  const r = await preorderRelay(
    request('begin', 'POST', PREORDER_ORIGIN, '{}'),
    ['begin'],
    config,
  );
  expect(r.status).toBe(403);
  expect(r.headers.has('www-authenticate')).toBe(false);
  expect(await r.json()).toEqual({ error: 'SESSION_EXPIRED' });
  expect(upstream).toHaveBeenCalledTimes(1);
});
it('rechecks expiry before dispatch and after a potentially committed response', async () => {
  vi.mocked(authorize).mockResolvedValue({
    token: 'private-access-token',
    expiresAt: Date.now() - 1,
  });
  expect((await preorderRelay(request('shop'), ['shop'], config)).status).toBe(
    403,
  );
  expect(upstream).not.toHaveBeenCalled();
  let time = 1000;
  vi.spyOn(Date, 'now').mockImplementation(() => time);
  vi.mocked(authorize).mockResolvedValue({
    token: 'private-access-token',
    expiresAt: 2000,
  });
  upstream.mockImplementation(async () => {
    time = 2000;
    return Response.json({ state: 'PENDING' });
  });
  const r = await preorderRelay(
    request('begin', 'POST', PREORDER_ORIGIN, '{}'),
    ['begin'],
    config,
  );
  expect(await r.json()).toEqual({ error: 'SESSION_EXPIRED' });
  expect(upstream).toHaveBeenCalledTimes(1);
  vi.restoreAllMocks();
});
it('rejects oversized incoming bodies and invalid image responses', async () => {
  const r = await preorderRelay(
    request(
      'begin',
      'POST',
      PREORDER_ORIGIN,
      JSON.stringify({ value: 'a'.repeat(65536) }),
    ),
    ['begin'],
    config,
  );
  expect(r.status).toBe(413);
  expect(upstream).not.toHaveBeenCalled();
  const id = '01K00000000000000000000001';
  upstream.mockResolvedValue(
    new Response('<html/>', { headers: { 'content-type': 'text/html' } }),
  );
  expect(
    (
      await preorderRelay(
        request('image/' + id + '/' + id),
        ['image', id, id],
        config,
      )
    ).status,
  ).toBe(503);
});
const order = {
  orderId: 'a'.repeat(64),
  state: 'PAID',
  quote: {
    items: [
      {
        productId: 'cookie',
        name: 'Chocolate chunk',
        quantity: 2,
        unitPriceCents: 600,
      },
    ],
    subtotalCents: 1200,
    taxCents: 0,
    feeCents: 0,
    totalCents: 1200,
    pickup: {
      date: '2026-12-04',
      startTime: '13:00',
      endTime: '15:00',
      location: 'Controlled pickup location',
      instructions: 'Bring your reference.',
    },
  },
  confirmation: { delivery: 'PENDING' },
} as Order;
it('confirmation preserves details and starts awaiting pickup', () => {
  const html = renderToStaticMarkup(
    createElement(OrderConfirmation, { order }),
  );
  expect(html).toContain('You&#x27;re on the baking list!');
  expect(html).toContain('freshly baked cookies ready for pickup.');
  expect(html).toContain('See you at pickup.');
  expect(html).toContain('Thank you for supporting our little bakery.');
  expect(html).toContain('Awaiting pickup');
  expect(html).not.toContain('Collected');
  expect(html).toContain('AAAAAAAAAAAA');
  expect(html).toContain('$12.00');
  expect(html).toContain('Bring your reference.');
  expect(html).not.toContain('local outbox');
  expect(
    renderToStaticMarkup(
      createElement(OrderConfirmation, {
        order: {
          ...order,
          fulfillment: { status: 'PICKED_UP', at: '2026-12-04T20:00:00Z' },
        },
      }),
    ),
  ).toContain('Collected');
});
it('email copy separates submitted, delivered, failed, uncertain and local-only states', () => {
  expect(confirmationEmailMessage('SENT')).toContain('submitted for delivery');
  expect(confirmationEmailMessage('SENT')).not.toContain('was delivered');
  expect(confirmationEmailMessage('DELIVERED')).toContain('was delivered');
  expect(confirmationEmailMessage('UNKNOWN')).toContain('not yet verified');
  expect(confirmationEmailMessage('FAILED')).toContain('could not be sent');
  expect(confirmationEmailMessage('LOCAL_OUTBOX')).toContain(
    'No real charge or email was sent',
  );
});
