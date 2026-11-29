'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { MediaCall } from '../admin/gallery-client';
import type { PreviewTransfer } from '../admin/gallery-upload';
export type BakeryRuntime = {
  api: <T = unknown>(path: string, body?: unknown) => Promise<T>;
  mediaCall: MediaCall;
  imageTransfer: PreviewTransfer;
  productImage: (productId: string, mediaId: string, menuId?: string) => string;
  local: boolean;
  initialView?: 'Bakery dashboard' | 'Storefront';
  expiresAt?: number;
  payment?: (input: {
    menuId: string;
    orderId: string;
    accessToken: string;
    onUpdate: () => Promise<void>;
  }) => ReactNode;
};
export const BakeryContext = createContext<BakeryRuntime | null>(null);
export function useBakery() {
  const runtime = useContext(BakeryContext);
  if (!runtime) throw Error('Bakery configuration unavailable');
  return runtime;
}
