import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { extractCleanCity } from '@/lib/reviews/reply-prompt';

export type ReviewQrMode = 'ai' | 'direct';

export interface CustomerReviewContext {
  tenantId: string;
  slug: string;
  businessName: string;
  logoUrl: string | null;
  category: string;
  city: string | null;
  tagline: string;
  rating: number;
  totalReviews: number;
  reviewDestinationUrl: string;
  mapsDestinationUrl: string;
  qrMode: ReviewQrMode;
  services: string[];
  highlights: string[];
}

function normalizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function safeParseJsonObject(raw: unknown): Record<string, any> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Resolves business metadata, services, and Google destination URL for a public
 * Review QR code (`/r/[code]`). Matches `tenant.slug`, `tenant.id`, or custom
 * `bookingPageConfig.publicSlug`.
 */
export async function resolveCustomerReviewContext(
  code: string,
): Promise<CustomerReviewContext | null> {
  const cleanCode = decodeURIComponent(code || '').trim();
  if (!cleanCode || cleanCode.length > 128) return null;

  let tenant = await db.tenant
    .findFirst({
      where: {
        OR: [{ slug: cleanCode }, { id: cleanCode }],
      },
      include: { brandProfile: true },
    })
    .catch(() => null);

  if (!tenant) {
    const candidates = await db.tenant
      .findMany({
        where: { settingsJson: { contains: cleanCode } },
        take: 10,
        include: { brandProfile: true },
      })
      .catch(() => []);
    tenant =
      candidates.find((row) => {
        const s = safeParseJsonObject(row.settingsJson);
        return s?.bookingPageConfig?.publicSlug === cleanCode;
      }) || null;
  }

  if (!tenant) return null;

  const settings = safeParseJsonObject(tenant.settingsJson);
  const brandBrain = settings?.brandBrain || {};
  const bookingConfig = settings?.bookingPageConfig || {};

  const googleAccount = await prepareGoogleAccount(tenant.id).catch(() => null);
  const gbpMeta = (googleAccount?.metadata || {}) as Record<string, any>;

  const businessName = String(
    bookingConfig.businessName ||
      tenant.brandProfile?.businessName ||
      gbpMeta.title ||
      tenant.name ||
      'Our Business',
  ).trim();

  const rawPlaceId =
    (typeof gbpMeta.placeId === 'string' && gbpMeta.placeId.trim()) ||
    (typeof tenant.googlePlaceId === 'string' && tenant.googlePlaceId.trim()) ||
    '';

  let reviewDestinationUrl = normalizeSafeHttpUrl(tenant.googleBusinessProfileUrl);
  if (rawPlaceId) {
    reviewDestinationUrl = `https://search.google.com/local/writereview?placeid=${encodeURIComponent(rawPlaceId)}`;
  }
  if (!reviewDestinationUrl) {
    reviewDestinationUrl = normalizeSafeHttpUrl(gbpMeta.mapsUri);
  }
  if (!reviewDestinationUrl) {
    reviewDestinationUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`;
  }

  const mapsDestinationUrl =
    normalizeSafeHttpUrl(gbpMeta.mapsUri) ||
    (rawPlaceId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(rawPlaceId)}`
      : reviewDestinationUrl);

  const [servicesRows, reviewRows] = await Promise.all([
    db.service
      .findMany({
        where: { tenantId: tenant.id, isActive: true },
        select: { name: true },
        take: 6,
      })
      .catch(() => []),
    db.review
      .findMany({
        where: { tenantId: tenant.id, source: 'google' },
        select: { rating: true },
        take: 250,
      })
      .catch(() => []),
  ]);

  const totalReviews = reviewRows.length;
  const rating =
    totalReviews > 0
      ? Number(
          (
            reviewRows.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) /
            totalReviews
          ).toFixed(1),
        )
      : 5.0;

  const services = servicesRows
    .map((s) => String(s.name || '').trim())
    .filter((s) => s.length >= 2 && s.length <= 60);

  const rawUsps = Array.isArray(brandBrain?.usps)
    ? brandBrain.usps
    : Array.isArray(tenant.brandProfile?.uspsJson ? safeParseArray(tenant.brandProfile.uspsJson) : [])
      ? safeParseArray(tenant.brandProfile?.uspsJson)
      : [];
  const highlights = rawUsps
    .map((u: unknown) => String(u || '').trim())
    .filter((u: string) => u.length >= 3 && u.length <= 80)
    .slice(0, 5);

  const rawCategory = String(
    gbpMeta.primaryCategory ||
      tenant.industry ||
      tenant.brandProfile?.industry ||
      'local business',
  ).trim();

  const city = extractCleanCity(
    String(
      gbpMeta.address ||
        brandBrain?.brandDetails?.addressOnPoster ||
        tenant.address ||
        '',
    ),
  );

  const logoUrl =
    normalizeSafeHttpUrl(bookingConfig.logoUrl) ||
    normalizeSafeHttpUrl(brandBrain?.brandDetails?.logoUrl) ||
    normalizeSafeHttpUrl(tenant.logo) ||
    null;

  const tagline = String(
    brandBrain?.brandDetails?.tagline ||
      gbpMeta.description ||
      'Thank you for visiting us!',
  )
    .trim()
    .slice(0, 140);

  const qrMode: ReviewQrMode = settings?.reviewQrMode === 'direct' ? 'direct' : 'ai';

  return {
    tenantId: tenant.id,
    slug: String(bookingConfig.publicSlug || tenant.slug || tenant.id),
    businessName,
    logoUrl,
    category: rawCategory || 'local business',
    city: city || null,
    tagline,
    rating,
    totalReviews,
    reviewDestinationUrl,
    mapsDestinationUrl,
    qrMode,
    services,
    highlights,
  };
}

