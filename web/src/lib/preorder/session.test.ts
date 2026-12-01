import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createHostedClient, PreorderSessionExpired } from './hosted-client';
import { loginDestination, preorderSignIn } from '../admin/login-destination';
import { ExpiredPreorderSession } from '../../components/preorder/hosted-bakery';
it('allows private requests before expiry, then stops every poll and mutation without another network request', async () => {
  let time = 1000;
  const fetcher = vi.fn(async () => Response.json({ state: 'PAID' })),
    expired = vi.fn();
  const c = createHostedClient(2000, expired, fetcher, () => time);
  expect(await c.api('shop')).toEqual({ state: 'PAID' });
  expect(fetcher.mock.calls[0]).toEqual([
    '/api/preorder/shop',
    expect.objectContaining({
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    }),
  ]);
  time = 2000;
  for (const path of [
    'shop',
    'admin/state',
    'begin',
    'recover',
    'payment-action',
  ])
    await expect(c.api(path, {})).rejects.toBeInstanceOf(
      PreorderSessionExpired,
    );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(expired).toHaveBeenCalledTimes(1);
});
it('an early server expiry latches locally without replaying the original request', async () => {
  const transport = vi.fn(async () =>
      Response.json({ error: 'SESSION_EXPIRED' }, { status: 403 }),
    ),
    expired = vi.fn();
  const c = createHostedClient(5000, expired, transport, () => 1000);
  await expect(
    c.api('begin', { accessToken: 'local-only', checkoutId: 'original' }),
  ).rejects.toThrow('SESSION_EXPIRED');
  await expect(c.api('begin', {})).rejects.toThrow('SESSION_EXPIRED');
  expect(transport).toHaveBeenCalledTimes(1);
  expect(expired).toHaveBeenCalledTimes(1);
});
it('does not mislabel a non-administrator denial as a session refresh request', async () => {
  const expired = vi.fn(),
    c = createHostedClient(
      5000,
      expired,
      async () => Response.json({ error: 'FORBIDDEN' }, { status: 403 }),
      () => 1000,
    );
  await expect(c.api('shop')).rejects.toThrow('FORBIDDEN');
  expect(expired).not.toHaveBeenCalled();
});
it('a new authenticated client checks the existing capability, with no payment begin or confirmation', async () => {
  const transport = vi.fn(async () =>
    Response.json({ state: 'PAID', orderId: 'existing-order' }),
  );
  const c = createHostedClient(5000, vi.fn(), transport, () => 1000);
  const access = {
    menuId: 'original-menu',
    orderId: 'existing-order',
    accessToken: 'original-local-capability',
  };
  expect(await c.api('order', access)).toEqual({
    state: 'PAID',
    orderId: 'existing-order',
  });
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport.mock.calls[0]).toEqual([
    '/api/preorder/order',
    expect.objectContaining({ body: JSON.stringify(access) }),
  ]);
});
it('return destinations are fixed paths and never include credentials or an open redirect', () => {
  for (const x of ['/preorder', '/admin/preorder'])
    expect(loginDestination(x)).toBe(x);
  for (const x of [
    undefined,
    ['/preorder'],
    'https://evil.invalid',
    '//evil.invalid',
    '/\\evil.invalid',
    '/preorder?payment_intent_client_secret=secret',
    '/admin/login',
    '/%2f%2fevil.invalid',
  ])
    expect(loginDestination(x)).toBe('/admin');
  expect(preorderSignIn('Storefront')).toBe(
    '/admin/login?reason=expired&returnTo=%2Fpreorder',
  );
  expect(preorderSignIn('Bakery dashboard')).toBe(
    '/admin/login?reason=expired&returnTo=%2Fadmin%2Fpreorder',
  );
});
it('expiry screen gives a safe original-order recovery path without a pay action', () => {
  const html = renderToStaticMarkup(
    createElement(ExpiredPreorderSession, { view: 'Storefront' }),
  );
  expect(html).toContain('15-minute');
  expect(html).toContain('original order is saved in this tab');
  expect(html).toContain('Sign in and return');
  expect(html).not.toContain('Pay for this test order');
  expect(html).not.toContain('payment_intent_client_secret');
});
