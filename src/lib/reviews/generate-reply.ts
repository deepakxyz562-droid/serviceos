import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { getTenantSeoContext, safeParseJsonObject } from '@/lib/gbp/seo-context';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  NOISY_FALLBACK_CATEGORY_RE,
  isDummyServiceAreaToken,
  isPlaceholderBusinessCategory,
  isPollutedSeoKeyword,
} from '@/lib/bgos-business-sanitizers';
import {
  buildReviewReplyPrompt,
  classifyBusinessDeliveryModel,
  extractCleanCity,
  sanitizeGeneratedReviewReply,
  type BusinessDeliveryModel,
  type ReviewSentiment,
} from '@/lib/reviews/reply-prompt';

export interface ReviewReplyKeywordUsage {
  keyword: string;
  volume: string;
}

export interface ResolvedReviewBusinessContext {
  tenantId: string;
  businessName: string;
  category: string;
  city?: string;
  address?: string;
  phone?: string;
  email?: string;
  salutation?: string;
  language: string;
  services: string[];
  seoKeywords: string[];
  negativeBoundaries: string[];
  searchTerms: Array<{ keyword: string; count: number }>;
  googleAccount: Awaited<ReturnType<typeof prepareGoogleAccount>> | null;
  gbpMeta: Record<string, any>;
}

export interface GenerateReviewReplyInput {
  tenantId: string;
  author?: string | null;
  rating?: number | null;
  comment?: string | null;
  language?: string | null;
  salutation?: string | null;
  timeoutMs?: number;
  context?: ResolvedReviewBusinessContext;
}

export interface GenerateReviewReplyOutput {
  replyText: string;
  sentiment: ReviewSentiment;
  deliveryModel: BusinessDeliveryModel;
  resolvedCity?: string;
  category: string;
  businessName: string;
  keywords: ReviewReplyKeywordUsage[];
}

