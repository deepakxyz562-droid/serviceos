// Versioned paths bypass browser/CDN caches of the former platform favicons.
export const BOS_FAVICON_SRC = '/bos/favicon-v2.ico';
export const BOS_TOUCH_ICON_SRC = '/bos/logo-mark.png?v=20261013';

export const BGOS_FAVICON_SRC = '/bgos/favicon.ico?v=20261201';
export const BGOS_ICON_PNG_SRC = '/bgos/icon-192.png?v=20261201';
export const BGOS_TOUCH_ICON_SRC = '/bgos/apple-touch-icon.png?v=20261201';

/** Resolve legacy root-layout icons before hydration, only on the BOS host. */
export function bosIconRedirect(product: string, pathname: string): string | null {
  if (product !== 'bos') return null;
  if (pathname === '/favicon.ico') return BOS_FAVICON_SRC;
  if (/^\/(?:favicon(?:-16)?|icon-(?:152|167|180|192|512)(?:-maskable)?)\.png$/.test(pathname)) {
    return BOS_TOUCH_ICON_SRC;
  }
  return null;
}

/** Resolve legacy root-layout icons before hydration, only on the BGOS host. */
export function bgosIconRedirect(product: string, pathname: string): string | null {
  if (product !== 'bgos') return null;
  if (pathname === '/favicon.ico') return BGOS_FAVICON_SRC;
  if (
    pathname === '/apple-touch-icon.png' ||
    pathname === '/apple-touch-icon-precomposed.png' ||
    /^\/icon-(?:152|167|180)\.png$/.test(pathname)
  ) {
    return BGOS_TOUCH_ICON_SRC;
  }
  if (/^\/(?:favicon(?:-16)?|icon-(?:192|512)(?:-maskable)?)\.png$/.test(pathname)) {
    return BGOS_ICON_PNG_SRC;
  }
  return null;
}
