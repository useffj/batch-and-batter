import { describe, it, expect } from 'vitest';
import { restoreBag } from './bag';
const menu = {
  menuId: 'week1',
  closesAt: '2026-12-03T04:00:00.000Z',
  products: [{ productId: 'cookie' }],
};
const bag = {
  menuId: 'week1',
  checkoutId: '11111111-1111-4111-8111-111111111111',
  expiresAt: menu.closesAt,
  items: [{ productId: 'cookie', quantity: 72 }],
};
describe('Non-reserving weekly bag', () => {
  it('restores quantities above the old twelve-cookie cap', () =>
    expect(
      restoreBag(JSON.stringify(bag), menu, Date.parse('2026-12-01')).bag,
    ).toEqual(bag));
  it('never carries a bag to another week', () =>
    expect(
      restoreBag(JSON.stringify(bag), { ...menu, menuId: 'week2' }, 0),
    ).toEqual({ bag: null, expired: true }));
  it('expires exactly at closing', () =>
    expect(
      restoreBag(JSON.stringify(bag), menu, Date.parse(menu.closesAt)).expired,
    ).toBe(true));
  it.each([
    '{',
    JSON.stringify({ ...bag, items: [{ productId: 'cookie', quantity: -1 }] }),
    JSON.stringify({ ...bag, items: [{ productId: 'other', quantity: 1 }] }),
    JSON.stringify({ ...bag, items: [...bag.items, ...bag.items] }),
  ])('rejects malformed or unavailable lines', (raw) =>
    expect(restoreBag(raw, menu, 0).bag).toBeNull(),
  );
});