export function resolveAuthoritativeReviewCategory(opts: {
  gbpCategory?: string | null;
  settingsCategory?: string | null;
  brandIndustry?: string | null;
  tenantIndustry?: string | null;
  services?: string[];
}): string {
  const candidates = [
    opts.gbpCategory,
    opts.settingsCategory,
    opts.brandIndustry,
    opts.tenantIndustry,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  // Prefer the first specific category that is neither generic placeholder nor a noisy venue fallback
  const specificNonNoisy = candidates.find(
    (c) => !isPlaceholderBusinessCategory(c) && !NOISY_FALLBACK_CATEGORY_RE.test(c),
  );
  if (specificNonNoisy) return specificNonNoisy;

  // If the primary candidate is software/IT service-backed even when metadata says Corporate/Community
  const svcText = Array.isArray(opts.services) ? opts.services.join(' ') : '';
  if (/\b(software|web application|mobile app|cloud|saas|ai\b|automation|amc|devops)\b/i.test(svcText)) {
    return 'Software company';
  }

  return candidates.find((c) => !isPlaceholderBusinessCategory(c)) || candidates[0] || '';
}

/**
 * Load unified, sanitized tenant + GBP + SEO context for AI review replies.
 */
export async function resolveReviewBusinessContext(
  tenantId: string,
  options?: {
    googleAccount?: Awaited<ReturnType<typeof prepareGoogleAccount>> | null;
    languageOverride?: string | null;
  },
): Promise<ResolvedReviewBusinessContext> {
  const [tenant, googleAccount, seoCtx] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        city: true,
        address: true,
        industry: true,
        settingsJson: true,
        brandProfile: {
          select: {
            businessName: true,
            industry: true,
            location: true,
            services: true,
          },
        },
      },
    }),
    options?.googleAccount !== undefined
      ? Promise.resolve(options.googleAccount)
      : prepareGoogleAccount(tenantId).catch(() => null),
    getTenantSeoContext(tenantId).catch(() => null),
  ]);

  const settings = safeParseJsonObject(tenant?.settingsJson);
  const gbpMeta = safeParseJsonObject(googleAccount?.metadata);

  const businessName =
    (typeof settings.activeGbpTitle === 'string' && settings.activeGbpTitle.trim()) ||
    (typeof gbpMeta.locationTitle === 'string' && gbpMeta.locationTitle.trim()) ||
    (typeof googleAccount?.accountName === 'string' && googleAccount.accountName.trim()) ||
    tenant?.brandProfile?.businessName?.trim() ||
    tenant?.name?.trim() ||
    'our business';

  const servicesFromSeo = Array.isArray(seoCtx?.seoServices)
    ? seoCtx.seoServices.map((s) => s.name.trim()).filter(Boolean)
    : [];
  const servicesFromSettings = Array.isArray(settings.activeGbpServices)
    ? settings.activeGbpServices.map((s: unknown) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
    : Array.isArray(settings.services)
      ? settings.services.map((s: unknown) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
      : [];
  let servicesFromBrand: string[] = [];
  if (tenant?.brandProfile?.services) {
    try {
      const parsed = JSON.parse(tenant.brandProfile.services);
      if (Array.isArray(parsed)) {
        servicesFromBrand = parsed.map((s: unknown) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean);
      }
    } catch {}
  }

  const services = Array.from(new Set([...servicesFromSeo, ...servicesFromSettings, ...servicesFromBrand])).slice(0, 6);

  const category = resolveAuthoritativeReviewCategory({
    gbpCategory: gbpMeta.primaryCategory?.displayName || gbpMeta.category || null,
    settingsCategory:
      (typeof settings.activeGbpCategory === 'string' && settings.activeGbpCategory.trim()) ||
      (typeof settings.locationCategory === 'string' && settings.locationCategory.trim()) ||
      seoCtx?.category ||
      null,
    brandIndustry: tenant?.brandProfile?.industry || null,
    tenantIndustry: tenant?.industry || null,
    services,
  });

  const address =
    (Array.isArray(gbpMeta.storefrontAddress?.addressLines)
      ? gbpMeta.storefrontAddress.addressLines.join(', ')
      : '') ||
    (typeof gbpMeta.address === 'string' ? gbpMeta.address : '') ||
    (typeof settings.activeGbpAddress === 'string' ? settings.activeGbpAddress : '') ||
    tenant?.address ||
    undefined;

  const explicitCity =
    (typeof gbpMeta.storefrontAddress?.locality === 'string' && gbpMeta.storefrontAddress.locality.trim()) ||
    (typeof settings.activeGbpCity === 'string' && settings.activeGbpCity.trim()) ||
    tenant?.city?.trim() ||
    seoCtx?.city?.trim() ||
    undefined;

  const city = extractCleanCity(explicitCity, address || tenant?.brandProfile?.location || undefined);
  const phone =
    gbpMeta.phoneNumbers?.primaryPhone ||
    gbpMeta.phone ||
    tenant?.phone ||
    undefined;
  const email = tenant?.email || undefined;
  const salutation = settings.aiReplySalutation || settings.replySettings?.salutation || undefined;
  const language =
    options?.languageOverride?.trim() ||
    settings.replySettings?.replyLanguage ||
    'English';

  const cleanKeywords = (seoCtx?.priorityKeywords || [])
    .map((k) => k.trim())
    .filter((k) => !isPollutedSeoKeyword(k))
    .slice(0, 6);

  const bi = safeParseJsonObject(settings.businessIntelligence);
  const biCat = String(bi?.businessCategory?.value || '').trim();
  const biMatches =
    biCat &&
    category &&
    (biCat.toLowerCase().includes(category.toLowerCase()) ||
      category.toLowerCase().includes(biCat.toLowerCase()));
  const storedNegatives =
    biMatches && Array.isArray(bi.negativeBoundaries)
      ? bi.negativeBoundaries.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];

  const deliveryModel = classifyBusinessDeliveryModel(category, services);
  const defaultNegatives =
    deliveryModel === 'software_b2b'
      ? [
          'Physical banquet hall or event venue rentals',
          'Brick-and-mortar retail stores or dine-in hospitality visits',
        ]
      : [];

  return {
    tenantId,
    businessName,
    category,
    city,
    address,
    phone,
    email,
    salutation,
    language,
    services,
    seoKeywords: cleanKeywords,
    negativeBoundaries: Array.from(new Set([...defaultNegatives, ...storedNegatives])).slice(0, 8),
    searchTerms: Array.isArray(seoCtx?.searchTerms) ? seoCtx.searchTerms : [],
    googleAccount,
    gbpMeta,
  };
}

