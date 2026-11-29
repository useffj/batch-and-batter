'use client';
import { mediaPath, mediaResponse } from '../admin/media-contract';
import type { MediaCall } from '../admin/gallery-client';
export async function hostedApi<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const r = await fetch('/api/preorder/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  const value = await r.json();
  if (!r.ok) throw Error(value.error ?? 'Service unavailable.');
  return value;
}
export const hostedMediaCall: MediaCall = async (
  target,
  method = 'GET',
  body,
  key,
) => {
  mediaPath(target, method);
  const value = await hostedApi('admin/media', {
    target,
    method,
    ...(body === undefined ? {} : { body }),
    ...(key ? { key } : {}),
  });
  return mediaResponse(value, target, false);
};
export const hostedImage = (productId: string, mediaId: string) =>
  '/api/preorder/image/' +
  encodeURIComponent(productId) +
  '/' +
  encodeURIComponent(mediaId);
