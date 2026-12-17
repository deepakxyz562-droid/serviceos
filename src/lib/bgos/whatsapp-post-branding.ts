import { db } from '@/lib/db';
import { uploadFile, isS3Configured, isSupabaseStorageConfigured } from '@/lib/supabase-storage';
import { randomBytes } from 'crypto';
import type { BgosConciergeProfileSnapshot } from './whatsapp-concierge-state';

export const META_AI_WHATSAPP_NUMBER = '13135550002';

export interface ConciergeBrandAssets {
  businessName: string;
  phone?: string;
  address?: string;
  city?: string;
  logoUrl?: string;
}

function escapeXml(val: string): string {
  return (val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateClean(val: string, maxLen: number): string {
  const clean = (val || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,\s.-]+$/, '')}...`;
}

/**
 * Build a tailored Meta AI prompt and 1-tap `https://wa.me/13135550002?text=...` URL.
 * Explicitly instructs Meta AI to produce a clean visual WITHOUT baked-in text so our
 * backend can composite the exact Logo, Phone Number, and Address cleanly afterward.
 */
export function buildMetaAiPromptAndUrl(params: {
  businessName: string;
  category?: string;
  city?: string;
  topic?: string;
  caption?: string;
}): { prompt: string; metaAiUrl: string } {
  const biz = (params.businessName || 'Local Business').trim();
  const cat = (params.category || 'local business').trim();
  const city = (params.city || '').trim();
  const rawTopic = (params.topic || params.caption || '').replace(/#\S+/g, '').trim();
  const topicSnippet =
    rawTopic && rawTopic.length > 5 && !/^(create|make|gbp)\s*post/i.test(rawTopic)
      ? rawTopic.slice(0, 110)
      : `promotional showcase for ${biz}`;

  const prompt = [
    `Imagine a high-resolution, vibrant commercial promotional photo for "${biz}" (${cat}${city ? ` in ${city}` : ''}).`,
    `Theme: ${topicSnippet}.`,
    `Bright professional lighting, clean composition, leave open dark space along the bottom 20% edge.`,
    `Do NOT put any words, phone numbers, text, watermarks, or fake logos on the image.`,
  ].join(' ');

  return {
    prompt,
    metaAiUrl: `https://wa.me/${META_AI_WHATSAPP_NUMBER}?text=${encodeURIComponent(prompt)}`,
  };
}

/**
 * Resolve Logo URL + Phone + Address + Business Name from Tenant, BrandProfile,
 * settingsJson, and GBP snapshot.
 */
export async function resolveTenantBrandAssets(params: {
  tenantId: string;
  fallbackBusinessName?: string;
  snapshot?: BgosConciergeProfileSnapshot;
}): Promise<ConciergeBrandAssets> {
  const { tenantId, fallbackBusinessName, snapshot } = params;

  const tenant = await (db.tenant as any)
    ?.findUnique?.({
      where: { id: tenantId },
      select: {
        name: true,
        phone: true,
        address: true,
        city: true,
        logo: true,
        settingsJson: true,
        brandProfile: { select: { logoUrl: true } },
      },
    })
    ?.catch(() => null);

  let settingsLogo = '';
  let settingsPhone = '';
  let settingsAddress = '';
  if (tenant?.settingsJson) {
    try {
      const s = JSON.parse(tenant.settingsJson);
      settingsLogo = s?.logoUrl || s?.bookingPageConfig?.logoUrl || '';
      settingsPhone = s?.activeGbpPhone || s?.bookingPageConfig?.phone || '';
      settingsAddress = s?.activeGbpAddress || s?.bookingPageConfig?.address || '';
    } catch {}
  }

  const rawLogo =
    snapshot?.logoUrl ||
    tenant?.brandProfile?.logoUrl ||
    tenant?.logo ||
    settingsLogo ||
    undefined;

  const logoUrl =
    typeof rawLogo === 'string' && /^https?:\/\//i.test(rawLogo.trim())
      ? rawLogo.trim()
      : undefined;

  return {
    businessName: fallbackBusinessName || tenant?.name || 'Your Business',
    phone: snapshot?.phone || tenant?.phone || settingsPhone || undefined,
    address: snapshot?.address || tenant?.address || settingsAddress || undefined,
    city: snapshot?.city || tenant?.city || undefined,
    logoUrl,
  };
}

/**
 * Persist a business logo URL provided on WhatsApp (`logo https://...` or uploaded logo image)
 * into Tenant.logo, Tenant.settingsJson.logoUrl, and BrandProfile.logoUrl.
 */
export async function saveTenantBrandLogo(params: {
  tenantId: string;
  logoUrl: string;
}): Promise<boolean> {
  const { tenantId, logoUrl } = params;
  if (!tenantId || !/^https?:\/\//i.test(logoUrl.trim())) return false;
  const cleanUrl = logoUrl.trim();

  try {
    const existing = await (db.tenant as any)
      ?.findUnique?.({
        where: { id: tenantId },
        select: { settingsJson: true },
      })
      ?.catch(() => null);

    let settings: Record<string, any> = {};
    if (existing?.settingsJson) {
      try {
        settings = JSON.parse(existing.settingsJson) || {};
      } catch {}
    }
    settings.logoUrl = cleanUrl;
    if (settings.bookingPageConfig && typeof settings.bookingPageConfig === 'object') {
      settings.bookingPageConfig = { ...settings.bookingPageConfig, logoUrl: cleanUrl };
    }

    await (db.tenant as any)
      ?.update?.({
        where: { id: tenantId },
        data: {
          logo: cleanUrl,
          settingsJson: JSON.stringify(settings),
        },
      })
      ?.catch(() => {});

    await (db as any).brandProfile
      ?.updateMany?.({
        where: { tenantId },
        data: { logoUrl: cleanUrl },
      })
      ?.catch(() => {});

    return true;
  } catch {
    return false;
  }
}

async function fetchImageBytes(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    if (!ab.byteLength || ab.byteLength > 10_000_000) return null;
    return Buffer.from(ab);
  } catch {
    return null;
  }
}

/**
 * Composite the tenant's real Logo PNG/JPEG + Business Name + Phone + Address strip cleanly
 * along the bottom of an image (e.g. a Meta AI creation or uploaded photo), upload it,
 * and return the branded public URL.
 */
export async function applyBusinessBrandOverlay(params: {
  tenantId: string;
  imageBuffer?: Buffer;
  imageUrl?: string;
  brand: ConciergeBrandAssets;
}): Promise<{ brandedUrl: string; width: number; height: number } | null> {
  const { tenantId, brand } = params;
  if (!brand.businessName && !brand.phone && !brand.address && !brand.logoUrl) {
    return null;
  }

  let baseBytes = params.imageBuffer || null;
  if (!baseBytes && params.imageUrl) {
    baseBytes = await fetchImageBytes(params.imageUrl);
  }
  if (!baseBytes || !baseBytes.length) return null;

  try {
    const sharpMod = await import('sharp');
    const sharp = (sharpMod as any).default || sharpMod;

    let basePipeline = sharp(baseBytes, { limitInputPixels: 24_000_000 }).rotate();
    const meta = await basePipeline.metadata();
    const rawW = meta.width || 1080;
    const rawH = meta.height || 1080;

    // Normalize width for clean mobile & GBP readability
    const width = Math.min(1200, Math.max(720, rawW));
    const scale = width / rawW;
    const height = Math.max(480, Math.round(rawH * scale));
    basePipeline = basePipeline.resize(width, height, { fit: 'cover' });
    const resizedBase = await basePipeline.png().toBuffer();

    const barH = Math.max(128, Math.min(180, Math.round(height * 0.17)));
    const logoBoxSize = barH - 28;
    const padX = 24;
    const padY = 14;
    const textStartX = padX + logoBoxSize + 20;
    const maxTextChars = Math.max(28, Math.floor((width - textStartX - 24) / 11));

    const bizTitle = escapeXml(truncateClean(brand.businessName || 'Business', maxTextChars));
    const phoneText = brand.phone ? escapeXml(truncateClean(brand.phone, 26)) : '';
    const addrRaw = [brand.address, brand.city].filter(Boolean).join(', ');
    const addrText = addrRaw ? escapeXml(truncateClean(addrRaw, maxTextChars + 10)) : '';

    const initialBadge = escapeXml(
      (brand.businessName || 'B')
        .trim()
        .slice(0, 2)
        .toUpperCase(),
    );

    // Build SVG brand bar for bottom strip
    const svgBar = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${barH}" viewBox="0 0 ${width} ${barH}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bgBar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#0f172a" stop-opacity="0.93"/>
      <stop offset="100%" stop-color="#1e293b" stop-opacity="0.88"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${width}" height="${barH}" fill="url(#bgBar)"/>
  <rect x="0" y="0" width="${width}" height="3" fill="#10b981"/>
  <rect x="${padX}" y="${padY}" width="${logoBoxSize}" height="${logoBoxSize}" rx="16" fill="#ffffff" fill-opacity="${brand.logoUrl ? '0.98' : '0.12'}"/>
  ${
    !brand.logoUrl
      ? `<text x="${padX + logoBoxSize / 2}" y="${padY + logoBoxSize / 2 + 10}" text-anchor="middle" font-family="DejaVu Sans,Arial,sans-serif" font-size="30" font-weight="800" fill="#10b981">${initialBadge}</text>`
      : ''
  }
  <text x="${textStartX}" y="${padY + 34}" font-family="DejaVu Sans,Arial,sans-serif" font-size="26" font-weight="800" fill="#ffffff">${bizTitle}</text>
  ${
    phoneText
      ? `<text x="${textStartX}" y="${padY + 66}" font-family="DejaVu Sans,Arial,sans-serif" font-size="20" font-weight="700" fill="#34d399">Tel: ${phoneText}</text>`
      : ''
  }
  ${
    addrText
      ? `<text x="${textStartX}" y="${padY + (phoneText ? 96 : 68)}" font-family="DejaVu Sans,Arial,sans-serif" font-size="16" font-weight="500" fill="#cbd5e1">${addrText}</text>`
      : ''
  }
</svg>`;

    const composites: Array<{ input: Buffer; top: number; left: number }> = [
      {
        input: Buffer.from(svgBar),
        top: height - barH,
        left: 0,
      },
    ];

    // If a real logoUrl exists, fetch & center inside the rounded logo box
    if (brand.logoUrl) {
      const logoBytes = await fetchImageBytes(brand.logoUrl);
      if (logoBytes && logoBytes.length > 0) {
        const innerSize = Math.max(48, logoBoxSize - 12);
        const logoPng = await sharp(logoBytes)
          .resize(innerSize, innerSize, {
            fit: 'contain',
            background: { r: 255, g: 255, b: 255, alpha: 0 },
          })
          .png()
          .toBuffer()
          .catch(() => null);
        if (logoPng) {
          composites.push({
            input: logoPng,
            top: height - barH + padY + 6,
            left: padX + 6,
          });
        }
      }
    }

    const brandedBuffer = await sharp(resizedBase)
      .composite(composites)
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();

    if (
      process.env.NODE_ENV === 'test' ||
      (!isS3Configured() && !isSupabaseStorageConfigured() && process.env.NODE_ENV === 'production')
    ) {
      return null;
    }

    const fileName = `branded-${Date.now()}-${randomBytes(3).toString('hex')}.jpg`;
    const uploaded = await uploadFile({
      bucket: 'campaign-assets',
      companyId: tenantId,
      folder: 'whatsapp-branded-posts',
      fileName,
      file: brandedBuffer,
      contentType: 'image/jpeg',
    });

    return uploaded?.url ? { brandedUrl: uploaded.url, width, height } : null;
  } catch (err) {
    console.warn('[whatsapp-post-branding] overlay skipped:', err instanceof Error ? err.message : err);
    return null;
  }
}
