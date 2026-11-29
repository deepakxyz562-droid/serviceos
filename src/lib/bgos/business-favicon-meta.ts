import {
  getAccentContrastColor,
  getInitials,
  getSafeAccent,
} from '@/components/bgos/public-page/profile-helpers';

const ALLOWED_SIZES = [16, 32, 48, 64, 96, 180, 192] as const;

export interface BusinessFaviconSeed {
  slug: string;
  businessName?: string | null;
  logoUrl?: string | null;
  accentColor?: string | null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Clamp requested icon size to the closest supported square dimension.
 */
export function normalizeFaviconSize(raw?: string | number | null): number {
  const numeric = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(numeric) || numeric <= 0) return 64;
  return ALLOWED_SIZES.reduce((best, candidate) =>
    Math.abs(candidate - numeric) < Math.abs(best - numeric) ? candidate : best,
  );
}

/**
 * Deterministic isomorphic fingerprint token (works in Edge, Server, and Browser)
 * so cached tab/shortcut icons auto-refresh when business branding changes.
 */
export function buildBusinessFaviconVersion(seed: BusinessFaviconSeed): string {
  const payload = [
    seed.slug.trim().toLowerCase(),
    (seed.businessName || '').trim(),
    (seed.logoUrl || '').trim(),
    (seed.accentColor || '').trim(),
  ].join('|');

  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

/**
 * Build dynamic favicon endpoint URL for a subscriber business.
 */
export function buildBusinessFaviconUrl(
  seed: BusinessFaviconSeed,
  options?: { size?: number; opaque?: boolean; format?: 'png' | 'svg' },
): string {
  const safeSlug = encodeURIComponent(seed.slug.trim().toLowerCase());
  const size = normalizeFaviconSize(options?.size ?? 32);
  const version = buildBusinessFaviconVersion(seed);
  const params = new URLSearchParams({ size: String(size), v: version });
  if (options?.opaque) params.set('opaque', '1');
  if (options?.format === 'svg') params.set('format', 'svg');
  return `/api/bgos/favicon/${safeSlug}?${params.toString()}`;
}

export interface BusinessIconsMetadata {
  icon: Array<{ url: string; sizes: string; type: string }>;
  shortcut: string;
  apple: Array<{ url: string; sizes: string; type: string }>;
}

/**
 * Build per-business Next.js `Metadata['icons']` entries pointing at `/api/bgos/favicon/[slug]`.
 */
export function buildBgosBusinessIconsMetadata(seed: BusinessFaviconSeed): BusinessIconsMetadata {
  const url32 = buildBusinessFaviconUrl(seed, { size: 32 });
  const url48 = buildBusinessFaviconUrl(seed, { size: 48 });
  const url192 = buildBusinessFaviconUrl(seed, { size: 192 });
  const apple180 = buildBusinessFaviconUrl(seed, { size: 180, opaque: true });

  return {
    icon: [
      { url: url32, sizes: '32x32', type: 'image/png' },
      { url: url48, sizes: '48x48', type: 'image/png' },
      { url: url192, sizes: '192x192', type: 'image/png' },
    ],
    shortcut: url32,
    apple: [{ url: apple180, sizes: '180x180', type: 'image/png' }],
  };
}

/**
 * Rewrite root icon paths requested on `<slug>.bgos.site` subdomains directly to that
 * tenant's dynamic favicon handler so BGOS platform icons never leak on subdomains.
 */
export function buildBgosSubdomainFaviconRewrite(slug: string, pathname: string): string | null {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  if (pathname === '/favicon.ico' || pathname === '/favicon.png') {
    return `/api/bgos/favicon/${encodeURIComponent(cleanSlug)}?size=32`;
  }
  if (pathname === '/favicon-16.png') {
    return `/api/bgos/favicon/${encodeURIComponent(cleanSlug)}?size=16`;
  }
  if (
    pathname === '/apple-touch-icon.png' ||
    pathname === '/apple-touch-icon-precomposed.png'
  ) {
    return `/api/bgos/favicon/${encodeURIComponent(cleanSlug)}?size=180&opaque=1`;
  }
  const iconMatch = pathname.match(/^\/icon-(152|167|180|192|512)(?:-maskable)?\.png$/);
  if (iconMatch) {
    const requestedSize = Number(iconMatch[1]);
    const isApple = requestedSize === 152 || requestedSize === 167 || requestedSize === 180;
    const size = normalizeFaviconSize(requestedSize);
    return `/api/bgos/favicon/${encodeURIComponent(cleanSlug)}?size=${size}${isApple ? '&opaque=1' : ''}`;
  }
  return null;
}

function humanizeSlugName(slug: string): string {
  return slug
    .trim()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Business';
}

/**
 * Build a crisp monogram badge SVG from the business name and accent color.
 */
export function buildBusinessMonogramSvg(options: {
  slug: string;
  businessName?: string | null;
  accentColor?: string | null;
  size: number;
  opaque?: boolean;
}): string {
  const size = normalizeFaviconSize(options.size);
  const displayName = (options.businessName || '').trim() || humanizeSlugName(options.slug);
  const initials = escapeXml(getInitials(displayName));
  const bg = getSafeAccent(options.accentColor);
  const fg = getAccentContrastColor(bg);
  const radius = options.opaque ? 0 : Math.round(size * 0.24);
  const fontSize = Math.round(size * (initials.length > 1 ? 0.43 : 0.52));
  const strokeWidth = Math.max(1, Math.round(size * 0.03));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`,
    `<defs>`,
    `<linearGradient id="bgosMonogramGrad" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${bg}" />`,
    `<stop offset="100%" stop-color="${bg}" stop-opacity="0.92" />`,
    `</linearGradient>`,
    `</defs>`,
    `<rect width="${size}" height="${size}" rx="${radius}" fill="url(#bgosMonogramGrad)" />`,
    !options.opaque && size >= 32
      ? `<rect x="${strokeWidth / 2}" y="${strokeWidth / 2}" width="${size - strokeWidth}" height="${size - strokeWidth}" rx="${Math.max(0, radius - strokeWidth / 2)}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="${strokeWidth}" />`
      : '',
    `<text x="50%" y="52%" text-anchor="middle" dominant-baseline="central" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="-0.03em" fill="${fg}">${initials}</text>`,
    `</svg>`,
  ].join('');
}