function buildKeywordUsageList(
  ctx: ResolvedReviewBusinessContext,
  city: string | undefined,
): ReviewReplyKeywordUsage[] {
  const rows: ReviewReplyKeywordUsage[] = [];
  const seen = new Set<string>();
  const push = (keyword: string, volume: string) => {
    const clean = keyword.trim();
    if (!clean || isDummyServiceAreaToken(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ keyword: clean, volume });
  };

  for (const term of ctx.searchTerms.slice(0, 3)) {
    if (isDummyServiceAreaToken(term.keyword)) continue;
    push(term.keyword, term.count > 0 ? `${term.count} searches` : 'High intent');
  }

  if (rows.length < 3 && ctx.category && city) {
    push(`${ctx.category.toLowerCase()} in ${city}`, 'Local SEO');
  }
  if (rows.length < 3) {
    for (const svc of ctx.services.slice(0, 2)) {
      if (rows.length >= 3) break;
      push(city ? `${svc} ${city}` : svc, 'Verified service');
    }
  }
  return rows.slice(0, 3);
}

/**
 * Generate a single industry-accurate, city-grounded AI review reply (with safe fallback).
 */
export async function generateReviewReplyDraft(
  input: GenerateReviewReplyInput,
): Promise<GenerateReviewReplyOutput> {
  const ctx =
    input.context ||
    (await resolveReviewBusinessContext(input.tenantId, {
      languageOverride: input.language,
    }));

  const promptConfig = buildReviewReplyPrompt({
    author: input.author || 'Valued Customer',
    rating: input.rating ?? 5,
    comment: input.comment || '',
    businessName: ctx.businessName,
    category: ctx.category,
    city: ctx.city,
    address: ctx.address,
    phone: ctx.phone,
    email: ctx.email,
    salutation: input.salutation || ctx.salutation,
    language: input.language || ctx.language,
    services: ctx.services,
    seoKeywords: ctx.seoKeywords,
    negativeBoundaries: ctx.negativeBoundaries,
  });

  let rawReply = '';
  try {
    const aiRes = await callAI({
      messages: [
        { role: 'system', content: promptConfig.systemPrompt },
        { role: 'user', content: promptConfig.userPrompt },
      ],
      timeoutMs: input.timeoutMs ?? 12000,
      usageContext: { tenantId: input.tenantId, feature: 'review_reply' },
    });
    rawReply =
      typeof aiRes === 'string'
        ? aiRes
        : (aiRes as any)?.content || (aiRes as any)?.text || '';
  } catch (err) {
    console.warn('[reviews/generate-reply] callAI failed, using fallback:', err);
  }

  const replyText = sanitizeGeneratedReviewReply(rawReply, {
    deliveryModel: promptConfig.deliveryModel,
    fallbackText: promptConfig.fallbackText,
    category: ctx.category,
  });

  return {
    replyText,
    sentiment: promptConfig.sentiment,
    deliveryModel: promptConfig.deliveryModel,
    resolvedCity: promptConfig.resolvedCity,
    category: ctx.category,
    businessName: ctx.businessName,
    keywords: buildKeywordUsageList(ctx, promptConfig.resolvedCity),
  };
}
