'use client';
import { mediaPath, mediaResponse } from '../admin/media-contract';
import type { MediaCall } from '../admin/gallery-client';
export class PreorderSessionExpired extends Error {
  constructor() {
    super('SESSION_EXPIRED');
  }
}
export function createHostedClient(
  expiresAt: number,
  onExpired: () => void,
  transport: typeof fetch = fetch,
  now = Date.now,
) {
  let expired = false;
  const expire = () => {
    if (!expired) {
      expired = true;
      onExpired();
    }
  };
  const api = async <T = unknown>(path: string, body?: unknown): Promise<T> => {
    if (!Number.isFinite(expiresAt) || now() >= expiresAt) expire();
    if (expired) throw new PreorderSessionExpired();
    const r = await transport('/api/preorder/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    const value = await r.json();
    if (
      r.status === 401 ||
      ['SESSION_EXPIRED', 'EXPIRED', 'UNAUTHENTICATED'].includes(value.error)
    ) {
      expire();
      throw new PreorderSessionExpired();
    }
    if (!r.ok) throw Error(value.error ?? 'Service unavailable.');
    return value;
  };
  const mediaCall: MediaCall = async (target, method = 'GET', body, key) => {
    mediaPath(target, method);
    const value = await api('admin/media', {
      target,
      method,
      ...(body === undefined ? {} : { body }),
      ...(key ? { key } : {}),
    });
    return mediaResponse(value, target, false);
  };
  return { api, mediaCall, expire };
}
export const hostedImage = (productId: string, mediaId: string) =>
  '/api/preorder/image/' +
  encodeURIComponent(productId) +
  '/' +
  encodeURIComponent(mediaId);
