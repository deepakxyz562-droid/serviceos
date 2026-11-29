import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { assertSafePublicHttpUrl } from '@/lib/seo/safe-fetch';
import {
  buildBusinessMonogramSvg,
  normalizeFaviconSize,
} from './business-favicon-meta';

export {
  buildBgosBusinessIconsMetadata,
  buildBgosSubdomainFaviconRewrite,
  buildBusinessFaviconUrl,
  buildBusinessFaviconVersion,
  buildBusinessMonogramSvg,
  normalizeFaviconSize,
  type BusinessFaviconSeed,
} from './business-favicon-meta';

const MAX_LOGO_BYTES = 3 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 2500;
const PUBLIC_ROOT = path.resolve(process.cwd(), 'public');

export interface RenderedFaviconAsset {
  body: Buffer;
  contentType: 'image/png' | 'image/svg+xml';
  source: 'logo' | 'monogram';
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Buffer | null> {
  const contentLength = res.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    return null;
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const arr = await res.arrayBuffer();
    return arr.byteLength <= maxBytes ? Buffer.from(arr) : null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

/**
 * Safely read a tenant logo from local `public/` storage or a public HTTPS URL
 * with SSRF host validation, redirect inspection, size cap, and timeout.
 */
export async function fetchSafeLogoBuffer(rawLogoUrl: string): Promise<Buffer | null> {
  const trimmed = String(rawLogoUrl || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/')) {
    const cleanRel = trimmed.split('?')[0].replace(/^\/+/, '');
    if (!cleanRel || cleanRel.startsWith('api/')) return null;
    const resolved = path.resolve(PUBLIC_ROOT, cleanRel);
    if (!resolved.startsWith(PUBLIC_ROOT + path.sep)) return null;
    try {
      const stat = await fs.stat(resolved);
      if (!stat.isFile() || stat.size > MAX_LOGO_BYTES) return null;
      return await fs.readFile(resolved);
    } catch {
      return null;
    }
  }

  let currentUrl: string;
  try {
    currentUrl = (await assertSafePublicHttpUrl(trimmed)).toString();
  } catch {
    return null;
  }

  for (let hop = 0; hop <= 2; hop++) {
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'image/png,image/jpeg,image/webp,image/svg+xml,image/*;q=0.8',
          'User-Agent': 'BGOS-Favicon-Generator/1.0 (+https://bgos.site)',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || hop === 2) return null;
        const nextUrl = new URL(loc, currentUrl).toString();
        currentUrl = (await assertSafePublicHttpUrl(nextUrl)).toString();
        continue;
      }

      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.startsWith('image/')) {
        return null;
      }
      return await readResponseWithLimit(res, MAX_LOGO_BYTES);
    } catch {
      return null;
    }
  }

  return null;
}

async function normalizeLogoToPng(logoBuffer: Buffer, size: number, opaque: boolean): Promise<Buffer> {
  const paddingRatio = size <= 32 ? 0.1 : 0.12;
  const innerSize = Math.max(12, Math.round(size * (1 - paddingRatio * 2)));

  const fittedLogo = await sharp(logoBuffer)
    .rotate()
    .resize(innerSize, innerSize, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    })
    .png()
    .toBuffer();

  const offset = Math.floor((size - innerSize) / 2);
  const squared = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([{ input: fittedLogo, left: offset, top: offset }])
    .png()
    .toBuffer();

  if (opaque) {
    return sharp(squared).flatten({ background: '#ffffff' }).png().toBuffer();
  }

  const radius = Math.round(size * 0.22);
  const squircleMask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#ffffff"/></svg>`,
  );

  return sharp(squared)
    .composite([{ input: squircleMask, blend: 'dest-in' }])
    .png()
    .toBuffer();
}

/**
 * Render a favicon for a subscriber business using its uploaded logo when available,
 * or an auto-generated branded monogram badge as a resilient fallback.
 */
export async function renderBusinessFaviconImage(options: {
  slug: string;
  businessName?: string | null;
  logoUrl?: string | null;
  accentColor?: string | null;
  size?: number;
  format?: 'png' | 'svg';
  opaque?: boolean;
}): Promise<RenderedFaviconAsset> {
  const size = normalizeFaviconSize(options.size);
  const opaque = Boolean(options.opaque);
  const format = options.format === 'svg' ? 'svg' : 'png';

  if (format === 'png' && options.logoUrl) {
    try {
      const logoBuffer = await fetchSafeLogoBuffer(options.logoUrl);
      if (logoBuffer && logoBuffer.byteLength > 0) {
        const body = await normalizeLogoToPng(logoBuffer, size, opaque);
        return { body, contentType: 'image/png', source: 'logo' };
      }
    } catch {
      // Fall through cleanly to monogram generation when image decode fails.
    }
  }

  const svg = buildBusinessMonogramSvg({
    slug: options.slug,
    businessName: options.businessName,
    accentColor: options.accentColor,
    size,
    opaque,
  });

  if (format === 'svg') {
    return {
      body: Buffer.from(svg, 'utf8'),
      contentType: 'image/svg+xml',
      source: 'monogram',
    };
  }

  const pngBuffer = await sharp(Buffer.from(svg, 'utf8')).png().toBuffer();
  return {
    body: pngBuffer,
    contentType: 'image/png',
    source: 'monogram',
  };
}
