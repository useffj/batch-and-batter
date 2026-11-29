// Local preview adapters only. No production route imports this module.
import { mediaResponse, mediaPath } from '../admin/media-contract';
import type { MediaCall } from '../admin/gallery-client';
import type { PreviewTransfer } from '../admin/gallery-upload';
export async function localApi<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const r = await fetch('/__preview/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  });
  if (path === 'admin/csv' && r.ok) return (await r.text()) as T;
  const v = await r.json();
  if (!r.ok) throw Error(v.error ?? 'Service unavailable.');
  return v;
}
export const localMediaCall: MediaCall = async (
  target,
  method = 'GET',
  body,
  key,
) => {
  mediaPath(target, method);
  const value = await localApi<{
    authorization?: {
      url: string;
      fields: Record<string, string>;
      expiresAt: number;
    };
    upload?: unknown;
  }>('admin/media', { target, method, body, key });
  const { authorization, ...response } = value;
  const parsed = mediaResponse(response, target);
  if (authorization) {
    if (
      authorization.url !==
        '/__preview/media-upload/' +
          target.productId +
          '/' +
          (parsed as { upload: { uploadId: string } }).upload.uploadId ||
      authorization.expiresAt <= Date.now()
    )
      throw Error('Invalid local upload');
    return { ...parsed, authorization };
  }
  return parsed;
};
export const localImageTransfer: PreviewTransfer = async (file, a) => {
  if (
    !/^\/__preview\/media-upload\/[0-9A-HJKMNP-TV-Z]{26}\/[a-f0-9]{64}$/.test(
      a.url,
    ) ||
    a.expiresAt <= Date.now()
  )
    throw Error('Invalid local upload');
  const r = await fetch(a.url, {
    method: 'POST',
    headers: { 'content-type': file.type },
    body: await file.arrayBuffer(),
    redirect: 'error',
  });
  if (!r.ok) throw Error('Upload unavailable.');
};
export const productImage = (
  productId: string,
  mediaId: string,
  menuId?: string,
) =>
  '/__preview/image/' +
  encodeURIComponent(productId) +
  '/' +
  encodeURIComponent(mediaId) +
  (menuId ? '?menu=' + encodeURIComponent(menuId) : '');
