export type SavedBag = {
  menuId: string;
  checkoutId: string;
  expiresAt: string;
  items: { productId: string; quantity: number }[];
};
export const bagKey = 'batch-batter-weekly-bag-v1';
export function restoreBag(
  raw: string | null,
  menu: { menuId: string; closesAt: string; products: { productId: string }[] },
  now: number,
): { bag: SavedBag | null; expired: boolean } {
  if (!raw) return { bag: null, expired: false };
  try {
    const b = JSON.parse(raw) as SavedBag;
    if (
      b.menuId !== menu.menuId ||
      b.expiresAt !== menu.closesAt ||
      now >= Date.parse(menu.closesAt)
    )
      return { bag: null, expired: true };
    if (
      !/^[a-f0-9-]{36}$/.test(b.checkoutId) ||
      !Array.isArray(b.items) ||
      b.items.length > 5 ||
      new Set(b.items.map((i) => i.productId)).size !== b.items.length ||
      b.items.some(
        (i) =>
          !menu.products.some((p) => p.productId === i.productId) ||
          !Number.isSafeInteger(i.quantity) ||
          i.quantity < 1 ||
          i.quantity > 1_000_000,
      )
    )
      throw Error('Invalid bag');
    return { bag: b, expired: false };
  } catch {
    return { bag: null, expired: true };
  }
}