function safeParseArray(raw: unknown): unknown[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function pickSeededIndex(seed: string | number | undefined, length: number): number {
  if (length <= 1) return 0;
  if (seed === undefined) return Math.floor(Math.random() * length);
  const str = String(seed);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash % length;
}

function sanitizeCustomerReviewText(raw: string): string {
  let clean = String(raw || '')
    .replace(/^["'`“”]+|["'`“”]+$/g, '')
    .replace(/\*\*|__/g, '')
    .replace(/\[\s*(?:your name|business name|service|date|city)\s*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip accidental prefixes like "Review:" or "5-Star Review:"
  clean = clean.replace(/^(?:5[- ]?star\s*)?review\s*:\s*/i, '').trim();
  return clean;
}

function buildFallbackPositiveReviews(ctx: CustomerReviewContext): string[] {
  const name = ctx.businessName;
  const cityPhrase = ctx.city ? ` in ${ctx.city}` : '';
  const service = ctx.services[0];
  const servicePhrase = service ? ` for ${service}` : '';

  return [
    `Had a wonderful experience at ${name}${servicePhrase}! The team was welcoming, attentive, and made sure everything went smoothly. Easily deserves 5 stars — I will definitely be coming back.`,
    `Really impressed with the service at ${name}${cityPhrase}. Everything was clean, quick, and handled with genuine care. Highly recommend them to anyone looking for great quality!`,
    `Top-notch experience with ${name}! The staff is polite, helpful, and very professional from start to finish. Thank you for the awesome service — 5 stars all the way.`,
    `Visited ${name}${servicePhrase} and could not be happier with the result. Friendly people, great attention to detail, and zero hassle. Definitely recommend giving them a try!`,
    `Such a pleasant experience at ${name}${cityPhrase}. Fair, transparent, and super smooth from the moment I walked in. Will gladly refer friends and family here!`,
    `Five stars for ${name}! The quality of service exceeded my expectations, and the team made me feel valued the entire time. Thank you for the great work!`,
  ];
}

// Lightweight per-tenant ring buffer of freshly AI-generated reviews so consecutive scans stay instant & varied.
const tenantReviewPool = new Map<string, Array<{ text: string; createdAt: number }>>();
const POOL_TTL_MS = 15 * 60 * 1000;

function popPooledAiReview(tenantId: string, avoidText?: string): string | null {
  const entries = tenantReviewPool.get(tenantId);
  if (!entries || entries.length === 0) return null;
  const now = Date.now();
  const valid = entries.filter((e) => now - e.createdAt < POOL_TTL_MS);
  if (valid.length === 0) {
    tenantReviewPool.delete(tenantId);
    return null;
  }
  const idx = avoidText ? valid.findIndex((e) => e.text !== avoidText) : 0;
  const chosenIdx = idx >= 0 ? idx : 0;
  const [chosen] = valid.splice(chosenIdx, 1);
  tenantReviewPool.set(tenantId, valid);
  return chosen?.text || null;
}

const STYLES = [
  'warm and enthusiastic',
  'short and natural',
  'grateful and specific about hospitality and quality',
  'friendly everyday customer voice',
  'polished and appreciative',
];

/**
 * Generates an instant, ready-to-paste positive 5-star Google review for the
 * business with zero customer questions required. Falls back seamlessly if AI
 * takes longer than `timeoutMs` or no AI key is available.
 */
export async function generateCustomerPositiveReview(
  ctx: CustomerReviewContext,
  options?: {
    seed?: string | number;
    previousText?: string;
    timeoutMs?: number;
    skipAi?: boolean;
  },
): Promise<{ reviewText: string; source: 'ai' | 'template' }> {
  if (!options?.skipAi && !options?.previousText) {
    const pooled = popPooledAiReview(ctx.tenantId);
    if (pooled) {
      return { reviewText: pooled, source: 'ai' };
    }
  }

  const fallbacks = buildFallbackPositiveReviews(ctx);
  const pickFallback = () => {
    const startIdx = pickSeededIndex(options?.seed, fallbacks.length);
    for (let offset = 0; offset < fallbacks.length; offset++) {
      const candidate = fallbacks[(startIdx + offset) % fallbacks.length];
      if (!options?.previousText || candidate !== options.previousText) {
        return candidate;
      }
    }
    return fallbacks[0];
  };

  if (options?.skipAi) {
    return { reviewText: pickFallback(), source: 'template' };
  }

  const style = STYLES[pickSeededIndex(options?.seed ?? Date.now(), STYLES.length)];
  const serviceList =
    ctx.services.length > 0 ? ctx.services.slice(0, 4).join(', ') : ctx.category;

  const systemPrompt =
    'You write short, authentic, natural-sounding 5-star Google reviews from the perspective of a happy customer. ' +
    'Write 2 to 3 concise sentences (30 to 55 words total). Use plain natural English, never sound robotic, never use hashtags, ' +
    'never invent fake prices or staff names, and output ONLY the review paragraph text with no surrounding quotes.';

  const userPrompt = [
    `Business Name: ${ctx.businessName}`,
    `Category: ${ctx.category}`,
    ctx.city ? `Location/City: ${ctx.city}` : null,
    serviceList ? `Services / Offerings: ${serviceList}` : null,
    ctx.highlights.length > 0 ? `Strengths: ${ctx.highlights.join(', ')}` : null,
    `Tone: ${style}, strictly positive 5-star experience.`,
    options?.previousText
      ? `Write a distinctly different opening and wording from: "${options.previousText}"`
      : null,
    'Write the customer Google review now:',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const res = await callAI({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.9,
      maxTokens: 150,
      timeoutMs: options?.timeoutMs ?? 3200,
      usageContext: { tenantId: ctx.tenantId, feature: 'review_qr_customer_writer' },
    });

    const cleaned = sanitizeCustomerReviewText(res?.text || '');
    if (
      cleaned.length >= 45 &&
      cleaned.length <= 420 &&
      cleaned !== options?.previousText
    ) {
      return { reviewText: cleaned, source: 'ai' };
    }
  } catch {
    /* Seamless fallback below so QR scan never blocks or fails */
  }

  return { reviewText: pickFallback(), source: 'template' };
}
