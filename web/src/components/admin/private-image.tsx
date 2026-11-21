'use client';
import Image from 'next/image';
import { CookiePhoto } from '../storefront/presentation';
import { useState } from 'react';
import {
  mediaBrowserPath,
  type MediaScope,
} from '../../lib/admin/media-contract';
export function PrivateImage({
  productId,
  mediaId,
  alt,
  scope = 'isolated',
}: {
  productId: string;
  mediaId: string;
  alt: string;
  scope?: MediaScope;
}) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <CookiePhoto name={alt} />
  ) : (
    <Image
      unoptimized
      width={480}
      height={480}
      style={{
        width: '100%',
        height: 'auto',
        maxHeight: '16rem',
        objectFit: 'contain',
      }}
      src={
        mediaBrowserPath(
          { productId, itemId: mediaId, kind: 'asset' },
          'GET',
          scope,
        ) + '/image'
      }
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
