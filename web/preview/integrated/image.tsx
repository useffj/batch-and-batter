// Browser-only preview substitute for Next image rendering. Excluded from hosted routes.
import type { ImgHTMLAttributes } from 'react';
export default function Image({
  src,
  alt,
  width,
  height,
  style,
  onError,
}: ImgHTMLAttributes<HTMLImageElement>) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt ?? ''}
      width={width}
      height={height}
      style={style}
      onError={onError}
    />
  );
}
